package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/mercadopago"
	"github.com/dhqdev/vision/backend/internal/store"
)

const testMPToken = "APP_USR-1234567890123456-010203-0123456789abcdef0123456789abcdef-123456789"

// fakeMP is a Mercado Pago in memory.
type fakeMP struct {
	mu       sync.Mutex
	payments map[string]map[string]any
	fail     int // status to answer to new charges
}

func newFakeMP(t *testing.T) *fakeMP {
	f := &fakeMP{payments: map[string]map[string]any{}}
	srv := httptest.NewServer(f)
	old := mercadopago.API
	mercadopago.API = srv.URL
	t.Cleanup(func() { mercadopago.API = old; srv.Close() })
	return f
}

func (f *fakeMP) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("Authorization") != "Bearer "+testMPToken {
		http.Error(w, `{"message":"invalid token"}`, http.StatusUnauthorized)
		return
	}
	switch {
	case r.URL.Path == "/users/me":
		_, _ = w.Write([]byte(`{"id":42,"nickname":"LOJA","email":"loja@example.com"}`))
	case r.Method == http.MethodPost && r.URL.Path == "/v1/payments":
		if f.fail != 0 {
			http.Error(w, `{"message":"no"}`, f.fail)
			return
		}
		p := map[string]any{}
		_ = json.NewDecoder(r.Body).Decode(&p)
		id := fmt.Sprint(1000 + len(f.payments))
		p["status"] = "pending"
		f.payments[id] = p
		fmt.Fprintf(w, `{"id":%s,"point_of_interaction":{"transaction_data":{"qr_code":"PIX%s"}}}`, id, id)
	default:
		p := f.payments[strings.TrimPrefix(r.URL.Path, "/v1/payments/")]
		if p == nil {
			http.NotFound(w, r)
			return
		}
		_ = json.NewEncoder(w).Encode(p)
	}
}

func (f *fakeMP) set(id, key string, v any) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.payments[id][key] = v
}

func (f *fakeMP) get(id, key string) any {
	f.mu.Lock()
	defer f.mu.Unlock()
	return f.payments[id][key]
}

type pixResp struct {
	PaymentID  int64  `json:"paymentId"`
	PlanID     int64  `json:"planId"`
	PriceCents int64  `json:"priceCents"`
	Code       string `json:"code"`
}

type pixStatus struct {
	Payment store.Payment `json:"payment"`
	Allowed bool          `json:"allowed"`
}

func gatewayOf(p pixResp) string { return strings.TrimPrefix(p.Code, "PIX") }

// billingAPI is an API with the billing on and one client.
func billingAPI(t *testing.T, trialDays int) (a *testAPI, mp *fakeMP, admin, client tokenResp) {
	t.Helper()
	mp = newFakeMP(t)
	a = newTestAPI(t, nil, true)
	if _, _, err := a.auth.EnsureSuperAdmin(context.Background(), "root@example.com", "super-secret-1"); err != nil {
		t.Fatal(err)
	}
	a.do("POST", "/api/auth/login", "", map[string]string{"email": "root@example.com", "password": "super-secret-1"}, 200, &admin)
	a.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "password1"}, 201, &client)
	a.do("PATCH", "/api/superadmin/billing", admin.AccessToken, map[string]any{"token": testMPToken, "trialDays": trialDays}, 200, nil)
	return a, mp, admin, client
}

func TestBillingOffChangesNothing(t *testing.T) {
	a := newTestAPI(t, nil, true)
	var u tokenResp
	a.do("POST", "/api/auth/register", "", map[string]string{"email": "first@example.com", "password": "password1"}, 201, nil)
	a.do("POST", "/api/auth/register", "", map[string]string{"email": "ana@example.com", "password": "password1"}, 201, &u)
	var b billingAccess
	a.do("GET", "/api/billing", u.AccessToken, nil, 200, &b)
	if b.Enabled || !b.Allowed || b.Subscription != nil {
		t.Fatalf("billing off: %+v", b)
	}
	if st, _, _ := a.get("/api/streams/movie/tt1", u.AccessToken, 0); st == http.StatusPaymentRequired {
		t.Fatal("blocked with the billing off")
	}
	a.do("POST", "/api/billing/pix", u.AccessToken, map[string]any{}, 409, nil)
}

