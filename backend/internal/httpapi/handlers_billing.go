package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/dhqdev/vision/backend/internal/mercadopago"
	"github.com/dhqdev/vision/backend/internal/store"
)

// Billing by Pix (Mercado Pago). It is off until the super admin saves the
// Access Token in the panel: without it everyone uses the app as before.

// Where the settings are kept (store app_state).
const (
	keyMPToken     = "billing.mp_token"
	keyMPSecret    = "billing.mp_secret"
	keyMPAccount   = "billing.mp_account"
	keyMPCheckedAt = "billing.mp_checked_at"
	keyMPError     = "billing.mp_error"
	keyTrialDays   = "billing.trial_days"

	defaultTrialDays = 1
	maxPixPerDay     = 20
	billingRef       = "vision-"
	billingTestRef   = "vision-teste-"
	billingWebhook   = "/api/pagamentos/mercadopago"
)

func (s *Server) billingState(ctx context.Context, key string) (string, error) {
	v, err := s.Store.GetState(ctx, key)
	if errors.Is(err, store.ErrNotFound) {
		return "", nil
	}
	return v, err
}

func (s *Server) trialDays(ctx context.Context) (int64, error) {
	v, err := s.billingState(ctx, keyTrialDays)
	if err != nil {
		return 0, err
	}
	if n, err := strconv.ParseInt(v, 10, 64); err == nil && n >= 0 {
		return n, nil
	}
	return defaultTrialDays, nil
}

type billingAccess struct {
	Enabled      bool                `json:"enabled"` // is there billing on this server?
	Allowed      bool                `json:"allowed"` // can this account use the app now?
	Subscription *store.Subscription `json:"subscription"`
}

// accessOf says whether the account can use the app. A client that never had
// a subscription gets the free days here, on the first use (not when it is the
// super admin inside the account).
func (s *Server) accessOf(r *http.Request) (*billingAccess, error) {
	ctx, p := r.Context(), principal(r)
	token, err := s.billingState(ctx, keyMPToken)
	if err != nil {
		return nil, err
	}
	a := &billingAccess{Enabled: token != ""}
	sub, inForce, err := s.Store.CurrentSubscription(ctx, p.UserID)
	if err != nil {
		return nil, err
	}
	if sub == nil && a.Enabled && !p.IsAdmin() && !s.byAdmin(r) {
		days, err := s.trialDays(ctx)
		if err != nil {
			return nil, err
		}
		if can, err := s.Store.CanGetTrial(ctx, p.UserID); err != nil {
			return nil, err
		} else if can && days > 0 {
			if _, err := s.Store.GiveTrial(ctx, p.UserID, days); err != nil {
				return nil, err
			}
			if sub, inForce, err = s.Store.CurrentSubscription(ctx, p.UserID); err != nil {
				return nil, err
			}
		}
	}
	a.Subscription = sub
	a.Allowed = !a.Enabled || p.IsAdmin() || inForce
	return a, nil
}

// byAdmin tells the super admin that entered the account of the client.
func (s *Server) byAdmin(r *http.Request) bool {
	tok, _ := bearer(r)
	claims, err := s.Auth.ParseAccess(tok)
	if err != nil || claims.Session == "" {
		return false
	}
	by, err := s.Store.SessionByAdmin(r.Context(), claims.Session)
	return err == nil && by
}

// paid is authed for what plays videos: it needs a subscription in force.
func (s *Server) paid(h http.HandlerFunc) http.Handler {
	return s.authed(func(w http.ResponseWriter, r *http.Request) {
		a, err := s.accessOf(r)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		if !a.Allowed {
			writeError(w, r, http.StatusPaymentRequired, "subscription_required", "Sua assinatura não está ativa. Escolha um plano para continuar assistindo.")
			return
		}
		h(w, r)
	})
}

// Client ---------------------------------------------------------------------

