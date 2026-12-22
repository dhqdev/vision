// Package push sends notifications to the phones and browsers that accepted
// them (Web Push: the app does not need to be open), and reminds each profile
// of the games and shows it picked in the TV guide, a few minutes before.
//
// The key pair that identifies the server to the push services (VAPID) is
// made on the first start and kept in the database: there is nothing to set up.
package push

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/url"
	"strings"
	"time"

	webpush "github.com/SherClockHolmes/webpush-go"

	"github.com/dhqdev/vision/backend/internal/store"
)

const (
	keysState = "push.vapid"
	// Every tick looks for reminders due.
	tickEvery = 20 * time.Second
	// A push service that is out for longer than this after the start loses
	// the notification: late, it would only be noise.
	giveUpAfter = 10 * time.Minute
	// fallbackSubject is the contact the push services ask for (VAPID "sub")
	// when the server has no public https address.
	fallbackSubject = "https://github.com/dhqdev/vision"
)

// ErrBadSubscription: the browser sent something that is not a subscription
// of a known push service.
var ErrBadSubscription = errors.New("inscrição de notificação inválida")

// errGone: the device no longer exists for the push service.
var errGone = errors.New("subscription gone")

// Message is what the service worker (sw.js) receives and shows.
type Message struct {
	Title string `json:"title"`
	Body  string `json:"body"`
	URL   string `json:"url"`            // where a tap goes, inside the app
	Tag   string `json:"tag,omitempty"`  // one notification per tag
	Icon  string `json:"icon,omitempty"` // the channel's logo
}

// Guide finds the current time of a show (the program guide changes).
type Guide interface {
	// Find returns the show of the channel with that title closest to start.
	Find(channel, title string, start time.Time) (newStart, newEnd time.Time, ok bool)
}

// Service sends the notifications.
type Service struct {
	st      *store.Store
	client  *http.Client
	guide   Guide
	log     *slog.Logger
	subject string
	pub     string
	priv    string
	now     func() time.Time
	allow   func(*url.URL) bool
}

type keys struct {
	Public  string `json:"public"`
	Private string `json:"private"`
}

// New loads the server's keys, or makes them on the first start.
func New(ctx context.Context, st *store.Store, client *http.Client, guide Guide, publicURL string, log *slog.Logger) (*Service, error) {
	if log == nil {
		log = slog.Default()
	}
	s := &Service{st: st, client: client, guide: guide, log: log, subject: fallbackSubject, now: time.Now, allow: knownService}
	if strings.HasPrefix(publicURL, "https://") {
		s.subject = publicURL
	}
	var k keys
	raw, err := st.GetState(ctx, keysState)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return nil, err
	}
	if raw != "" {
		_ = json.Unmarshal([]byte(raw), &k)
	}
	if k.Public == "" || k.Private == "" {
		if k.Private, k.Public, err = webpush.GenerateVAPIDKeys(); err != nil {
			return nil, err
		}
		b, _ := json.Marshal(k)
		if err := st.SetState(ctx, keysState, string(b)); err != nil {
			return nil, err
		}
	}
	s.pub, s.priv = k.Public, k.Private
	return s, nil
}

// PublicKey is what the browser needs to subscribe.
func (s *Service) PublicKey() string { return s.pub }

// The push services of the browsers. The endpoint comes from the client and
// the server POSTs to it: nothing else is accepted.
var services = []string{
	"fcm.googleapis.com",        // Chrome, Edge on Android, Samsung Internet, Brave, Opera
	"push.services.mozilla.com", // Firefox
	"push.apple.com",            // Safari and the app installed on iPhone/iPad
	"notify.windows.com",        // Edge
}

func knownService(u *url.URL) bool {
	if u.Scheme != "https" || u.User != nil || (u.Port() != "" && u.Port() != "443") {
		return false
	}
	h := strings.ToLower(u.Hostname())
	for _, d := range services {
		if h == d || strings.HasSuffix(h, "."+d) {
			return true
		}
	}
	return false
}

// Subscribe registers a device for a profile.
func (s *Service) Subscribe(ctx context.Context, sub *store.PushSubscription) error {
	u, err := url.Parse(sub.Endpoint)
	if err != nil || len(sub.Endpoint) > 1000 || !s.allow(u) || keyLen(sub.P256dh) != 65 || keyLen(sub.Auth) != 16 {
		return ErrBadSubscription
	}
	return s.st.SavePushSubscription(ctx, sub)
}

func keyLen(k string) int {
	b, err := base64.RawURLEncoding.DecodeString(strings.TrimRight(strings.NewReplacer("+", "-", "/", "_").Replace(k), "="))
	if err != nil {
		return 0
	}
	return len(b)
}