func TestBillingPixFlow(t *testing.T) {
	a, mp, admin, ana := billingAPI(t, 0)
	tok := ana.AccessToken
	var b billingAccess
	a.do("GET", "/api/billing", tok, nil, 200, &b)
	if !b.Enabled || b.Allowed {
		t.Fatalf("without a subscription: %+v", b)
	}
	a.do("GET", "/api/streams/movie/tt1", tok, nil, 402, nil)
	a.do("POST", "/api/stream/resolve", tok, map[string]any{}, 402, nil)
	a.do("GET", "/api/billing", admin.AccessToken, nil, 200, &b)
	if !b.Allowed {
		t.Fatal("the super admin must never be blocked")
	}

	// No plan chosen: the cheapest. Asking again gives the same charge.
	var pix, again pixResp
	a.do("POST", "/api/billing/pix", tok, map[string]any{}, 200, &pix)
	a.do("POST", "/api/billing/pix", tok, map[string]any{"planId": pix.PlanID}, 200, &again)
	if pix.PriceCents != 990 || pix.Code == "" || again.PaymentID != pix.PaymentID {
		t.Fatalf("pix %+v, again %+v", pix, again)
	}
	id := gatewayOf(pix)
	if v := mp.get(id, "transaction_amount"); v != 9.9 {
		t.Fatalf("amount sent: %v", v)
	}
	if v := mp.get(id, "external_reference"); v != fmt.Sprintf("vision-%d", pix.PaymentID) {
		t.Fatalf("reference sent: %v", v)
	}
	path := fmt.Sprintf("/api/billing/pix/%d", pix.PaymentID)
	var st pixStatus
	a.do("GET", path, tok, nil, 200, &st)
	if st.Allowed || st.Payment.Status != "pending" {
		t.Fatalf("not paid yet: %+v", st)
	}
	// Someone else does not see it, and a notice for an unpaid charge gives nothing.
	a.do("GET", path, admin.AccessToken, nil, 404, nil)
	a.do("POST", "/api/pagamentos/mercadopago", "", map[string]any{"status": "approved", "data": map[string]any{"id": id}}, 200, nil)
	a.do("GET", "/api/billing", tok, nil, 200, &b)
	if b.Allowed {
		t.Fatal("a notice alone must not give access")
	}

	// Paid: notices and the app asking at the same time give the days once.
	mp.set(id, "status", "approved")
	var wg sync.WaitGroup
	for range 6 {
		wg.Go(func() {
			res, err := http.Post(a.srv.URL+"/api/pagamentos/mercadopago?data.id="+id, "application/json", strings.NewReader("{}"))
			if err == nil {
				res.Body.Close()
			}
		})
	}
	wg.Wait()
	a.do("GET", path, tok, nil, 200, &st)
	if !st.Allowed || st.Payment.Status != "approved" {
		t.Fatalf("paid: %+v", st)
	}
	a.do("GET", "/api/billing", tok, nil, 200, &b)
	if !b.Allowed || b.Subscription.DaysLeft == nil || *b.Subscription.DaysLeft != 30 {
		t.Fatalf("after paying: %+v", b.Subscription)
	}

	// Another plan paid early: the days are added and the plan changes.
	var plans struct{ Plans []store.Plan }
	a.do("GET", "/api/billing/plans", tok, nil, 200, &plans)
	yearly := plans.Plans[2]
	a.do("POST", "/api/billing/pix", tok, map[string]any{"planId": yearly.ID}, 200, &pix)
	mp.set(gatewayOf(pix), "status", "approved")
	a.do("GET", fmt.Sprintf("/api/billing/pix/%d", pix.PaymentID), tok, nil, 200, &st)
	var subs struct{ Subscriptions []store.Subscription }
	a.do("GET", "/api/superadmin/subscriptions?userId="+ana.User.ID, admin.AccessToken, nil, 200, &subs)
	if len(subs.Subscriptions) != 1 || *subs.Subscriptions[0].DaysLeft != 395 || subs.Subscriptions[0].PlanName != "Anual" {
		t.Fatalf("after paying the other plan: %+v", subs.Subscriptions)
	}
	var pays struct{ Payments []store.Payment }
	a.do("GET", "/api/billing/payments", tok, nil, 200, &pays)
	if len(pays.Payments) != 2 {
		t.Fatalf("payments: %+v", pays.Payments)
	}

	// Suspended by the super admin: blocked at once.
	a.do("PATCH", fmt.Sprintf("/api/superadmin/subscriptions/%d", subs.Subscriptions[0].ID), admin.AccessToken, map[string]any{"status": "suspended"}, 200, nil)
	a.do("GET", "/api/streams/movie/tt1", tok, nil, 402, nil)
}