func (s *Server) handleBilling(w http.ResponseWriter, r *http.Request) {
	a, err := s.accessOf(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) handleBillingPlans(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListPlans(r.Context(), true)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	for i := range list {
		list[i].Subscribers = 0 // only for the panel
	}
	writeJSON(w, http.StatusOK, map[string]any{"plans": list})
}

func (s *Server) handleBillingPix(w http.ResponseWriter, r *http.Request) {
	ctx, uid := r.Context(), principal(r).UserID
	var in struct {
		PlanID int64 `json:"planId"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	token, err := s.billingState(ctx, keyMPToken)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if token == "" {
		// 409 and not 503: the app tries a 503 again by itself.
		writeError(w, r, http.StatusConflict, "billing_off", "O pagamento ainda não foi configurado. Fale com o suporte.")
		return
	}
	var plan *store.Plan
	if in.PlanID > 0 {
		plan, err = s.Store.GetPlan(ctx, in.PlanID)
	} else {
		plan, err = s.Store.CheapestPlan(ctx)
	}
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		s.fail(w, r, err)
		return
	}
	if err != nil || !plan.Active || plan.PriceCents <= 0 {
		writeError(w, r, http.StatusBadRequest, "plan_unavailable", "Este plano não está disponível.")
		return
	}
	// The open charge of the same plan is used again (went away and came back).
	pay, err := s.Store.OpenPayment(ctx, uid, plan)
	if errors.Is(err, store.ErrNotFound) {
		pay = s.newPix(w, r, token, plan)
		if pay == nil {
			return // already answered
		}
	} else if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"paymentId": pay.ID, "planId": plan.ID, "planName": plan.Name, "days": pay.Days, "priceCents": pay.PriceCents,
		"code": pay.PixCode, "expiresAt": pay.ExpiresAt,
	})
}

func (s *Server) newPix(w http.ResponseWriter, r *http.Request, token string, plan *store.Plan) *store.Payment {
	ctx, uid := r.Context(), principal(r).UserID
	n, err := s.Store.CountPayments(ctx, uid, time.Now().Add(-24*time.Hour))
	if err != nil {
		s.fail(w, r, err)
		return nil
	}
	if n >= maxPixPerDay {
		writeError(w, r, http.StatusTooManyRequests, "too_many_pix", "Muitos Pix gerados hoje. Fale com o suporte.")
		return nil
	}
	u, err := s.Store.GetUserByID(ctx, uid)
	if err != nil {
		s.fail(w, r, err)
		return nil
	}
	id, err := s.Store.CreatePayment(ctx, uid, plan)
	if err != nil {
		s.fail(w, r, err)
		return nil
	}
	// From here on the charge exists at Mercado Pago or not at all: the client
	// closing the screen does not leave it half done.
	ctx = context.WithoutCancel(ctx)
	pix, err := mercadopago.CreatePix(ctx, token, mercadopago.Charge{
		Cents: plan.PriceCents, Description: "Vision " + plan.Name, Email: u.Email,
		Reference: billingRef + strconv.FormatInt(id, 10), NotifyURL: s.publicBase(r) + billingWebhook,
	})
	if err == nil {
		err = s.Store.SetPaymentPix(ctx, id, pix.ID, pix.Code, pix.ExpiresAt)
	}
	if err != nil {
		_ = s.Store.DropPayment(ctx, id)
		s.failMP(w, r, err)
		return nil
	}
	pay, err := s.Store.GetPayment(ctx, id)
	if err != nil {
		s.fail(w, r, err)
		return nil
	}
	return pay
}

// failMP answers an error of Mercado Pago with the message for people, and
// leaves the details in the log.
func (s *Server) failMP(w http.ResponseWriter, r *http.Request, err error) {
	for _, known := range []error{mercadopago.ErrTokenRefused, mercadopago.ErrChargeRefused, mercadopago.ErrUnavailable} {
		if errors.Is(err, known) {
			s.Log.Warn("mercado pago", "err", err, "requestId", reqID(r))
			writeError(w, r, http.StatusFailedDependency, "mercadopago", known.Error())
			return
		}
	}
	s.fail(w, r, err)
}

// publicBase is the address of the site, for Mercado Pago to send the notice.
func (s *Server) publicBase(r *http.Request) string {
	if s.Config.PublicURL != "" {
		return s.Config.PublicURL
	}
	proto := "http"
	if r.TLS != nil || (s.Config.TrustProxy && r.Header.Get("X-Forwarded-Proto") == "https") {
		proto = "https"
	}
	return proto + "://" + r.Host
}

// checkPayment asks Mercado Pago whether the Pix was paid; paid and right, the
// days are given.
func (s *Server) checkPayment(ctx context.Context, pay *store.Payment) (*store.Payment, error) {
	if pay.Status != store.PayPending || pay.GatewayID == "" {
		return pay, nil
	}
	token, err := s.billingState(ctx, keyMPToken)
	if err != nil || token == "" {
		return pay, err
	}
	mp, err := mercadopago.GetPayment(ctx, token, pay.GatewayID)
	if err != nil {
		s.Log.Warn("pix not checked", "payment", pay.ID, "err", err)
		return pay, nil // asked again in a few seconds
	}
	switch {
	case mp.Paid() && (mp.Reference != billingRef+strconv.FormatInt(pay.ID, 10) || mp.Cents != pay.PriceCents):
		s.Log.Warn("pix paid with another price or reference", "payment", pay.ID, "reference", mp.Reference, "cents", mp.Cents)
		err = s.Store.ClosePayment(ctx, pay.ID, store.PayRefused, "Valor ou referência diferente no banco")
	case mp.Paid():
		var first bool
		if first, err = s.Store.ApprovePayment(ctx, pay.ID); err == nil && first {
			s.Log.Info("pix approved", "payment", pay.ID, "days", pay.Days)
			s.billingChanged(pay.UserID)
		}
	case mp.Dead():
		err = s.Store.ClosePayment(ctx, pay.ID, store.PayExpired, "")
	default:
		return pay, nil
	}
	if err != nil {
		return pay, err
	}
	return s.Store.GetPayment(ctx, pay.ID)
}

// billingChanged tells the open apps of the account to look at the subscription again.
func (s *Server) billingChanged(userID string) {
	s.chat.toUser(userID, map[string]any{"type": "billing"})
}

func (s *Server) handleBillingPixStatus(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	pay, err := s.Store.GetPayment(r.Context(), id)
	if err == nil && pay.UserID != principal(r).UserID {
		err = store.ErrNotFound
	}
	if err == nil {
		pay, err = s.checkPayment(context.WithoutCancel(r.Context()), pay)
	}
	if err != nil {
		s.fail(w, r, err)
		return
	}
	a, err := s.accessOf(r)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"payment": pay, "allowed": a.Allowed})
}

func (s *Server) handleBillingPayments(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListPayments(r.Context(), principal(r).UserID, "", 20)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"payments": list})
}

// handleMercadoPagoNotice always answers 200 (Mercado Pago repeats the notice
// otherwise). The notice only makes the server ask for the payment there:
// nothing is approved by what the body says.
func (s *Server) handleMercadoPagoNotice(w http.ResponseWriter, r *http.Request) {
	defer writeJSON(w, http.StatusOK, map[string]any{"ok": true})
	q := r.URL.Query()
	id := q.Get("data.id")
	if id == "" {
		id = q.Get("id")
	}
	if id == "" {
		var in struct {
			ID   json.RawMessage `json:"id"`
			Data struct {
				ID json.RawMessage `json:"id"`
			} `json:"data"`
		}
		_ = readJSON(r, &in)
		if id = strings.Trim(string(in.Data.ID), `"`); id == "" {
			id = strings.Trim(string(in.ID), `"`)
		}
	}
	if !mercadopago.ValidID(id) {
		return
	}
	ctx := context.WithoutCancel(r.Context())
	secret, err := s.billingState(ctx, keyMPSecret)
	if err != nil {
		s.Log.Error("mercado pago notice", "err", err)
		return
	}
	// The request id that was signed is the one of Mercado Pago, not the one the middleware makes.
	if secret != "" && !mercadopago.ValidNotice(secret, r.Header.Get("X-Signature"), r.Header.Get("X-Request-Id"), id) {
		s.Log.Warn("mercado pago notice with a wrong signature", "id", id)
		return
	}
	pay, err := s.Store.GetPaymentByGateway(ctx, id)
	if err == nil {
		_, err = s.checkPayment(ctx, pay)
	}
	if err != nil && !errors.Is(err, store.ErrNotFound) {
		s.Log.Error("mercado pago notice", "id", id, "err", err)
	}
}

