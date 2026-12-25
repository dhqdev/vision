package httpapi

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/store"
)

// Verificação em duas etapas do painel. Com o app autenticador ligado, as
// rotas /api/superadmin/* (menos estas de /2fa) pedem o cabeçalho
// X-Vision-2FA: um passe que vale 12 horas ("p.") ou o token de um aparelho
// lembrado ("d."). Sem ele, respondem 403 com o código "2fa" (digitar o
// código) ou "2fa_setup" (ativar primeiro, quando a stack exige).

const (
	header2FA   = "X-Vision-2FA"
	pass2FATTL  = 12 * time.Hour
	issuer2FA   = "Vision"
	recoveryLen = 10
)

type twoFAState struct {
	Required      bool                  `json:"required"`
	Active        bool                  `json:"active"`
	Verified      bool                  `json:"verified"`
	PassHours     int                   `json:"passHours"`
	RememberDays  int                   `json:"rememberDays"`
	RecoveryLeft  int                   `json:"recoveryLeft"`
	Devices       []store.TrustedDevice `json:"devices"`
	Token         string                `json:"token,omitempty"`         // to send in X-Vision-2FA
	TokenExpires  *time.Time            `json:"tokenExpires,omitempty"`  // nil for a remembered device
	RecoveryCodes []string              `json:"recoveryCodes,omitempty"` // only right after turning on
}

// fingerprint ties passes to the current secret: a new secret voids them.
func fingerprint(secret string) string {
	sum := sha256.Sum256([]byte("vision-2fa-secret:" + secret))
	return hex.EncodeToString(sum[:8])
}

func (s *Server) passMAC(userID string, exp int64, secret string) string {
	m := hmac.New(sha256.New, s.Config.JWTSecret)
	m.Write([]byte("2fa|" + userID + "|" + strconv.FormatInt(exp, 10) + "|" + fingerprint(secret)))
	return hex.EncodeToString(m.Sum(nil))
}

func (s *Server) newPass(userID, secret string) (string, time.Time) {
	exp := time.Now().Add(pass2FATTL)
	return "p." + strconv.FormatInt(exp.Unix(), 10) + "." + s.passMAC(userID, exp.Unix(), secret), exp
}

// check2FA tells whether the request carries a valid pass or device token;
// it also returns the id of the remembered device in use.
func (s *Server) check2FA(r *http.Request, userID string, tf *store.TwoFactor) (bool, int64) {
	h := strings.TrimSpace(r.Header.Get(header2FA))
	switch {
	case strings.HasPrefix(h, "p."):
		parts := strings.Split(h, ".")
		if len(parts) != 3 {
			return false, 0
		}
		exp, err := strconv.ParseInt(parts[1], 10, 64)
		if err != nil || time.Now().Unix() > exp {
			return false, 0
		}
		want := s.passMAC(userID, exp, tf.Secret)
		return hmac.Equal([]byte(want), []byte(parts[2])), 0
	case strings.HasPrefix(h, "d.") && s.Config.Admin2FARemembered > 0:
		id, ok := s.Store.UseTrustedDevice(r.Context(), userID, auth.HashToken(h), s.clientIP(r), s.Config.Admin2FARemembered)
		return ok, id
	}
	return false, 0
}

// panel requires the super admin and, when turned on, the second step.
func (s *Server) panel(h http.HandlerFunc) http.Handler {
	return s.superadmin(func(w http.ResponseWriter, r *http.Request) {
		uid := principal(r).UserID
		tf, err := s.Store.GetTwoFactor(r.Context(), uid)
		if err != nil && !errors.Is(err, store.ErrNotFound) {
			s.fail(w, r, err)
			return
		}
		if tf == nil || !tf.Active {
			if s.Config.Admin2FARequired {
				writeError(w, r, http.StatusForbidden, "2fa_setup", "ative a verificação em duas etapas para abrir o painel")
				return
			}
			h(w, r)
			return
		}
		if ok, _ := s.check2FA(r, uid, tf); !ok {
			writeError(w, r, http.StatusForbidden, "2fa", "digite o código do app autenticador")
			return
		}
		h(w, r)
	})
}

func (s *Server) twoFAState(ctx context.Context, r *http.Request, uid string) (*twoFAState, error) {
	st := &twoFAState{Required: s.Config.Admin2FARequired, PassHours: int(pass2FATTL.Hours()),
		RememberDays: int(s.Config.Admin2FARemembered.Hours() / 24), Devices: []store.TrustedDevice{}}
	tf, err := s.Store.GetTwoFactor(ctx, uid)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		return nil, err
	}
	if tf != nil && tf.Active {
		st.Active = true
		st.RecoveryLeft = len(tf.Recovery)
		ok, dev := s.check2FA(r, uid, tf)
		st.Verified = ok
		if ok {
			if st.Devices, err = s.Store.ListTrustedDevices(ctx, uid, dev); err != nil {
				return nil, err
			}
		}
	}
	return st, nil
}

