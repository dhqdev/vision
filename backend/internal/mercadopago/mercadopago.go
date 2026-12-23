// Package mercadopago charges by Pix through Mercado Pago.
//
// With the Access Token saved in the panel, each Pix a client generates is a
// charge with the price of the plan. When the money arrives Mercado Pago sends
// a notice, and the app also asks every few seconds: the server checks the
// payment there (status, price and reference) before giving any access. The
// notice alone is never trusted.
package mercadopago

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"regexp"
	"strings"
	"time"
)

// API is the address of Mercado Pago (the tests point it to a fake server).
var API = "https://api.mercadopago.com"

// PixTTL is how long a Pix code can be paid.
const PixTTL = 30 * time.Minute

// Errors. Their messages are shown to people.
var (
	// ErrUnavailable: Mercado Pago did not answer, or answered with an error of its own.
	ErrUnavailable = errors.New("O Mercado Pago não respondeu agora. Tente de novo daqui a pouco.")
	// ErrTokenRefused: it answered, and the token is not good.
	ErrTokenRefused = errors.New("O Mercado Pago não aceitou este Access Token. Copie de novo o Access Token de produção em Suas integrações > sua aplicação > Credenciais de produção.")
	// ErrChargeRefused: the charge was not created.
	ErrChargeRefused = errors.New("O Mercado Pago recusou a cobrança. Fale com o suporte.")
)

var client = &http.Client{Timeout: 15 * time.Second}