// Super admin: plans ---------------------------------------------------------

func (s *Server) handlePanelPlans(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListPlans(r.Context(), false)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"plans": list})
}

const (
	maxPriceCents = 10_000_000
	maxDays       = 36_500
)

// handlePanelSavePlan creates (POST) or changes (PATCH) a plan.
func (s *Server) handlePanelSavePlan(w http.ResponseWriter, r *http.Request) {
	status := http.StatusOK
	p := &store.Plan{DurationDays: 30, Active: true}
	if r.Method == http.MethodPost {
		status = http.StatusCreated
	} else {
		id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
		var err error
		if p, err = s.Store.GetPlan(r.Context(), id); err != nil {
			s.fail(w, r, err)
			return
		}
	}
	var in struct {
		Name         *string `json:"name"`
		Description  *string `json:"description"`
		PriceCents   *int64  `json:"priceCents"`
		DurationDays *int64  `json:"durationDays"`
		Active       *bool   `json:"active"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if in.Name != nil {
		p.Name = strings.TrimSpace(*in.Name)
	}
	if in.Description != nil {
		p.Description = strings.TrimSpace(*in.Description)
	}
	if in.PriceCents != nil {
		p.PriceCents = *in.PriceCents
	}
	if in.DurationDays != nil {
		p.DurationDays = *in.DurationDays
	}
	if in.Active != nil {
		p.Active = *in.Active
	}
	switch {
	case p.Name == "" || utf8.RuneCountInString(p.Name) > 80 || utf8.RuneCountInString(p.Description) > 300:
		badRequest(w, r, "O plano precisa de um nome de até 80 letras (e a descrição, até 300).")
		return
	case p.PriceCents < 0 || p.PriceCents > maxPriceCents:
		badRequest(w, r, "Confira o preço do plano.")
		return
	case p.DurationDays < 1 || p.DurationDays > maxDays:
		badRequest(w, r, "Informe quantos dias o plano dura.")
		return
	}
	if err := s.Store.SavePlan(r.Context(), p); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, status, p)
}

func (s *Server) handlePanelDeletePlan(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	deactivated, err := s.Store.DeletePlan(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"ok": true, "deactivated": deactivated})
}

// Super admin: subscriptions -------------------------------------------------

func (s *Server) handlePanelSubscriptions(w http.ResponseWriter, r *http.Request) {
	list, err := s.Store.ListSubscriptions(r.Context(), r.URL.Query().Get("userId"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"subscriptions": list})
}

type subscriptionInput struct {
	UserID     string  `json:"userId"`
	Status     *string `json:"status"`
	PlanID     *int64  `json:"planId"` // 0: no plan
	StartsAt   *int64  `json:"startsAt"`
	ExpiresAt  *int64  `json:"expiresAt"`
	Days       *int64  `json:"days"`
	Lifetime   bool    `json:"lifetime"`
	PriceCents *int64  `json:"priceCents"`
	Note       *string `json:"note"`
}

// errInput is a mistake in what was sent (its message is for people).
type errInput string

func (e errInput) Error() string { return string(e) }

func (s *Server) failInput(w http.ResponseWriter, r *http.Request, err error) {
	var bad errInput
	if errors.As(err, &bad) {
		badRequest(w, r, bad.Error())
		return
	}
	s.fail(w, r, err)
}

// apply puts what was sent in the subscription; plan is the one of PlanID.
func (in *subscriptionInput) apply(a *store.Subscription, plan *store.Plan) error {
	if in.Status != nil {
		switch *in.Status {
		case store.SubActive, store.SubSuspended, store.SubCancelled:
			a.Status = *in.Status
		default:
			return errInput("Situação inválida.")
		}
	}
	if in.PlanID != nil {
		a.PlanID = nil
		if plan != nil {
			a.PlanID = &plan.ID
		}
	}
	if in.StartsAt != nil {
		a.StartsAt = *in.StartsAt
	}
	if in.Days != nil && (*in.Days < 1 || *in.Days > maxDays) {
		return errInput("Informe quantos dias.")
	}
	switch {
	case in.Lifetime:
		a.ExpiresAt = nil
	case in.ExpiresAt != nil:
		a.ExpiresAt = in.ExpiresAt
	case in.Days != nil:
		end := a.StartsAt + *in.Days*int64(24*time.Hour/time.Millisecond)
		a.ExpiresAt = &end
	}
	if in.PriceCents != nil {
		if *in.PriceCents < 0 || *in.PriceCents > maxPriceCents {
			return errInput("Confira o valor.")
		}
		a.PriceCents = *in.PriceCents
	}
	if in.Note != nil {
		a.Note = strings.TrimSpace(*in.Note)
		if utf8.RuneCountInString(a.Note) > 500 {
			return errInput("A observação é longa demais.")
		}
	}
	if a.ExpiresAt != nil && *a.ExpiresAt <= a.StartsAt {
		return errInput("O vencimento precisa ser depois do início.")
	}
	return nil
}

func (s *Server) planOf(ctx context.Context, id *int64) (*store.Plan, error) {
	if id == nil || *id == 0 {
		return nil, nil
	}
	p, err := s.Store.GetPlan(ctx, *id)
	if errors.Is(err, store.ErrNotFound) {
		return nil, errInput("Este plano não existe mais.")
	}
	return p, err
}

func (s *Server) handlePanelCreateSubscription(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in subscriptionInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	u, err := s.Store.GetUserByID(ctx, in.UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	plan, err := s.planOf(ctx, in.PlanID)
	if err != nil {
		s.failInput(w, r, err)
		return
	}
	a := &store.Subscription{UserID: u.ID, Status: store.SubActive, StartsAt: time.Now().UnixMilli()}
	days := int64(30)
	if plan != nil {
		a.PriceCents, days = plan.PriceCents, plan.DurationDays
	}
	if in.Days == nil {
		in.Days = &days
	}
	if err := in.apply(a, plan); err != nil {
		s.failInput(w, r, err)
		return
	}
	if err := s.Store.CreateSubscription(ctx, a); err != nil {
		s.fail(w, r, err)
		return
	}
	s.billingChanged(a.UserID)
	saved, err := s.Store.GetSubscription(ctx, a.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, saved)
}

func (s *Server) handlePanelPatchSubscription(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var in subscriptionInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	plan, err := s.planOf(r.Context(), in.PlanID)
	if err != nil {
		s.failInput(w, r, err)
		return
	}
	s.changeSubscription(w, r, id, func(a *store.Subscription) error { return in.apply(a, plan) })
}

func (s *Server) handlePanelRenewSubscription(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	var in struct {
		Days *int64 `json:"days"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	s.changeSubscription(w, r, id, func(a *store.Subscription) error {
		days := a.PlanDays
		if in.Days != nil {
			days = *in.Days
		} else if days == 0 {
			days = 30
		}
		if days < 1 || days > maxDays {
			return errInput("Informe quantos dias.")
		}
		a.Extend(days)
		a.Status = store.SubActive
		return nil
	})
}

func (s *Server) changeSubscription(w http.ResponseWriter, r *http.Request, id int64, change func(*store.Subscription) error) {
	a, err := s.Store.UpdateSubscription(r.Context(), id, change)
	if err != nil {
		s.failInput(w, r, err)
		return
	}
	s.billingChanged(a.UserID)
	writeJSON(w, http.StatusOK, a)
}

func (s *Server) handlePanelDeleteSubscription(w http.ResponseWriter, r *http.Request) {
	id, _ := strconv.ParseInt(r.PathValue("id"), 10, 64)
	uid, err := s.Store.DeleteSubscription(r.Context(), id)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	s.billingChanged(uid)
	w.WriteHeader(http.StatusNoContent)
}

// Super admin: payments and Mercado Pago -------------------------------------

func (s *Server) handlePanelPayments(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	list, err := s.Store.ListPayments(r.Context(), q.Get("userId"), q.Get("status"), 300)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"payments": list})
}