// Notify sends m to every device of the profile and tells how many took it.
// The devices that no longer exist are forgotten.
func (s *Service) Notify(ctx context.Context, profileID string, m Message, ttl time.Duration) (sent int, err error) {
	subs, err := s.st.PushSubscriptions(ctx, profileID)
	if err != nil {
		return 0, err
	}
	body, _ := json.Marshal(m)
	var last error
	for _, sub := range subs {
		switch err := s.send(ctx, sub, body, ttl); {
		case err == nil:
			sent++
		case errors.Is(err, errGone):
			_ = s.st.DeletePushSubscription(ctx, "", sub.Endpoint)
		default:
			last = err
			s.log.Warn("push notification failed", "service", host(sub.Endpoint), "err", err)
		}
	}
	if sent == 0 {
		return 0, last
	}
	return sent, nil
}

// host hides the endpoint, which is a secret of the device, from the log.
func host(endpoint string) string {
	if u, err := url.Parse(endpoint); err == nil {
		return u.Hostname()
	}
	return ""
}

func (s *Service) send(ctx context.Context, sub store.PushSubscription, body []byte, ttl time.Duration) error {
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	res, err := webpush.SendNotificationWithContext(ctx, body, &webpush.Subscription{
		Endpoint: sub.Endpoint, Keys: webpush.Keys{Auth: sub.Auth, P256dh: sub.P256dh},
	}, &webpush.Options{
		HTTPClient: s.client, Subscriber: s.subject, VAPIDPublicKey: s.pub, VAPIDPrivateKey: s.priv,
		TTL: int(max(ttl, time.Minute).Seconds()), Urgency: webpush.UrgencyHigh, RecordSize: 3000,
	})
	if err != nil {
		var ue *url.Error // without the endpoint in the message
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return err
	}
	defer res.Body.Close()
	switch {
	case res.StatusCode >= 200 && res.StatusCode < 300:
		return nil
	case res.StatusCode == http.StatusNotFound || res.StatusCode == http.StatusGone:
		return errGone
	}
	msg, _ := io.ReadAll(io.LimitReader(res.Body, 300))
	return fmt.Errorf("HTTP %d: %s", res.StatusCode, strings.TrimSpace(string(msg)))
}

// Run sends the reminders as their time comes, until ctx ends.
func (s *Service) Run(ctx context.Context) {
	t := time.NewTicker(tickEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
			if err := s.Tick(ctx); err != nil && ctx.Err() == nil {
				s.log.Warn("tv reminders failed", "err", err)
			}
		}
	}
}

// Tick sends every reminder due now.
func (s *Service) Tick(ctx context.Context) error {
	now := s.now()
	if err := s.st.PurgeReminders(ctx, now.Add(-24*time.Hour)); err != nil {
		return err
	}
	// The guide can move a game: look a few hours ahead, not only at what is due.
	list, err := s.st.PendingReminders(ctx, now, now.Add(6*time.Hour))
	if err != nil {
		return err
	}
	for _, r := range list {
		if s.guide != nil {
			if start, end, ok := s.guide.Find(r.ChannelName, r.Title, r.Start); ok && end.After(now) && (!start.Equal(r.Start) || !end.Equal(r.End)) {
				if err := s.st.MoveReminder(ctx, r.ID, start, end); err != nil {
					return err
				}
				r.Start, r.End = start, end
			}
		}
		if now.Before(r.Start.Add(-time.Duration(r.MinutesBefore) * time.Minute)) {
			continue
		}
		sent, err := s.Notify(ctx, r.ProfileID, ReminderMessage(r, now), r.End.Sub(now))
		if sent == 0 && err != nil && now.Before(r.Start.Add(giveUpAfter)) {
			continue // the push service is out: try again in the next tick
		}
		if err := s.st.MarkReminderSent(ctx, r.ID); err != nil {
			return err
		}
	}
	return nil
}

// ReminderMessage is the text of a reminder, as of now.
func ReminderMessage(r store.Reminder, now time.Time) Message {
	left := r.Start.Sub(now)
	when := ""
	switch mins := int((left + 30*time.Second) / time.Minute); {
	case left < -time.Minute:
		when = "Já começou"
	case mins <= 0:
		when = "Começa agora"
	case mins == 1:
		when = "Começa em 1 minuto"
	default:
		when = fmt.Sprintf("Começa em %d minutos", mins)
	}
	return Message{
		Title: r.Title, Body: when + " · " + r.ChannelName + ". Toque para assistir.",
		URL: ChannelURL(r.ChannelType, r.ChannelID, r.ChannelName), Tag: fmt.Sprintf("tv-%d", r.ID),
		Icon: r.ChannelLogo,
	}
}

// ChannelURL is the address of a channel inside the app.
func ChannelURL(typ, id, name string) string {
	q := url.Values{"canal": {id}, "tipo": {typ}, "nome": {name}}
	return "/#/tv?" + strings.ReplaceAll(q.Encode(), "+", "%20")
}