func TestBillingRefusesWrongPayment(t *testing.T) {
	a, mp, _, ana := billingAPI(t, 0)
	var pix pixResp
	var st pixStatus
	a.do("POST", "/api/billing/pix", ana.AccessToken, map[string]any{}, 200, &pix)
	mp.set(gatewayOf(pix), "status", "approved")
	mp.set(gatewayOf(pix), "transaction_amount", 0.01)
	a.do("GET", fmt.Sprintf("/api/billing/pix/%d", pix.PaymentID), ana.AccessToken, nil, 200, &st)
	if st.Allowed || st.Payment.Status != "refused" {
		t.Fatalf("wrong price: %+v", st)
	}
	a.do("POST", "/api/billing/pix", ana.AccessToken, map[string]any{}, 200, &pix)
	mp.set(gatewayOf(pix), "status", "cancelled")
	a.do("GET", fmt.Sprintf("/api/billing/pix/%d", pix.PaymentID), ana.AccessToken, nil, 200, &st)
	if st.Allowed || st.Payment.Status != "expired" {
		t.Fatalf("cancelled: %+v", st)
	}
	// A charge Mercado Pago refuses leaves nothing behind.
	mp.fail = 400
	a.do("POST", "/api/billing/pix", ana.AccessToken, map[string]any{}, 424, nil)
	if n, _ := a.store.CountPayments(context.Background(), ana.User.ID, time.Unix(0, 0)); n != 2 {
		t.Fatalf("%d charges kept, want 2", n)
	}
}

func TestBillingTrial(t *testing.T) {
	a, mp, admin, ana := billingAPI(t, 3)
	// The super admin inside the account does not start the client's trial.
	var inside tokenResp
	a.do("POST", "/api/superadmin/users/"+ana.User.ID+"/impersonate", admin.AccessToken, nil, 200, &inside)
	var b billingAccess
	a.do("GET", "/api/billing", inside.AccessToken, nil, 200, &b)
	if b.Subscription != nil {
		t.Fatalf("trial started by the super admin: %+v", b.Subscription)
	}
	a.do("GET", "/api/billing", ana.AccessToken, nil, 200, &b)
	if !b.Allowed || !b.Subscription.Trial || *b.Subscription.DaysLeft != 3 {
		t.Fatalf("trial: %+v", b.Subscription)
	}
	// Paying ends the trial: 30 days, not 33.
	var pix pixResp
	a.do("POST", "/api/billing/pix", ana.AccessToken, map[string]any{}, 200, &pix)
	mp.set(gatewayOf(pix), "status", "approved")
	a.do("GET", fmt.Sprintf("/api/billing/pix/%d", pix.PaymentID), ana.AccessToken, nil, 200, nil)
	a.do("GET", "/api/billing", ana.AccessToken, nil, 200, &b)
	if b.Subscription.Trial || *b.Subscription.DaysLeft != 30 {
		t.Fatalf("after paying: %+v", b.Subscription)
	}
	// Only one trial per account, even without any subscription left.
	var subs struct{ Subscriptions []store.Subscription }
	a.do("GET", "/api/superadmin/subscriptions", admin.AccessToken, nil, 200, &subs)
	for _, x := range subs.Subscriptions {
		a.do("DELETE", fmt.Sprintf("/api/superadmin/subscriptions/%d", x.ID), admin.AccessToken, nil, 204, nil)
	}
	a.do("GET", "/api/billing", ana.AccessToken, nil, 200, &b)
	if b.Allowed {
		t.Fatal("second trial given")
	}
}

