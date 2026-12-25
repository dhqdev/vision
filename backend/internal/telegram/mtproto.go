package telegram

import (
	"context"
	"crypto/rand"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"time"

	"github.com/gotd/td/session"
	gotd "github.com/gotd/td/telegram"
	"github.com/gotd/td/telegram/uploader"
	"github.com/gotd/td/tg"
	"github.com/gotd/td/tgerr"
)

// Conexão direta com o Telegram (MTProto, como bot): envia o vídeo para o
// canal e lê de volta só o trecho que o player pediu. O bot entra com o mesmo
// token da Bot API, mais o api_id e o api_hash de my.telegram.org. A sessão
// fica no banco (app_state), para não refazer o login a cada reinício.

// chunk is the size of each upload.getFile request: a multiple of 4096 that
// divides 1 MiB, so an aligned request never crosses a 1 MiB boundary.
const chunk = 512 * 1024

// docTTL: the file reference of a document expires now and then; the message
// is fetched again after this.
const docTTL = 30 * time.Minute

// StateStore keeps the MTProto session.
type StateStore interface {
	GetState(ctx context.Context, key string) (string, error)
	SetState(ctx context.Context, key, value string) error
}

const (
	stateSession = "telegram_mtproto_session"
	stateBotID   = "telegram_mtproto_bot"
)

type dbSession struct{ st StateStore }

func (d dbSession) LoadSession(ctx context.Context) ([]byte, error) {
	v, err := d.st.GetState(ctx, stateSession)
	if err != nil || v == "" {
		return nil, session.ErrNotFound
	}
	return []byte(v), nil
}

func (d dbSession) StoreSession(ctx context.Context, data []byte) error {
	return d.st.SetState(ctx, stateSession, string(data))
}

// MTProto is the real client (Client implementation).
type MTProto struct {
	apiID     int
	apiHash   string
	token     string
	channelID int64
	state     StateStore
	log       *slog.Logger

	mu      sync.Mutex
	client  *gotd.Client
	api     *tg.Client
	ready   chan struct{}
	err     error
	cancel  context.CancelFunc
	channel *tg.InputChannel
	docs    map[int64]cachedDoc
}

type cachedDoc struct {
	at  time.Time
	doc *tg.Document
}

// NewMTProto creates the client; it connects on first use.
func NewMTProto(apiID int, apiHash, botToken, channelID string, state StateStore, log *slog.Logger) (*MTProto, error) {
	ch, err := ChannelForMTProto(channelID)
	if err != nil {
		return nil, err
	}
	return &MTProto{apiID: apiID, apiHash: apiHash, token: botToken, channelID: ch, state: state, log: log, docs: map[int64]cachedDoc{}}, nil
}

// ChannelForMTProto turns the Bot API id (-100xxxxxxxxxx) into the MTProto one.
func ChannelForMTProto(raw string) (int64, error) {
	raw = strings.TrimSpace(raw)
	n, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || n == 0 {
		return 0, fmt.Errorf("VISION_TELEGRAM_CHANNEL_ID inválido: use o id numérico do canal (-100...)")
	}
	if strings.HasPrefix(raw, "-100") {
		return strconv.ParseInt(raw[4:], 10, 64)
	}
	if n < 0 {
		n = -n
	}
	return n, nil
}