func (s *Server) handle2FAState(w http.ResponseWriter, r *http.Request) {
	st, err := s.twoFAState(r.Context(), r, principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, st)
}

// handle2FASetup creates a new secret (not active until a code confirms it).
func (s *Server) handle2FASetup(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	p := principal(r)
	tf, err := s.Store.GetTwoFactor(ctx, p.UserID)
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		s.fail(w, r, err)
		return
	}
	if tf != nil && tf.Active {
		writeError(w, r, http.StatusConflict, "2fa_active", "a verificação em duas etapas já está ligada")
		return
	}
	secret := auth.NewTOTPSecret()
	if err := s.Store.SaveTwoFactor(ctx, &store.TwoFactor{UserID: p.UserID, Secret: secret}); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"secret": secret, "uri": auth.TOTPURI(secret, p.Email, issuer2FA)})
}

type codeInput struct {
	Code     string `json:"code"`
	Remember bool   `json:"remember"`
}

// accept checks a TOTP code or a recovery code and saves the used step.
func (s *Server) accept(ctx context.Context, tf *store.TwoFactor, code string, allowRecovery bool) bool {
	if step, ok := auth.CheckTOTP(tf.Secret, code, time.Now(), tf.LastStep); ok {
		tf.LastStep = step
		return s.Store.SaveTwoFactor(ctx, tf) == nil
	}
	if !allowRecovery {
		return false
	}
	h := auth.HashRecoveryCode(code)
	for i, c := range tf.Recovery {
		if hmac.Equal([]byte(c), []byte(h)) {
			tf.Recovery = append(tf.Recovery[:i:i], tf.Recovery[i+1:]...)
			return s.Store.SaveTwoFactor(ctx, tf) == nil
		}
	}
	return false
}

// grant answers a successful code: a pass, or a remembered device.
func (s *Server) grant(w http.ResponseWriter, r *http.Request, tf *store.TwoFactor, remember bool, codes []string) {
	ctx := r.Context()
	uid := principal(r).UserID
	st, err := s.twoFAState(ctx, r, uid)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	st.Active, st.Verified, st.RecoveryLeft, st.RecoveryCodes = true, true, len(tf.Recovery), codes
	if remember && s.Config.Admin2FARemembered > 0 {
		tok := "d." + auth.NewOpaqueToken()
		id, err := s.Store.AddTrustedDevice(ctx, uid, auth.HashToken(tok), deviceName(r.UserAgent()), s.clientIP(r))
		if err != nil {
			s.fail(w, r, err)
			return
		}
		st.Token = tok
		st.Devices, _ = s.Store.ListTrustedDevices(ctx, uid, id)
	} else {
		tok, exp := s.newPass(uid, tf.Secret)
		st.Token, st.TokenExpires = tok, &exp
		st.Devices, _ = s.Store.ListTrustedDevices(ctx, uid, 0)
	}
	writeJSON(w, http.StatusOK, st)
}

func (s *Server) handle2FAEnable(w http.ResponseWriter, r *http.Request) {
	var in codeInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	tf, err := s.Store.GetTwoFactor(ctx, principal(r).UserID)
	if errors.Is(err, store.ErrNotFound) || (tf != nil && tf.Active) {
		writeError(w, r, http.StatusConflict, "2fa_setup_first", "gere o QR code antes de ativar")
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !s.accept(ctx, tf, in.Code, false) {
		writeError(w, r, http.StatusBadRequest, "2fa_wrong", "código errado ou vencido: confira o relógio do celular e tente o próximo")
		return
	}
	codes, hashes := auth.NewRecoveryCodes(recoveryLen)
	tf.Active, tf.Recovery = true, hashes
	if err := s.Store.SaveTwoFactor(ctx, tf); err != nil {
		s.fail(w, r, err)
		return
	}
	s.Log.Info("2fa enabled", "user", tf.UserID)
	s.grant(w, r, tf, in.Remember, codes)
}

func (s *Server) handle2FAVerify(w http.ResponseWriter, r *http.Request) {
	var in codeInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	tf, err := s.Store.GetTwoFactor(ctx, principal(r).UserID)
	if errors.Is(err, store.ErrNotFound) || (tf != nil && !tf.Active) {
		writeError(w, r, http.StatusConflict, "2fa_off", "a verificação em duas etapas não está ligada")
		return
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !s.accept(ctx, tf, in.Code, true) {
		_ = s.Store.RecordLogin(ctx, &store.LoginEvent{UserID: tf.UserID, Email: principal(r).Email, Reason: "2fa_errado", IP: s.clientIP(r), UserAgent: r.UserAgent()})
		writeError(w, r, http.StatusBadRequest, "2fa_wrong", "código errado ou vencido")
		return
	}
	s.grant(w, r, tf, in.Remember, nil)
}

// handle2FARecovery replaces the recovery codes (needs a valid pass).
func (s *Server) handle2FARecovery(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	tf, err := s.Store.GetTwoFactor(ctx, principal(r).UserID)
	if err != nil || !tf.Active {
		writeError(w, r, http.StatusConflict, "2fa_off", "a verificação em duas etapas não está ligada")
		return
	}
	codes, hashes := auth.NewRecoveryCodes(recoveryLen)
	tf.Recovery = hashes
	if err := s.Store.SaveTwoFactor(ctx, tf); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"recoveryCodes": codes})
}

