package telegram

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"strings"
	"time"
)

// Menu do bot pela Bot API (long polling): /start, /catalogo e /menu abrem as
// categorias do que já está no canal; escolher um título encaminha o vídeo.

const botPage = 30

type botButton struct {
	Text string `json:"text"`
	Data string `json:"callback_data"`
}

type botUpdate struct {
	UpdateID int64 `json:"update_id"`
	Message  *struct {
		Text string `json:"text"`
		Chat struct {
			ID int64 `json:"id"`
		} `json:"chat"`
	} `json:"message"`
	Callback *struct {
		ID      string `json:"id"`
		Data    string `json:"data"`
		Message *struct {
			Chat struct {
				ID int64 `json:"id"`
			} `json:"chat"`
		} `json:"message"`
	} `json:"callback_query"`
}

var errBotConflict = errors.New("outro programa está lendo as mensagens deste bot")

// botError is a Bot API answer with ok=false.
type botError struct {
	Method      string
	Status      int
	Description string
}

func (e *botError) Error() string {
	return fmt.Sprintf("bot %s: HTTP %d %s", e.Method, e.Status, e.Description)
}

// callBot calls a Bot API method.
func (s *Service) callBot(ctx context.Context, method string, body any, out any) error {
	return s.callBotWith(ctx, s.conf().BotToken, method, body, out)
}

// callBotWith calls a Bot API method with the given token (checking new
// credentials before they are saved).
func (s *Service) callBotWith(ctx context.Context, token, method string, body any, out any) error {
	raw, _ := json.Marshal(body)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, s.botAPI+"/bot"+token+"/"+method, bytes.NewReader(raw))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := s.http.Do(req)
	if err != nil {
		return errors.New(Redact(err.Error(), token))
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	var res struct {
		OK          bool            `json:"ok"`
		Result      json.RawMessage `json:"result"`
		Description string          `json:"description"`
	}
	_ = json.Unmarshal(data, &res)
	if resp.StatusCode == http.StatusConflict {
		return errBotConflict
	}
	if !res.OK {
		return &botError{Method: method, Status: resp.StatusCode, Description: Redact(res.Description, token)}
	}
	if out != nil {
		return json.Unmarshal(res.Result, out)
	}
	return nil
}

func (s *Service) setBotStatus(v string) {
	s.mu.Lock()
	s.botStatus = v
	s.mu.Unlock()
}

func (s *Service) botLoop(ctx context.Context) {
	if s.conf().BotToken == "" {
		return
	}
	for ctx.Err() == nil {
		set := s.Settings()
		if !set.Enabled || !set.Bot {
			s.setBotStatus("desligado")
			sleepCtx(ctx, 10*time.Second)
			continue
		}
		var updates []botUpdate
		err := s.callBot(ctx, "getUpdates", map[string]any{
			"offset": s.botOffset, "timeout": 25, "allowed_updates": []string{"message", "callback_query"},
		}, &updates)
		if err != nil {
			if ctx.Err() != nil {
				return
			}
			if errors.Is(err, errBotConflict) {
				s.setBotStatus("conflito")
			} else {
				s.setBotStatus("erro")
				s.log.Debug("telegram: menu do bot", "err", err)
			}
			sleepCtx(ctx, 15*time.Second)
			continue
		}
		s.setBotStatus("ok")
		for _, u := range updates {
			s.botOffset = max(s.botOffset, u.UpdateID+1)
			s.handleUpdate(ctx, u)
		}
	}
}

func (s *Service) handleUpdate(ctx context.Context, u botUpdate) {
	if u.Callback != nil {
		_ = s.callBot(ctx, "answerCallbackQuery", map[string]any{"callback_query_id": u.Callback.ID}, nil)
		if u.Callback.Message != nil {
			s.botCallback(ctx, u.Callback.Message.Chat.ID, u.Callback.Data)
		}
		return
	}
	if u.Message == nil || u.Message.Chat.ID == 0 {
		return
	}
	cmd, _, _ := strings.Cut(strings.TrimSpace(u.Message.Text), "@")
	switch cmd {
	case "/start", "/catalogo", "/menu":
		s.botMenu(ctx, u.Message.Chat.ID, "Bem-vindo ao catálogo do Vision. Escolha uma opção:",
			[][]botButton{{{Text: "🎬 Ver catálogo", Data: "catalogo"}}})
	}
}