type billingSettings struct {
	Enabled     bool   `json:"enabled"`
	TokenStart  string `json:"tokenStart"` // the token itself never goes back to the browser
	TokenEnd    string `json:"tokenEnd"`
	Test        bool   `json:"test"` // a TEST- token: no real money
	SecretSaved bool   `json:"secretSaved"`
	Account     string `json:"account"` // of the last check that worked
	CheckedAt   int64  `json:"checkedAt,omitempty"`
	Error       string `json:"error"`
	TrialDays   int64  `json:"trialDays"`
	WebhookURL  string `json:"webhookUrl"`
}

func (s *Server) writeBillingSettings(w http.ResponseWriter, r *http.Request) {
	v := map[string]string{}
	for _, k := range []string{keyMPToken, keyMPSecret, keyMPAccount, keyMPCheckedAt, keyMPError} {
		x, err := s.billingState(r.Context(), k)
		if err != nil {
			s.fail(w, r, err)
			return
		}
		v[k] = x
	}
	days, err := s.trialDays(r.Context())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	token := v[keyMPToken]
	out := billingSettings{Enabled: token != "", Test: strings.HasPrefix(token, "TEST-"), SecretSaved: v[keyMPSecret] != "",
		Account: v[keyMPAccount], Error: v[keyMPError], TrialDays: days, WebhookURL: s.publicBase(r) + billingWebhook}
	out.CheckedAt, _ = strconv.ParseInt(v[keyMPCheckedAt], 10, 64)
	if token != "" {
		start, _, _ := strings.Cut(token, "-")
		out.TokenStart, out.TokenEnd = start+"-", token[len(token)-6:]
	}
	writeJSON(w, http.StatusOK, out)
}

