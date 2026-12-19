package telegram

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strconv"
	"strings"
	"time"
)

// Credenciais do arquivo: o super admin preenche na aba Telegram do painel
// (ficam no banco). As variáveis VISION_TELEGRAM_* da stack valem só enquanto
// nada foi salvo pelo painel.

// Credentials connect the archive to a bot and a channel.
type Credentials struct {
	BotToken  string `json:"botToken"`
	ChannelID string `json:"channelId"` // Bot API format (-100...)
	APIID     int    `json:"apiId"`
	APIHash   string `json:"apiHash"`
	// Filled when they are checked (shown in the panel).
	BotName      string    `json:"botName,omitempty"`
	ChannelTitle string    `json:"channelTitle,omitempty"`
	SavedAt      time.Time `json:"savedAt"`
}

// Complete reports whether every value is set.
func (c Credentials) Complete() bool {
	return c.BotToken != "" && c.ChannelID != "" && c.APIID > 0 && c.APIHash != ""
}

// Missing lists what is still empty, in the panel's words.
func (c Credentials) Missing() []string {
	out := []string{}
	if c.BotToken == "" {
		out = append(out, "token do bot")
	}
	if c.ChannelID == "" {
		out = append(out, "id do canal")
	}
	if c.APIID <= 0 {
		out = append(out, "api_id")
	}
	if c.APIHash == "" {
		out = append(out, "api_hash")
	}
	return out
}

func (c Credentials) normalized() Credentials {
	c.BotToken = strings.TrimSpace(c.BotToken)
	c.ChannelID = strings.TrimSpace(c.ChannelID)
	c.APIHash = strings.TrimSpace(c.APIHash)
	return c
}

// ClientFactory builds the Telegram client for a set of credentials.
type ClientFactory func(c Credentials) (Client, error)

const credsKey = "telegram_credentials"

// Sources of the credentials.
const (
	SourcePanel = "painel"
	SourceStack = "stack"
)

// CredentialsView is what the panel sees: the secrets never leave the server,
// only a hint of them.
type CredentialsView struct {
	Source       string    `json:"source"` // painel, stack or "" (none)
	BotTokenHint string    `json:"botTokenHint,omitempty"`
	BotName      string    `json:"botName,omitempty"`
	ChannelID    string    `json:"channelId,omitempty"`
	ChannelTitle string    `json:"channelTitle,omitempty"`
	APIID        int       `json:"apiId,omitempty"`
	APIHashSet   bool      `json:"apiHashSet"`
	SavedAt      time.Time `json:"savedAt,omitzero"`
}

// hint keeps the bot id and the last 4 characters of a token.
func hint(token string) string {
	if token == "" {
		return ""
	}
	id, rest, ok := strings.Cut(token, ":")
	if !ok || len(rest) < 8 {
		return "••••"
	}
	return id + ":••••" + rest[len(rest)-4:]
}

func (s *Service) conf() Config {
	s.cm.RLock()
	defer s.cm.RUnlock()
	return s.cfg
}

func (s *Service) cl() Client {
	s.cm.RLock()
	defer s.cm.RUnlock()
	return s.client
}

// SetFactory tells the service how to build clients (Boot and Reconfigure).
func (s *Service) SetFactory(f ClientFactory) { s.factory = f }

// saved reads the credentials saved in the panel (ok false: none).
func (s *Service) saved(ctx context.Context) (Credentials, bool) {
	raw, err := s.store.GetState(ctx, credsKey)
	if err != nil || raw == "" {
		return Credentials{}, false
	}
	var c Credentials
	if json.Unmarshal([]byte(raw), &c) != nil {
		return Credentials{}, false
	}
	return c, true
}

// Boot connects with the credentials saved in the panel or, without them,
// the ones from the stack, and starts the queue and the bot menu.
func (s *Service) Boot(ctx context.Context, stack Credentials) error {
	c, source := stack.normalized(), SourceStack
	if p, ok := s.saved(ctx); ok {
		c, source = p, SourcePanel
	} else if c == (Credentials{}) {
		source = ""
	}
	s.life.Lock()
	defer s.life.Unlock()
	err := s.apply(c, source)
	s.startLocked()
	return err
}

// apply swaps the client for one built from c (s.life held, workers stopped).
func (s *Service) apply(c Credentials, source string) error {
	var (
		client Client
		err    error
	)
	if c.Complete() && s.factory != nil {
		if client, err = s.factory(c); err != nil {
			client = nil
		}
	}
	s.cm.Lock()
	old := s.client
	s.cfg.BotToken, s.cfg.ChannelID, s.cfg.APIID, s.cfg.APIHash = c.BotToken, c.ChannelID, c.APIID, c.APIHash
	s.cfg.Missing = c.Missing()
	s.cfg.Configured = client != nil
	s.client = client
	s.source = source
	s.cm.Unlock()
	if old != nil && old != client {
		old.Close()
	}
	s.botOffset = 0
	if err != nil {
		return fmt.Errorf("credenciais do Telegram: %s", Redact(err.Error(), c.BotToken))
	}
	return nil
}

// CredentialsView describes the credentials in use, without the secrets.
func (s *Service) CredentialsView(ctx context.Context) CredentialsView {
	s.cm.RLock()
	cfg, source := s.cfg, s.source
	s.cm.RUnlock()
	v := CredentialsView{Source: source, BotTokenHint: hint(cfg.BotToken), ChannelID: cfg.ChannelID, APIID: cfg.APIID, APIHashSet: cfg.APIHash != ""}
	if source == SourcePanel {
		if p, ok := s.saved(ctx); ok {
			v.BotName, v.ChannelTitle, v.SavedAt = p.BotName, p.ChannelTitle, p.SavedAt
		}
	}
	return v
}