func (s *Service) botMenu(ctx context.Context, chat int64, text string, rows [][]botButton) {
	_ = s.callBot(ctx, "sendMessage", map[string]any{
		"chat_id": chat, "text": text, "reply_markup": map[string]any{"inline_keyboard": rows},
	}, nil)
}

func (s *Service) botCallback(ctx context.Context, chat int64, data string) {
	switch {
	case data == "catalogo":
		cats, err := s.store.TelegramCategories(ctx)
		if err != nil {
			return
		}
		rows := [][]botButton{}
		for i, c := range cats {
			rows = append(rows, []botButton{{Text: truncate(c, 55), Data: "cat:" + strconv.Itoa(i)}})
		}
		if len(rows) == 0 {
			rows = [][]botButton{{{Text: "Catálogo vazio", Data: "catalogo"}}}
		}
		s.botMenu(ctx, chat, "🎬 Catálogo Vision\nEscolha uma categoria:", rows)
	case strings.HasPrefix(data, "cat:"):
		parts := strings.Split(data, ":")
		idx, err := strconv.Atoi(parts[1])
		page := 0
		if len(parts) == 3 {
			page, _ = strconv.Atoi(parts[2])
		}
		if err != nil || len(parts) > 3 || idx < 0 || page < 0 {
			return
		}
		cats, err := s.store.TelegramCategories(ctx)
		if err != nil {
			return
		}
		if idx >= len(cats) {
			s.botMenu(ctx, chat, "A lista mudou. Abra o catálogo novamente.", [][]botButton{{{Text: "Atualizar", Data: "catalogo"}}})
			return
		}
		cat := cats[idx]
		items, total, err := s.store.TelegramInCategory(ctx, cat, botPage, page*botPage)
		if err != nil {
			return
		}
		rows := [][]botButton{}
		for _, it := range items {
			rows = append(rows, []botButton{{Text: truncate(it.Title, 55), Data: "ver:" + strconv.FormatInt(it.ID, 10)}})
		}
		nav := []botButton{}
		if page > 0 {
			nav = append(nav, botButton{Text: "⬅ Anterior", Data: fmt.Sprintf("cat:%d:%d", idx, page-1)})
		}
		if (page+1)*botPage < total {
			nav = append(nav, botButton{Text: "Próxima ➡", Data: fmt.Sprintf("cat:%d:%d", idx, page+1)})
		}
		if len(nav) > 0 {
			rows = append(rows, nav)
		}
		rows = append(rows, []botButton{{Text: "⬅ Categorias", Data: "catalogo"}})
		s.botMenu(ctx, chat, fmt.Sprintf("📂 %s\nPágina %d · %d títulos:", cat, page+1, total), rows)
	case strings.HasPrefix(data, "ver:"):
		id, err := strconv.ParseInt(data[4:], 10, 64)
		if err != nil {
			return
		}
		f, err := s.store.GetTelegramFile(ctx, id)
		if err != nil || f.Status != "concluido" || f.MessageID <= 0 {
			s.botMenu(ctx, chat, "Este vídeo não está disponível no arquivo.", [][]botButton{{{Text: "Voltar", Data: "catalogo"}}})
			return
		}
		parts := f.Pieces()
		switch {
		case f.Joined():
			_ = s.callBot(ctx, "sendMessage", map[string]any{"chat_id": chat,
				"text": fmt.Sprintf("Este vídeo é grande e está em %d partes: assista na ordem (parte 1, depois a 2…). No app ele toca inteiro.", len(parts))}, nil)
		case len(parts) > 1:
			_ = s.callBot(ctx, "sendMessage", map[string]any{"chat_id": chat,
				"text": fmt.Sprintf("Este vídeo é grande e está em %d partes. Para assistir aqui, baixe todas e junte os arquivos na ordem (.001, .002…); no app ele toca inteiro.", len(parts))}, nil)
		}
		for _, p := range parts {
			_ = s.callBot(ctx, "forwardMessage", map[string]any{"chat_id": chat, "from_chat_id": s.conf().ChannelID, "message_id": p.MessageID}, nil)
		}
	}
}

func sleepCtx(ctx context.Context, d time.Duration) {
	select {
	case <-ctx.Done():
	case <-time.After(d):
	}
}