// conn returns the running API client, connecting (and logging in as the
// bot) when needed.
func (m *MTProto) conn(ctx context.Context) (*tg.Client, error) {
	m.mu.Lock()
	if m.api != nil {
		api := m.api
		m.mu.Unlock()
		return api, nil
	}
	if m.ready == nil {
		m.start()
	}
	ready := m.ready
	m.mu.Unlock()
	select {
	case <-ready:
	case <-ctx.Done():
		return nil, ctx.Err()
	case <-time.After(60 * time.Second):
		return nil, errors.New("o Telegram não respondeu em 60 s")
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.api == nil {
		err := m.err
		m.ready = nil // next call tries again
		if err == nil {
			err = errors.New("sem conexão com o Telegram")
		}
		return nil, err
	}
	return m.api, nil
}

// start runs the client in the background (m.mu held).
func (m *MTProto) start() {
	ready := make(chan struct{})
	m.ready = ready
	ctx, cancel := context.WithCancel(context.Background())
	m.cancel = cancel
	botID, _, _ := strings.Cut(m.token, ":")
	go func() {
		var once sync.Once
		signal := func(err error) {
			once.Do(func() {
				m.mu.Lock()
				m.err = err
				m.mu.Unlock()
				close(ready)
			})
		}
		// A session saved for another bot (token changed in BotFather) is dropped.
		if prev, err := m.state.GetState(ctx, stateBotID); err == nil && prev != botID {
			_ = m.state.SetState(ctx, stateSession, "")
		}
		client := gotd.NewClient(m.apiID, m.apiHash, gotd.Options{SessionStorage: dbSession{m.state}, NoUpdates: true})
		err := client.Run(ctx, func(ctx context.Context) error {
			status, err := client.Auth().Status(ctx)
			if err != nil {
				return err
			}
			if !status.Authorized {
				if _, err := client.Auth().Bot(ctx, m.token); err != nil {
					return fmt.Errorf("login do bot: %w", err)
				}
			}
			_ = m.state.SetState(ctx, stateBotID, botID)
			m.mu.Lock()
			m.client, m.api = client, client.API()
			m.mu.Unlock()
			signal(nil)
			<-ctx.Done()
			return ctx.Err()
		})
		m.mu.Lock()
		m.client, m.api, m.channel = nil, nil, nil
		if m.ready == ready && ctx.Err() == nil {
			m.ready = nil // dropped: the next call reconnects
		}
		m.mu.Unlock()
		if err != nil && ctx.Err() == nil {
			m.log.Warn("telegram: conexão caiu", "err", Redact(err.Error(), m.token))
		}
		signal(err)
	}()
}

// Close disconnects.
func (m *MTProto) Close() {
	m.mu.Lock()
	cancel := m.cancel
	m.cancel, m.ready = nil, nil
	m.mu.Unlock()
	if cancel != nil {
		cancel()
	}
}

func (m *MTProto) inputChannel(ctx context.Context, api *tg.Client) (*tg.InputChannel, error) {
	m.mu.Lock()
	if m.channel != nil {
		ch := m.channel
		m.mu.Unlock()
		return ch, nil
	}
	m.mu.Unlock()
	// A bot that is a member of the channel may ask with access_hash 0.
	res, err := api.ChannelsGetChannels(ctx, []tg.InputChannelClass{&tg.InputChannel{ChannelID: m.channelID}})
	if err != nil {
		return nil, fmt.Errorf("canal do arquivo: %w", err)
	}
	for _, c := range res.GetChats() {
		if ch, ok := c.(*tg.Channel); ok && ch.ID == m.channelID {
			in := &tg.InputChannel{ChannelID: ch.ID, AccessHash: ch.AccessHash}
			m.mu.Lock()
			m.channel = in
			m.mu.Unlock()
			return in, nil
		}
	}
	return nil, errors.New("o bot não está no canal: adicione-o como administrador com permissão de publicar e apagar")
}

// Check connects and opens the channel (the panel's "testar conexão").
func (m *MTProto) Check(ctx context.Context) error {
	api, err := m.conn(ctx)
	if err != nil {
		return err
	}
	_, err = m.inputChannel(ctx, api)
	return err
}

// Upload sends a video to the channel and returns the message id.
func (m *MTProto) Upload(ctx context.Context, v Video) (Uploaded, error) {
	var out Uploaded
	api, err := m.conn(ctx)
	if err != nil {
		return out, err
	}
	ch, err := m.inputChannel(ctx, api)
	if err != nil {
		return out, err
	}
	file, size, err := uploadFile(ctx, api, v)
	if err != nil {
		return out, fmt.Errorf("envio: %w", err)
	}
	duration, thumb, err := v.Ready(ctx)
	if err != nil {
		return out, err
	}
	out.Size, out.Duration = size, duration
	media := &tg.InputMediaUploadedDocument{
		File:     file,
		MimeType: "video/mp4",
		Attributes: []tg.DocumentAttributeClass{
			&tg.DocumentAttributeVideo{SupportsStreaming: true, Duration: duration, W: v.Width, H: v.Height},
			&tg.DocumentAttributeFilename{FileName: v.Name},
		},
	}
	if len(thumb) > 0 {
		if th, err := uploader.NewUploader(api).FromBytes(ctx, "thumb.jpg", thumb); err == nil {
			media.Thumb = th
		}
	}
	caption := v.Caption
	if len([]rune(caption)) > 900 {
		caption = string([]rune(caption)[:900])
	}
	upd, err := api.MessagesSendMedia(ctx, &tg.MessagesSendMediaRequest{
		Peer:     &tg.InputPeerChannel{ChannelID: ch.ChannelID, AccessHash: ch.AccessHash},
		Media:    media,
		Message:  caption,
		RandomID: randomID(),
	})
	if tgerr.Is(err, partMissing) {
		err = errPartsGone
	}
	if err != nil {
		return out, fmt.Errorf("publicar no canal: %w", err)
	}
	if out.MessageID = messageIDFrom(upd); out.MessageID > 0 {
		return out, nil
	}
	return out, errors.New("o Telegram não devolveu o número da mensagem")
}

// bigFile: Telegram takes files over 10 MB (and only those) through
// upload.saveBigFilePart, which accepts a size not known yet.
const bigFile = 10 << 20

// uploadAPI is what uploadFile needs of tg.Client.
type uploadAPI interface {
	UploadSaveFilePart(ctx context.Context, request *tg.UploadSaveFilePartRequest) (bool, error)
	UploadSaveBigFilePart(ctx context.Context, request *tg.UploadSaveBigFilePartRequest) (bool, error)
}

// uploadFile sends a file while it is being made. The pieces go as they come,
// with the total as -1 while nobody knows it, and the start of the file, which
// ffmpeg writes at the end, goes last. The Telegram apps send a video they
// are still converting the same way.
func uploadFile(ctx context.Context, api uploadAPI, v Video) (tg.InputFileClass, int64, error) {
	size, done, err := v.File.Wait(ctx, bigFile+1)
	if err != nil {
		return nil, 0, err
	}
	big := size > bigFile || !done
	id := randomID()
	var parts, sent atomic.Int64
	size, err = v.File.Chunks(ctx, 2, func(ctx context.Context, index int, b []byte, total int) error {
		if v.Pace != nil {
			if err := v.Pace(ctx, len(b)); err != nil {
				return err
			}
		}
		for {
			var ok bool
			var err error
			if big {
				ok, err = api.UploadSaveBigFilePart(ctx, &tg.UploadSaveBigFilePartRequest{FileID: id, FilePart: index, FileTotalParts: total, Bytes: b})
			} else {
				ok, err = api.UploadSaveFilePart(ctx, &tg.UploadSaveFilePartRequest{FileID: id, FilePart: index, Bytes: b})
			}
			if flood, ferr := tgerr.FloodWait(ctx, err); ferr != nil {
				if flood {
					continue
				}
				return fmt.Errorf("pedaço %d: %w", index, ferr)
			}
			if ok {
				break
			}
			// Not saved: once more, unless it was given up.
			if err := ctx.Err(); err != nil {
				return err
			}
		}
		parts.Add(1)
		if n := sent.Add(int64(len(b))); v.Progress != nil {
			v.Progress(n)
		}
		return nil
	})
	if err != nil {
		return nil, 0, err
	}
	if big {
		return &tg.InputFileBig{ID: id, Parts: int(parts.Load()), Name: v.Name}, size, nil
	}
	return &tg.InputFile{ID: id, Parts: int(parts.Load()), Name: v.Name}, size, nil
}

func messageIDFrom(u tg.UpdatesClass) int64 {
	var list []tg.UpdateClass
	switch x := u.(type) {
	case *tg.Updates:
		list = x.Updates
	case *tg.UpdatesCombined:
		list = x.Updates
	case *tg.UpdateShort:
		list = []tg.UpdateClass{x.Update}
	}
	for _, up := range list {
		switch v := up.(type) {
		case *tg.UpdateNewChannelMessage:
			if msg, ok := v.Message.(*tg.Message); ok {
				return int64(msg.ID)
			}
		case *tg.UpdateNewMessage:
			if msg, ok := v.Message.(*tg.Message); ok {
				return int64(msg.ID)
			}
		}
	}
	for _, up := range list {
		if v, ok := up.(*tg.UpdateMessageID); ok {
			return int64(v.ID)
		}
	}
	return 0
}

func randomID() int64 {
	var b [8]byte
	_, _ = rand.Read(b[:])
	return int64(binary.LittleEndian.Uint64(b[:]) & (1<<63 - 1))
}

// document returns the video of a message (cached; renew fetches it again).
func (m *MTProto) document(ctx context.Context, api *tg.Client, msgID int64, renew bool) (*tg.Document, error) {
	m.mu.Lock()
	c, ok := m.docs[msgID]
	m.mu.Unlock()
	if ok && !renew && time.Since(c.at) < docTTL {
		return c.doc, nil
	}
	ch, err := m.inputChannel(ctx, api)
	if err != nil {
		return nil, err
	}
	res, err := api.ChannelsGetMessages(ctx, &tg.ChannelsGetMessagesRequest{Channel: ch, ID: []tg.InputMessageClass{&tg.InputMessageID{ID: int(msgID)}}})
	if err != nil {
		return nil, err
	}
	var msgs []tg.MessageClass
	switch x := res.(type) {
	case *tg.MessagesChannelMessages:
		msgs = x.Messages
	case *tg.MessagesMessages:
		msgs = x.Messages
	case *tg.MessagesMessagesSlice:
		msgs = x.Messages
	}
	for _, mc := range msgs {
		msg, ok := mc.(*tg.Message)
		if !ok || int64(msg.ID) != msgID {
			continue
		}
		md, ok := msg.Media.(*tg.MessageMediaDocument)
		if !ok {
			break
		}
		if doc, ok := md.Document.(*tg.Document); ok {
			m.mu.Lock()
			if len(m.docs) > 500 {
				m.docs = map[int64]cachedDoc{}
			}
			m.docs[msgID] = cachedDoc{at: time.Now(), doc: doc}
			m.mu.Unlock()
			return doc, nil
		}
	}
	return nil, ErrGone
}

// Size returns the size of the archived video.
func (m *MTProto) Size(ctx context.Context, msgID int64) (int64, error) {
	api, err := m.conn(ctx)
	if err != nil {
		return 0, err
	}
	doc, err := m.document(ctx, api, msgID, false)
	if err != nil {
		return 0, err
	}
	return doc.Size, nil
}

// Read writes bytes [offset, offset+length) of the video to w.
func (m *MTProto) Read(ctx context.Context, msgID, offset, length int64, w io.Writer) error {
	api, err := m.conn(ctx)
	if err != nil {
		return err
	}
	m.mu.Lock()
	client := m.client
	m.mu.Unlock()
	if client == nil {
		return errors.New("sem conexão com o Telegram")
	}
	first, err := m.document(ctx, api, msgID, false)
	if err != nil {
		return err
	}
	inv, err := client.FileDC(ctx, first.DCID)
	if err != nil {
		return err
	}
	files := tg.NewClient(inv)
	var mu sync.Mutex // guards doc: renewed once for all the pieces being read
	doc := first
	return inOrder(ctx, offset, length, w, func(ctx context.Context, at int64) ([]byte, error) {
		for {
			mu.Lock()
			d := doc
			mu.Unlock()
			res, err := files.UploadGetFile(ctx, &tg.UploadGetFileRequest{
				Location: &tg.InputDocumentFileLocation{ID: d.ID, AccessHash: d.AccessHash, FileReference: d.FileReference},
				Offset:   at,
				Limit:    chunk,
				Precise:  true,
			})
			if err != nil && d == first && tgerr.Is(err, "FILE_REFERENCE_EXPIRED", "FILE_REFERENCE_INVALID") {
				mu.Lock()
				if doc == first {
					doc, err = m.document(ctx, api, msgID, true)
				} else {
					err = nil
				}
				mu.Unlock()
				if err != nil {
					return nil, err
				}
				continue
			}
			if flood, err := tgerr.FloodWait(ctx, err); err != nil {
				if flood {
					continue // it waited what Telegram asked for
				}
				return nil, err
			}
			f, ok := res.(*tg.UploadFile)
			if !ok {
				return nil, errors.New("o Telegram mandou o arquivo por CDN, que não é aceito aqui")
			}
			return f.Bytes, nil
		}
	})
}

// readAhead is how many pieces are asked for at a time: Telegram answers each
// one after a round trip, and one by one a film in 4K would not keep up.
const readAhead = 4

// inOrder writes bytes [offset, offset+length) of a file to w out of pieces of
// chunk bytes (get reads the one that starts at a position), asking for the
// next ones while one is written. It starts with one and goes up to readAhead:
// most requests of a player are for a little, right after a seek.
func inOrder(ctx context.Context, offset, length int64, w io.Writer, get func(ctx context.Context, at int64) ([]byte, error)) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	type piece struct {
		b   []byte
		err error
	}
	var asked []chan piece
	end := offset + length
	next := offset - offset%chunk
	ahead := 1
	for pos := offset; pos < end; {
		for ; len(asked) < ahead && next < end; next += chunk {
			at, got := next, make(chan piece, 1)
			go func() {
				b, err := get(ctx, at)
				got <- piece{b, err}
			}()
			asked = append(asked, got)
		}
		var p piece
		select {
		case p = <-asked[0]:
		case <-ctx.Done():
			return ctx.Err()
		}
		asked = asked[1:]
		if p.err != nil {
			return p.err
		}
		skip := pos % chunk
		if skip >= int64(len(p.b)) {
			return io.ErrUnexpectedEOF
		}
		b := p.b[skip:min(int64(len(p.b)), skip+end-pos)]
		if _, err := w.Write(b); err != nil {
			return err
		}
		pos += int64(len(b))
		if pos < end && pos%chunk != 0 {
			return io.ErrUnexpectedEOF // a piece came short in the middle of the file
		}
		ahead = min(ahead*2, readAhead)
	}
	return nil
}

// Delete removes a message from the channel.
func (m *MTProto) Delete(ctx context.Context, msgID int64) error {
	api, err := m.conn(ctx)
	if err != nil {
		return err
	}
	ch, err := m.inputChannel(ctx, api)
	if err != nil {
		return err
	}
	_, err = api.ChannelsDeleteMessages(ctx, &tg.ChannelsDeleteMessagesRequest{Channel: ch, ID: []int{int(msgID)}})
	m.mu.Lock()
	delete(m.docs, msgID)
	m.mu.Unlock()
	return err
}