// CredentialsInput is what the panel sends. Empty fields keep the current
// value; Clear disconnects (and stops using the stack values too).
type CredentialsInput struct {
	BotToken  *string `json:"botToken"`
	ChannelID *string `json:"channelId"`
	APIID     *int    `json:"apiId"`
	APIHash   *string `json:"apiHash"`
	Clear     bool    `json:"clear"`
}

// ErrInvalid wraps a problem with credentials the admin typed.
type ErrInvalid struct{ Msg string }

func (e *ErrInvalid) Error() string { return e.Msg }

func invalid(format string, a ...any) error { return &ErrInvalid{Msg: fmt.Sprintf(format, a...)} }

// SaveCredentials checks the new credentials with Telegram, saves them in the
// database and reconnects (queue and bot menu restart with them).
func (s *Service) SaveCredentials(ctx context.Context, in CredentialsInput) error {
	cur := s.conf()
	c := Credentials{BotToken: cur.BotToken, ChannelID: cur.ChannelID, APIID: cur.APIID, APIHash: cur.APIHash}
	if in.Clear {
		c = Credentials{}
	}
	if in.BotToken != nil && strings.TrimSpace(*in.BotToken) != "" {
		c.BotToken = *in.BotToken
	}
	if in.ChannelID != nil && strings.TrimSpace(*in.ChannelID) != "" {
		c.ChannelID = *in.ChannelID
	}
	if in.APIID != nil && *in.APIID != 0 {
		c.APIID = *in.APIID
	}
	if in.APIHash != nil && strings.TrimSpace(*in.APIHash) != "" {
		c.APIHash = *in.APIHash
	}
	c = c.normalized()
	if !in.Clear {
		if err := s.verify(ctx, &c); err != nil {
			return err
		}
	}
	c.SavedAt = time.Now().UTC()
	raw, _ := json.Marshal(c)
	if err := s.store.SetState(ctx, credsKey, string(raw)); err != nil {
		return err
	}
	s.life.Lock()
	defer s.life.Unlock()
	s.stopLocked()
	err := s.apply(c, SourcePanel)
	s.startLocked()
	return err
}

// verify checks the values with the Bot API: the token is a bot, the bot sees
// the channel and can post there. The MTProto pair is checked on first use
// ("Testar o canal").
func (s *Service) verify(ctx context.Context, c *Credentials) error {
	if c.BotToken == "" {
		return invalid("cole o token do bot (do @BotFather)")
	}
	id, secret, ok := strings.Cut(c.BotToken, ":")
	if _, err := strconv.ParseInt(id, 10, 64); !ok || err != nil || len(secret) < 20 || strings.ContainsAny(c.BotToken, " /?#") {
		return invalid("o token do bot tem o formato 123456789:ABC... (copie inteiro do @BotFather)")
	}
	if c.ChannelID == "" {
		return invalid("informe o id do canal (começa com -100)")
	}
	if _, err := ChannelForMTProto(c.ChannelID); err != nil {
		return invalid("o id do canal é um número que começa com -100 (ex.: -1001234567890)")
	}
	if c.APIID <= 0 {
		return invalid("informe o api_id (número de my.telegram.org)")
	}
	if len(c.APIHash) != 32 || strings.Trim(strings.ToLower(c.APIHash), "0123456789abcdef") != "" {
		return invalid("o api_hash tem 32 letras e números (de my.telegram.org)")
	}
	ctx, cancel := context.WithTimeout(ctx, 20*time.Second)
	defer cancel()
	var me struct {
		ID       int64  `json:"id"`
		Username string `json:"username"`
		IsBot    bool   `json:"is_bot"`
	}
	if err := s.callBotWith(ctx, c.BotToken, "getMe", map[string]any{}, &me); err != nil {
		var be *botError
		if errors.As(err, &be) && (be.Status == 401 || be.Status == 404) {
			return invalid("o Telegram não aceitou o token do bot: confira no @BotFather")
		}
		s.log.Warn("telegram: getMe failed", "err", Redact(err.Error(), c.BotToken))
		return errors.New("não deu para falar com o Telegram agora: confira se o servidor tem internet e tente de novo")
	}
	c.BotName = "@" + me.Username
	var chat struct {
		Title string `json:"title"`
		Type  string `json:"type"`
	}
	if err := s.callBotWith(ctx, c.BotToken, "getChat", map[string]any{"chat_id": c.ChannelID}, &chat); err != nil {
		return invalid("o bot %s não encontrou o canal %s: adicione o bot como administrador do canal", c.BotName, c.ChannelID)
	}
	if chat.Type != "channel" {
		return invalid("%s não é um canal (é %s): use um canal privado", c.ChannelID, chat.Type)
	}
	c.ChannelTitle = chat.Title
	var member struct {
		Status         string `json:"status"`
		CanPost        bool   `json:"can_post_messages"`
		CanDelete      bool   `json:"can_delete_messages"`
		CanEditMessage bool   `json:"can_edit_messages"`
	}
	if err := s.callBotWith(ctx, c.BotToken, "getChatMember", map[string]any{"chat_id": c.ChannelID, "user_id": me.ID}, &member); err != nil {
		return invalid("não deu para ver as permissões do bot no canal %q", chat.Title)
	}
	switch {
	case member.Status != "administrator" && member.Status != "creator":
		return invalid("o bot %s precisa ser administrador do canal %q", c.BotName, chat.Title)
	case member.Status == "administrator" && !member.CanPost:
		return invalid("dê ao bot %s a permissão de publicar mensagens no canal %q", c.BotName, chat.Title)
	case member.Status == "administrator" && !member.CanDelete:
		return invalid("dê ao bot %s a permissão de apagar mensagens no canal %q", c.BotName, chat.Title)
	}
	return nil
}