// The Public Key also starts with APP_USR- (or TEST-), but it is only a UUID;
// the Access Token is much longer.
var publicKey = regexp.MustCompile(`(?i)^(APP_USR|TEST)-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// LooksLikePublicKey tells the Public Key pasted in place of the Access Token.
func LooksLikePublicKey(token string) bool { return publicKey.MatchString(token) }

// ValidID tells whether an id can be a payment of Mercado Pago (only digits).
func ValidID(id string) bool {
	return id != "" && len(id) <= 25 && strings.Trim(id, "0123456789") == ""
}

func call(ctx context.Context, token, method, path string, body, out any) (int, error) {
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			return 0, err
		}
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, API+path, rd)
	if err != nil {
		return 0, err
	}
	req.Header.Set("Authorization", "Bearer "+token)
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
		key := make([]byte, 16)
		_, _ = rand.Read(key)
		req.Header.Set("X-Idempotency-Key", hex.EncodeToString(key))
	}
	res, err := client.Do(req)
	if err != nil {
		return 0, fmt.Errorf("%w (%v)", ErrUnavailable, err)
	}
	defer res.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(res.Body, 1<<20))
	if err != nil {
		return 0, fmt.Errorf("%w (%v)", ErrUnavailable, err)
	}
	if res.StatusCode >= 400 {
		return res.StatusCode, fmt.Errorf("%w (status %d: %.300s)", ErrUnavailable, res.StatusCode, raw)
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return res.StatusCode, fmt.Errorf("%w (%v)", ErrUnavailable, err)
	}
	return res.StatusCode, nil
}

// CheckToken asks Mercado Pago whose token it is.
func CheckToken(ctx context.Context, token string) (account string, err error) {
	var j struct {
		ID       json.Number `json:"id"`
		Nickname string      `json:"nickname"`
		Email    string      `json:"email"`
	}
	status, err := call(ctx, token, http.MethodGet, "/users/me", nil, &j)
	switch status {
	case 400, 401, 403, 404:
		return "", ErrTokenRefused
	}
	if err != nil {
		return "", err
	}
	parts := []string{}
	for _, x := range []string{j.Nickname, j.Email} {
		if x != "" {
			parts = append(parts, x)
		}
	}
	if len(parts) == 0 {
		parts = append(parts, "conta "+j.ID.String())
	}
	return strings.Join(parts, " · "), nil
}

// Charge is what to charge.
type Charge struct {
	Cents       int64
	Description string
	Email       string // of who pays
	Reference   string // ours, checked when it is paid
	NotifyURL   string // where the notice goes (https only)
}

// Pix is a charge waiting to be paid.
type Pix struct {
	ID        string `json:"id"`
	Code      string `json:"code"` // copia e cola
	ExpiresAt int64  `json:"expiresAt"`
}

// CreatePix creates the charge.
func CreatePix(ctx context.Context, token string, c Charge) (*Pix, error) {
	expires := time.Now().Add(PixTTL).UTC()
	if d := []rune(c.Description); len(d) > 200 {
		c.Description = string(d[:200])
	}
	body := map[string]any{
		"transaction_amount": float64(c.Cents) / 100,
		"description":        c.Description,
		"payment_method_id":  "pix",
		"payer":              map[string]any{"email": c.Email},
		"external_reference": c.Reference,
		"date_of_expiration": expires.Format("2006-01-02T15:04:05.000-07:00"),
	}
	if strings.HasPrefix(c.NotifyURL, "https://") {
		body["notification_url"] = c.NotifyURL
	}
	var j struct {
		ID    json.Number `json:"id"`
		Point struct {
			Data struct {
				Code string `json:"qr_code"`
			} `json:"transaction_data"`
		} `json:"point_of_interaction"`
	}
	status, err := call(ctx, token, http.MethodPost, "/v1/payments", body, &j)
	if err != nil {
		if status >= 400 && status < 500 {
			return nil, fmt.Errorf("%w (%v)", ErrChargeRefused, err)
		}
		return nil, err
	}
	if j.Point.Data.Code == "" || !ValidID(j.ID.String()) {
		return nil, fmt.Errorf("%w (no Pix code in the answer)", ErrChargeRefused)
	}
	return &Pix{ID: j.ID.String(), Code: j.Point.Data.Code, ExpiresAt: expires.UnixMilli()}, nil
}

// Payment is a charge as Mercado Pago sees it.
type Payment struct {
	Status    string
	Reference string
	Cents     int64
}

// Paid tells that the money arrived.
func (p *Payment) Paid() bool { return p.Status == "approved" }

// Dead tells that the charge will not be paid any more.
func (p *Payment) Dead() bool {
	switch p.Status {
	case "cancelled", "rejected", "refunded", "charged_back", "expired":
		return true
	}
	return false
}

// GetPayment asks for a charge.
func GetPayment(ctx context.Context, token, id string) (*Payment, error) {
	if !ValidID(id) {
		return nil, errors.New("invalid payment id")
	}
	var j struct {
		Status    string   `json:"status"`
		Reference string   `json:"external_reference"`
		Amount    *float64 `json:"transaction_amount"`
	}
	if _, err := call(ctx, token, http.MethodGet, "/v1/payments/"+id, nil, &j); err != nil {
		return nil, err
	}
	p := &Payment{Status: j.Status, Reference: j.Reference, Cents: -1}
	if j.Amount != nil {
		p.Cents = int64(math.Round(*j.Amount * 100))
	}
	return p, nil
}

// ValidNotice checks the signature of a notice: HMAC-SHA256 of
// "id:<data.id>;request-id:<x-request-id>;ts:<ts>;" with the secret of the webhook.
func ValidNotice(secret, signature, requestID, dataID string) bool {
	var ts, v1 string
	for _, part := range strings.Split(signature, ",") {
		k, v, _ := strings.Cut(strings.TrimSpace(part), "=")
		switch k {
		case "ts":
			ts = v
		case "v1":
			v1 = v
		}
	}
	if secret == "" || ts == "" || v1 == "" {
		return false
	}
	manifest := "id:" + strings.ToLower(dataID) + ";"
	if requestID != "" {
		manifest += "request-id:" + requestID + ";"
	}
	manifest += "ts:" + ts + ";"
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(manifest))
	return hmac.Equal([]byte(hex.EncodeToString(mac.Sum(nil))), []byte(v1))
}