func TestBillingPanel(t *testing.T) {
	a, mp, admin, ana := billingAPI(t, 0)
	tok := admin.AccessToken
	a.do("GET", "/api/superadmin/billing", ana.AccessToken, nil, 403, nil)
	_, raw, _ := a.get("/api/superadmin/billing", tok, 200)
	if strings.Contains(string(raw), testMPToken) || !strings.Contains(string(raw), "LOJA") {
		t.Fatalf("settings: %s", raw)
	}
	for _, bad := range []string{"xyz", "APP_USR-0a1b2c3d-0a1b-0a1b-0a1b-0a1b2c3d4e5f", testMPToken + "9"} {
		a.do("PATCH", "/api/superadmin/billing", tok, map[string]any{"token": bad}, 400, nil)
	}
	a.do("POST", "/api/superadmin/billing/check", tok, nil, 200, nil)

	var test mercadopago.Pix
	var st struct{ Status string }
	a.do("POST", "/api/superadmin/billing/test-pix", tok, nil, 200, &test)
	a.do("GET", "/api/superadmin/billing/test-pix/"+test.ID, tok, nil, 200, &st)
	if st.Status != "pending" {
		t.Fatalf("test pix: %+v", st)
	}

	// With the secret of the webhook saved, a notice without a signature is ignored.
	a.do("PATCH", "/api/superadmin/billing", tok, map[string]any{"secret": "segredo"}, 200, nil)
	var pix pixResp
	a.do("POST", "/api/billing/pix", ana.AccessToken, map[string]any{}, 200, &pix)
	mp.set(gatewayOf(pix), "status", "approved")
	a.do("POST", "/api/pagamentos/mercadopago?data.id="+gatewayOf(pix), "", map[string]any{}, 200, nil)
	if p, _ := a.store.GetPayment(context.Background(), pix.PaymentID); p.Status != "pending" {
		t.Fatalf("notice without signature accepted: %+v", p)
	}

	// Plans: with history they only leave the sale.
	var plan store.Plan
	var del struct{ Deactivated bool }
	a.do("POST", "/api/superadmin/plans", tok, map[string]any{"name": "Semanal", "priceCents": 300, "durationDays": 7}, 201, &plan)
	a.do("POST", "/api/superadmin/plans", tok, map[string]any{"name": ""}, 400, nil)
	a.do("PATCH", fmt.Sprintf("/api/superadmin/plans/%d", plan.ID), tok, map[string]any{"priceCents": 350}, 200, &plan)
	if plan.PriceCents != 350 || plan.Name != "Semanal" {
		t.Fatalf("plan: %+v", plan)
	}
	var sub store.Subscription
	a.do("POST", "/api/superadmin/subscriptions", tok, map[string]any{"userId": ana.User.ID, "planId": plan.ID}, 201, &sub)
	if *sub.DaysLeft != 7 || sub.PriceCents != 350 || sub.State != "active" {
		t.Fatalf("subscription: %+v", sub)
	}
	a.do("DELETE", fmt.Sprintf("/api/superadmin/plans/%d", plan.ID), tok, nil, 200, &del)
	if !del.Deactivated {
		t.Fatal("plan with history deleted")
	}
	path := fmt.Sprintf("/api/superadmin/subscriptions/%d", sub.ID)
	a.do("POST", path+"/renew", tok, map[string]any{"days": 10}, 200, &sub)
	if *sub.DaysLeft != 17 {
		t.Fatalf("renewed: %+v", sub)
	}
	a.do("PATCH", path, tok, map[string]any{"expiresAt": 1}, 400, nil)
	a.do("PATCH", path, tok, map[string]any{"lifetime": true}, 200, &sub)
	if sub.ExpiresAt != nil || sub.State != "active" {
		t.Fatalf("lifetime: %+v", sub)
	}

	// Token removed: everyone uses the app again.
	a.do("DELETE", path, tok, nil, 204, nil)
	a.do("GET", "/api/streams/movie/tt1", ana.AccessToken, nil, 402, nil)
	a.do("PATCH", "/api/superadmin/billing", tok, map[string]any{"token": ""}, 200, nil)
	var b billingAccess
	a.do("GET", "/api/billing", ana.AccessToken, nil, 200, &b)
	if !b.Allowed {
		t.Fatal("still blocked with the billing off")
	}
}