// handle2FADisable turns it off (asks for a current code).
func (s *Server) handle2FADisable(w http.ResponseWriter, r *http.Request) {
	var in codeInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	tf, err := s.Store.GetTwoFactor(ctx, principal(r).UserID)
	if err != nil || !tf.Active {
		writeError(w, r, http.StatusConflict, "2fa_off", "a verificação em duas etapas não está ligada")
		return
	}
	if !s.accept(ctx, tf, in.Code, true) {
		writeError(w, r, http.StatusBadRequest, "2fa_wrong", "código errado ou vencido")
		return
	}
	if err := s.Store.DeleteTwoFactor(ctx, tf.UserID); err != nil {
		s.fail(w, r, err)
		return
	}
	s.Log.Info("2fa disabled", "user", tf.UserID)
	s.handle2FAState(w, r)
}

func (s *Server) handle2FAForgetDevices(w http.ResponseWriter, r *http.Request) {
	var id int64
	if v := r.PathValue("id"); v != "" {
		n, err := strconv.ParseInt(v, 10, 64)
		if err != nil || n <= 0 {
			badRequest(w, r, "invalid device id")
			return
		}
		id = n
	}
	if err := s.Store.ForgetTrustedDevices(r.Context(), principal(r).UserID, id); err != nil {
		s.fail(w, r, err)
		return
	}
	s.handle2FAState(w, r)
}

// deviceName turns a User-Agent into "Chrome no Windows".
func deviceName(ua string) string {
	b, o := browserOf(ua), platformOf(ua)
	switch {
	case strings.Contains(ua, "VisionTV"): // the app installed on the TV (apps/android, apps/webos)
		if o == "" || o == "Android" {
			o = "Android TV"
		}
		return "Vision na " + o
	case strings.HasPrefix(o, "TV "), o == smartTV:
		return o
	case b != "" && o != "":
		return b + " no " + o
	case b != "":
		return b
	case o != "":
		return o
	}
	return "Navegador"
}

func browserOf(ua string) string {
	l := strings.ToLower(ua)
	for _, x := range []struct{ k, n string }{
		{"edg/", "Edge"}, {"edgios", "Edge"}, {"opr/", "Opera"}, {"samsungbrowser", "Samsung Internet"},
		{"firefox", "Firefox"}, {"fxios", "Firefox"}, {"crios", "Chrome"}, {"chrome", "Chrome"}, {"safari", "Safari"},
		{"vlc", "VLC"}, {"lavf", "ffmpeg"}, {"curl", "curl"},
	} {
		if strings.Contains(l, x.k) {
			return x.n
		}
	}
	return ""
}

// otherTV matches the browsers of the TV brands without a name of their own here
// (the same list as frontend/src/tv/tv.ts).
const smartTV = "Smart TV"

var otherTV = regexp.MustCompile(`(?i)SMART-?TV|HbbTV|VIDAA|VIERA|NETTV|Opera TV|\bOMI/|Vewd|TitanOS|AQUOS|Maple|SonyDTV|VIZIO|SmartCast|CE-HTML`)

func platformOf(ua string) string {
	l := strings.ToLower(ua)
	switch {
	case strings.Contains(l, "iphone"):
		return "iPhone"
	case strings.Contains(l, "ipad"):
		return "iPad"
	case strings.Contains(l, "android") && (strings.Contains(l, " tv") || strings.Contains(l, "aft") || strings.Contains(l, "bravia")):
		return "Android TV"
	case strings.Contains(l, "android"):
		return "Android"
	case strings.Contains(l, "tizen") && strings.Contains(l, "tv"):
		return "TV Samsung"
	case strings.Contains(l, "web0s"), strings.Contains(l, "webos"), strings.Contains(l, "netcast"):
		return "TV LG"
	case otherTV.MatchString(ua):
		return smartTV
	case strings.Contains(l, "windows"):
		return "Windows"
	case strings.Contains(l, "mac os"), strings.Contains(l, "macintosh"):
		return "Mac"
	case strings.Contains(l, "cros"):
		return "Chromebook"
	case strings.Contains(l, "linux"):
		return "Linux"
	}
	return ""
}