func (s *Server) handlePanelBilling(w http.ResponseWriter, r *http.Request) {
	s.writeBillingSettings(w, r)
}

// checkMPToken is what to save about the check of a token. A refused token is
// an error; without an answer the token is kept, with a warning.
func (s *Server) checkMPToken(ctx context.Context, token string) (map[string]string, error) {
	account, err := mercadopago.CheckToken(ctx, token)
	if errors.Is(err, mercadopago.ErrTokenRefused) {
		return nil, errInput(err.Error())
	}
	if err != nil {
		s.Log.Warn("mercado pago token not checked", "err", err)
		return map[string]string{keyMPAccount: "", keyMPCheckedAt: "",
			keyMPError: "Salvo, mas não deu para falar com o Mercado Pago agora. Use Testar conexão daqui a pouco."}, nil
	}
	return map[string]string{keyMPAccount: account, keyMPCheckedAt: strconv.FormatInt(time.Now().UnixMilli(), 10), keyMPError: ""}, nil
}

func (s *Server) saveBillingStates(ctx context.Context, m map[string]string) error {
	for k, v := range m {
		if err := s.Store.SetState(ctx, k, v); err != nil {
			return err
		}
	}
	return nil
}

func (s *Server) handlePanelSaveBilling(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	var in struct {
		Token     *string `json:"token"`  // "" turns the billing off
		Secret    *string `json:"secret"` // of the webhook
		TrialDays *int64  `json:"trialDays"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	save := map[string]string{}
	if in.TrialDays != nil {
		if *in.TrialDays < 0 || *in.TrialDays > 365 {
			badRequest(w, r, "O teste grátis vai de 0 a 365 dias.")
			return
		}
		save[keyTrialDays] = strconv.FormatInt(*in.TrialDays, 10)
	}
	if in.Secret != nil {
		save[keyMPSecret] = strings.TrimSpace(*in.Secret)
	}
	if in.Token != nil {
		token := strings.TrimSpace(*in.Token)
		check := map[string]string{keyMPAccount: "", keyMPCheckedAt: "", keyMPError: ""}
		if token != "" {
			if (!strings.HasPrefix(token, "APP_USR-") && !strings.HasPrefix(token, "TEST-")) || len(token) < 20 || strings.ContainsAny(token, " \t\r\n") {
				badRequest(w, r, "O Access Token do Mercado Pago começa com APP_USR-")
				return
			}
			if mercadopago.LooksLikePublicKey(token) {
				badRequest(w, r, "Isso é a Public Key, não o Access Token. No Mercado Pago, em Credenciais de produção, copie o campo Access Token (é bem mais comprido, com números no começo).")
				return
			}
			var err error
			if check, err = s.checkMPToken(ctx, token); err != nil {
				s.failInput(w, r, err)
				return
			}
		}
		save[keyMPToken] = token
		for k, v := range check {
			save[k] = v
		}
	}
	if err := s.saveBillingStates(ctx, save); err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeBillingSettings(w, r)
}

func (s *Server) mpTokenOrFail(w http.ResponseWriter, r *http.Request) string {
	token, err := s.billingState(r.Context(), keyMPToken)
	if err != nil {
		s.fail(w, r, err)
	} else if token == "" {
		writeError(w, r, http.StatusConflict, "billing_off", "Ligue o Mercado Pago primeiro.")
	}
	return token
}

// handlePanelCheckBilling checks the saved token again and keeps the result.
func (s *Server) handlePanelCheckBilling(w http.ResponseWriter, r *http.Request) {
	token := s.mpTokenOrFail(w, r)
	if token == "" {
		return
	}
	check, err := s.checkMPToken(r.Context(), token)
	if err != nil {
		check = map[string]string{keyMPAccount: "", keyMPCheckedAt: "", keyMPError: err.Error()}
	}
	if err := s.saveBillingStates(r.Context(), check); err != nil {
		s.fail(w, r, err)
		return
	}
	s.writeBillingSettings(w, r)
}

// handlePanelTestPix creates a real charge of R$ 1,00 for the super admin to
// try the whole way. It gives days to nobody.
func (s *Server) handlePanelTestPix(w http.ResponseWriter, r *http.Request) {
	token := s.mpTokenOrFail(w, r)
	if token == "" {
		return
	}
	u, err := s.Store.GetUserByID(r.Context(), principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	pix, err := mercadopago.CreatePix(r.Context(), token, mercadopago.Charge{
		Cents: 100, Description: "Vision teste R$ 1,00", Email: u.Email, Reference: fmt.Sprintf("%s%d", billingTestRef, time.Now().UnixMilli()),
	})
	if err != nil {
		s.failMP(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, pix)
}

func (s *Server) handlePanelTestPixStatus(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !mercadopago.ValidID(id) {
		s.fail(w, r, store.ErrNotFound)
		return
	}
	token := s.mpTokenOrFail(w, r)
	if token == "" {
		return
	}
	p, err := mercadopago.GetPayment(r.Context(), token, id)
	if err != nil {
		s.failMP(w, r, err)
		return
	}
	if !strings.HasPrefix(p.Reference, billingTestRef) {
		s.fail(w, r, store.ErrNotFound)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"status": p.Status})
}
