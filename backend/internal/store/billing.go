package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"strings"
	"time"
)

const dayMs = int64(24 * time.Hour / time.Millisecond)

// Subscription statuses.
const (
	SubActive    = "active"
	SubSuspended = "suspended"
	SubCancelled = "cancelled"
)

// Payment statuses.
const (
	PayPending  = "pending"
	PayApproved = "approved"
	PayRefused  = "refused"
	PayExpired  = "expired"
)

// Plan is what a client can buy. Times of the billing are unix milliseconds.
type Plan struct {
	ID           int64  `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	PriceCents   int64  `json:"priceCents"`
	DurationDays int64  `json:"durationDays"`
	Active       bool   `json:"active"`
	CreatedAt    int64  `json:"createdAt"`
	Subscribers  int    `json:"subscribers"` // subscriptions in force (panel only)
}

// Subscription is a period of access of an account.
type Subscription struct {
	ID         int64  `json:"id"`
	UserID     string `json:"userId"`
	Email      string `json:"email"`
	UserName   string `json:"userName"`
	PlanID     *int64 `json:"planId"`
	PlanName   string `json:"planName"`
	PlanCents  int64  `json:"planPriceCents"`
	PlanDays   int64  `json:"planDays"`
	Status     string `json:"status"`
	StartsAt   int64  `json:"startsAt"`
	ExpiresAt  *int64 `json:"expiresAt"` // nil: never
	PriceCents int64  `json:"priceCents"`
	Trial      bool   `json:"trial"`
	Note       string `json:"note"`
	CreatedAt  int64  `json:"createdAt"`
	UpdatedAt  int64  `json:"updatedAt"`
	// Computed: active, scheduled, expired, suspended or cancelled.
	State    string `json:"state"`
	DaysLeft *int64 `json:"daysLeft"`
}

func (a *Subscription) inForce(now int64) bool {
	return a.Status == SubActive && a.StartsAt <= now && (a.ExpiresAt == nil || *a.ExpiresAt > now)
}

func (a *Subscription) compute(now int64) {
	switch {
	case a.Status != SubActive:
		a.State = a.Status
	case a.StartsAt > now:
		a.State = "scheduled"
	case a.ExpiresAt != nil && *a.ExpiresAt <= now:
		a.State = "expired"
	default:
		a.State = "active"
	}
	a.DaysLeft = nil
	if a.ExpiresAt != nil {
		left := max(0, (*a.ExpiresAt-now+dayMs-1)/dayMs)
		a.DaysLeft = &left
	}
}

// Payment is one Pix charge.
type Payment struct {
	ID         int64  `json:"id"`
	UserID     string `json:"userId"`
	Email      string `json:"email,omitempty"`
	UserName   string `json:"userName,omitempty"`
	PlanID     *int64 `json:"planId"`
	PlanName   string `json:"planName"`
	PriceCents int64  `json:"priceCents"`
	Days       int64  `json:"days"`
	Status     string `json:"status"`
	GatewayID  string `json:"gatewayId"`
	PixCode    string `json:"-"`
	Reason     string `json:"reason"`
	CreatedAt  int64  `json:"createdAt"`
	ExpiresAt  *int64 `json:"expiresAt"`
	DecidedAt  *int64 `json:"decidedAt"`
}

// querier is the database handle or a transaction.
type querier interface {
	QueryContext(ctx context.Context, q string, args ...any) (*sql.Rows, error)
	QueryRowContext(ctx context.Context, q string, args ...any) *sql.Row
}

type rowScanner interface{ Scan(...any) error }

func noRows(err error) error {
	if errors.Is(err, sql.ErrNoRows) {
		return ErrNotFound
	}
	return err
}

// Plans ----------------------------------------------------------------------

const planCols = `id, name, description, price_cents, duration_days, active, created_at`

func scanPlan(row rowScanner) (*Plan, error) {
	var p Plan
	if err := row.Scan(&p.ID, &p.Name, &p.Description, &p.PriceCents, &p.DurationDays, &p.Active, &p.CreatedAt); err != nil {
		return nil, noRows(err)
	}
	return &p, nil
}

func getPlan(ctx context.Context, q querier, id int64) (*Plan, error) {
	return scanPlan(q.QueryRowContext(ctx, `SELECT `+planCols+` FROM plans WHERE id = ?`, id))
}

// GetPlan loads a plan.
func (s *Store) GetPlan(ctx context.Context, id int64) (*Plan, error) { return getPlan(ctx, s.ro, id) }

// CheapestPlan is the plan of who did not choose one, and of the free trial.
func (s *Store) CheapestPlan(ctx context.Context) (*Plan, error) { return cheapestPlan(ctx, s.ro) }

func cheapestPlan(ctx context.Context, q querier) (*Plan, error) {
	return scanPlan(q.QueryRowContext(ctx, `SELECT `+planCols+` FROM plans WHERE active = 1 AND price_cents > 0 ORDER BY price_cents, id LIMIT 1`))
}

// ListPlans lists the plans by price; onlyForSale leaves out the inactive and the free ones.
func (s *Store) ListPlans(ctx context.Context, onlyForSale bool) ([]Plan, error) {
	now := nowMs()
	rows, err := s.ro.QueryContext(ctx, `SELECT `+planCols+`,
			(SELECT COUNT(*) FROM subscriptions a WHERE a.plan_id = plans.id AND a.status = 'active' AND a.starts_at <= ?
				AND (a.expires_at IS NULL OR a.expires_at > ?))
		FROM plans WHERE ? = 0 OR (active = 1 AND price_cents > 0) ORDER BY price_cents, id`, now, now, boolInt(onlyForSale))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Plan{}
	for rows.Next() {
		var p Plan
		if err := rows.Scan(&p.ID, &p.Name, &p.Description, &p.PriceCents, &p.DurationDays, &p.Active, &p.CreatedAt, &p.Subscribers); err != nil {
			return nil, err
		}
		out = append(out, p)
	}
	return out, rows.Err()
}

// SavePlan creates (ID 0) or updates a plan.
func (s *Store) SavePlan(ctx context.Context, p *Plan) error {
	if p.ID == 0 {
		p.CreatedAt = nowMs()
		res, err := s.db.ExecContext(ctx, `INSERT INTO plans (name, description, price_cents, duration_days, active, created_at) VALUES (?, ?, ?, ?, ?, ?)`,
			p.Name, p.Description, p.PriceCents, p.DurationDays, boolInt(p.Active), p.CreatedAt)
		if err != nil {
			return err
		}
		p.ID, err = res.LastInsertId()
		return err
	}
	return affected(s.db.ExecContext(ctx, `UPDATE plans SET name = ?, description = ?, price_cents = ?, duration_days = ?, active = ? WHERE id = ?`,
		p.Name, p.Description, p.PriceCents, p.DurationDays, boolInt(p.Active), p.ID))
}

// DeletePlan removes a plan. One with history is only deactivated (true), so
// the old subscriptions and payments still say which plan they were.
func (s *Store) DeletePlan(ctx context.Context, id int64) (deactivated bool, err error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	if err := tx.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM subscriptions WHERE plan_id = ?) OR EXISTS (SELECT 1 FROM payments WHERE plan_id = ?)`, id, id).Scan(&deactivated); err != nil {
		return false, err
	}
	q := `DELETE FROM plans WHERE id = ?`
	if deactivated {
		q = `UPDATE plans SET active = 0 WHERE id = ?`
	}
	if err := affected(tx.ExecContext(ctx, q, id)); err != nil {
		return false, err
	}
	return deactivated, tx.Commit()
}

// Subscriptions --------------------------------------------------------------

const subSelect = `SELECT a.id, a.user_id, u.email, u.name, a.plan_id, COALESCE(p.name, ''), COALESCE(p.price_cents, 0), COALESCE(p.duration_days, 0),
	a.status, a.starts_at, a.expires_at, a.price_cents, a.trial, a.note, a.created_at, a.updated_at
	FROM subscriptions a JOIN users u ON u.id = a.user_id LEFT JOIN plans p ON p.id = a.plan_id `

func scanSubscription(row rowScanner) (*Subscription, error) {
	var a Subscription
	if err := row.Scan(&a.ID, &a.UserID, &a.Email, &a.UserName, &a.PlanID, &a.PlanName, &a.PlanCents, &a.PlanDays,
		&a.Status, &a.StartsAt, &a.ExpiresAt, &a.PriceCents, &a.Trial, &a.Note, &a.CreatedAt, &a.UpdatedAt); err != nil {
		return nil, noRows(err)
	}
	a.compute(nowMs())
	return &a, nil
}

// ListSubscriptions lists the subscriptions, newest first ("" = of everyone).
func (s *Store) ListSubscriptions(ctx context.Context, userID string) ([]Subscription, error) {
	return listSubscriptions(ctx, s.ro, userID)
}

func listSubscriptions(ctx context.Context, q querier, userID string) ([]Subscription, error) {
	where, args := "", []any{}
	if userID != "" {
		where, args = `WHERE a.user_id = ? `, []any{userID}
	}
	rows, err := q.QueryContext(ctx, subSelect+where+`ORDER BY a.created_at DESC, a.id DESC`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Subscription{}
	for rows.Next() {
		a, err := scanSubscription(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *a)
	}
	return out, rows.Err()
}

// GetSubscription loads a subscription.
func (s *Store) GetSubscription(ctx context.Context, id int64) (*Subscription, error) {
	return scanSubscription(s.ro.QueryRowContext(ctx, subSelect+`WHERE a.id = ?`, id))
}

// CurrentSubscription is the one that gives access now (the last to expire)
// or, without any, the most recent one. inForce tells which case it is; nil
// when the account never had one.
func (s *Store) CurrentSubscription(ctx context.Context, userID string) (sub *Subscription, inForce bool, err error) {
	return currentSubscription(ctx, s.ro, userID, nowMs())
}

func currentSubscription(ctx context.Context, q querier, userID string, now int64) (*Subscription, bool, error) {
	list, err := listSubscriptions(ctx, q, userID)
	if err != nil || len(list) == 0 {
		return nil, false, err
	}
	var best *Subscription
	for i := range list {
		a := &list[i]
		if !a.inForce(now) {
			continue
		}
		if best == nil || a.ExpiresAt == nil || (best.ExpiresAt != nil && *a.ExpiresAt > *best.ExpiresAt) {
			best = a
			if a.ExpiresAt == nil {
				break
			}
		}
	}
	if best != nil {
		return best, true, nil
	}
	return &list[0], false, nil
}

type execer interface {
	ExecContext(ctx context.Context, q string, args ...any) (sql.Result, error)
}

func insertSubscription(ctx context.Context, x execer, a *Subscription) error {
	now := nowMs()
	res, err := x.ExecContext(ctx, `INSERT INTO subscriptions (user_id, plan_id, status, starts_at, expires_at, price_cents, trial, note, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, a.UserID, a.PlanID, a.Status, a.StartsAt, a.ExpiresAt, a.PriceCents, boolInt(a.Trial), a.Note, now, now)
	if err != nil {
		return err
	}
	a.ID, err = res.LastInsertId()
	return err
}

// CreateSubscription adds a subscription (made by the super admin).
func (s *Store) CreateSubscription(ctx context.Context, a *Subscription) error {
	return insertSubscription(ctx, s.db, a)
}

// UpdateSubscription changes one subscription in a transaction, so a payment
// approved at the same time is never overwritten by an older copy.
func (s *Store) UpdateSubscription(ctx context.Context, id int64, change func(a *Subscription) error) (*Subscription, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback()
	a, err := scanSubscription(tx.QueryRowContext(ctx, subSelect+`WHERE a.id = ?`, id))
	if err != nil {
		return nil, err
	}
	if err := change(a); err != nil {
		return nil, err
	}
	if err := saveSubscription(ctx, tx, a); err != nil {
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return s.GetSubscription(ctx, id)
}

func saveSubscription(ctx context.Context, x execer, a *Subscription) error {
	return affected(x.ExecContext(ctx, `UPDATE subscriptions SET plan_id = ?, status = ?, starts_at = ?, expires_at = ?, price_cents = ?, note = ?, updated_at = ? WHERE id = ?`,
		a.PlanID, a.Status, a.StartsAt, a.ExpiresAt, a.PriceCents, a.Note, nowMs(), a.ID))
}

// Extend adds days counting from the end of the subscription, or from now when it is over.
func (a *Subscription) Extend(days int64) {
	if a.ExpiresAt != nil {
		end := max(*a.ExpiresAt, nowMs()) + days*dayMs
		a.ExpiresAt = &end
	}
}

// DeleteSubscription removes a subscription and says whose it was.
func (s *Store) DeleteSubscription(ctx context.Context, id int64) (userID string, err error) {
	err = s.db.QueryRowContext(ctx, `DELETE FROM subscriptions WHERE id = ? RETURNING user_id`, id).Scan(&userID)
	return userID, noRows(err)
}

// GiveTrial gives the free days to a client that never had a subscription.
// One trial per account: false when it already had it (or a subscription).
func (s *Store) GiveTrial(ctx context.Context, userID string, days int64) (bool, error) {
	if days <= 0 {
		return false, nil
	}
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	now := nowMs()
	res, err := tx.ExecContext(ctx, `UPDATE users SET trial_at = ? WHERE id = ? AND trial_at IS NULL AND role <> 'admin' AND super_admin = 0 AND disabled = 0
		AND NOT EXISTS (SELECT 1 FROM subscriptions a WHERE a.user_id = users.id)`, now, userID)
	if err != nil {
		return false, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return false, nil
	}
	end := now + days*dayMs
	a := &Subscription{UserID: userID, Status: SubActive, StartsAt: now, ExpiresAt: &end, Trial: true, Note: fmt.Sprintf("Teste grátis de %d dias", days)}
	if days == 1 {
		a.Note = "Teste grátis de 1 dia"
	}
	// The trial follows the cheapest plan, without charging.
	plan, err := cheapestPlan(ctx, tx)
	if err == nil {
		a.PlanID = &plan.ID
	} else if !errors.Is(err, ErrNotFound) {
		return false, err
	}
	if err := insertSubscription(ctx, tx, a); err != nil {
		return false, err
	}
	return true, tx.Commit()
}

// CanGetTrial tells whether GiveTrial would give the free days.
func (s *Store) CanGetTrial(ctx context.Context, userID string) (bool, error) {
	var can bool
	err := s.ro.QueryRowContext(ctx, `SELECT trial_at IS NULL AND NOT EXISTS (SELECT 1 FROM subscriptions a WHERE a.user_id = users.id)
		FROM users WHERE id = ?`, userID).Scan(&can)
	return can, noRows(err)
}

// SessionByAdmin tells whether the session is the super admin inside the client's account.
func (s *Store) SessionByAdmin(ctx context.Context, family string) (bool, error) {
	var by bool
	err := s.ro.QueryRowContext(ctx, `SELECT EXISTS (SELECT 1 FROM refresh_tokens WHERE family = ? AND by_admin <> '')`, family).Scan(&by)
	return by, err
}

// Payments -------------------------------------------------------------------

const paySelect = `SELECT g.id, g.user_id, u.email, u.name, g.plan_id, COALESCE(p.name, ''), g.price_cents, g.days, g.status, COALESCE(g.gateway_id, ''),
	g.pix_code, g.reason, g.created_at, g.expires_at, g.decided_at
	FROM payments g JOIN users u ON u.id = g.user_id LEFT JOIN plans p ON p.id = g.plan_id `

func scanPayment(row rowScanner) (*Payment, error) {
	var g Payment
	if err := row.Scan(&g.ID, &g.UserID, &g.Email, &g.UserName, &g.PlanID, &g.PlanName, &g.PriceCents, &g.Days, &g.Status, &g.GatewayID,
		&g.PixCode, &g.Reason, &g.CreatedAt, &g.ExpiresAt, &g.DecidedAt); err != nil {
		return nil, noRows(err)
	}
	return &g, nil
}

// GetPayment loads a payment.
func (s *Store) GetPayment(ctx context.Context, id int64) (*Payment, error) {
	return scanPayment(s.ro.QueryRowContext(ctx, paySelect+`WHERE g.id = ?`, id))
}

// GetPaymentByGateway loads a payment by its id at Mercado Pago.
func (s *Store) GetPaymentByGateway(ctx context.Context, gatewayID string) (*Payment, error) {
	return scanPayment(s.ro.QueryRowContext(ctx, paySelect+`WHERE g.gateway_id = ?`, gatewayID))
}

// OpenPayment is the unpaid Pix of the same plan and price that still has time to be paid.
func (s *Store) OpenPayment(ctx context.Context, userID string, plan *Plan) (*Payment, error) {
	return scanPayment(s.ro.QueryRowContext(ctx, paySelect+`WHERE g.user_id = ? AND g.plan_id = ? AND g.price_cents = ? AND g.days = ? AND g.status = 'pending'
		AND g.pix_code <> '' AND g.expires_at > ? ORDER BY g.id DESC LIMIT 1`, userID, plan.ID, plan.PriceCents, plan.DurationDays, nowMs()+5*60_000))
}

// CountPayments counts the Pix charges a user made since a moment.
func (s *Store) CountPayments(ctx context.Context, userID string, since time.Time) (int, error) {
	var n int
	err := s.ro.QueryRowContext(ctx, `SELECT COUNT(*) FROM payments WHERE user_id = ? AND created_at > ?`, userID, since.UnixMilli()).Scan(&n)
	return n, err
}

// CreatePayment opens a charge, still without the Pix code.
func (s *Store) CreatePayment(ctx context.Context, userID string, plan *Plan) (int64, error) {
	res, err := s.db.ExecContext(ctx, `INSERT INTO payments (user_id, plan_id, price_cents, days, created_at) VALUES (?, ?, ?, ?, ?)`,
		userID, plan.ID, plan.PriceCents, plan.DurationDays, nowMs())
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// SetPaymentPix saves what Mercado Pago answered for the charge.
func (s *Store) SetPaymentPix(ctx context.Context, id int64, gatewayID, code string, expiresAt int64) error {
	return affected(s.db.ExecContext(ctx, `UPDATE payments SET gateway_id = ?, pix_code = ?, expires_at = ? WHERE id = ?`, gatewayID, code, expiresAt, id))
}

// DropPayment forgets a charge that Mercado Pago did not create.
func (s *Store) DropPayment(ctx context.Context, id int64) error {
	_, err := s.db.ExecContext(ctx, `DELETE FROM payments WHERE id = ? AND status = 'pending' AND gateway_id IS NULL`, id)
	return err
}

// ClosePayment ends an unpaid charge (refused or expired).
func (s *Store) ClosePayment(ctx context.Context, id int64, status, reason string) error {
	_, err := s.db.ExecContext(ctx, `UPDATE payments SET status = ?, reason = ?, decided_at = ? WHERE id = ? AND status = 'pending'`, status, reason, nowMs(), id)
	return err
}

// ApprovePayment gives the days of a paid Pix: they are added to the paid
// subscription in force, or a new one starts (the free days left over do not
// count). The notice of Mercado Pago and the app ask at the same time: only
// the first gives the days, the other gets false.
func (s *Store) ApprovePayment(ctx context.Context, id int64) (bool, error) {
	tx, err := s.db.BeginTx(ctx, nil)
	if err != nil {
		return false, err
	}
	defer tx.Rollback()
	now := nowMs()
	res, err := tx.ExecContext(ctx, `UPDATE payments SET status = 'approved', reason = '', decided_at = ? WHERE id = ? AND status = 'pending'`, now, id)
	if err != nil {
		return false, err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return false, nil
	}
	pay, err := scanPayment(tx.QueryRowContext(ctx, paySelect+`WHERE g.id = ?`, id))
	if err != nil {
		return false, err
	}
	cur, inForce, err := currentSubscription(ctx, tx, pay.UserID, now)
	if err != nil {
		return false, err
	}
	var subID int64
	if inForce && !cur.Trial {
		cur.Extend(pay.Days)
		// Paid another plan (was on Mensal and paid Anual): the subscription becomes that plan.
		if pay.PlanID != nil && (cur.PlanID == nil || *cur.PlanID != *pay.PlanID) {
			cur.PlanID, cur.PriceCents = pay.PlanID, pay.PriceCents
		}
		if err := saveSubscription(ctx, tx, cur); err != nil {
			return false, err
		}
		subID = cur.ID
	} else {
		start := min(now, pay.CreatedAt)
		end := start + pay.Days*dayMs
		a := &Subscription{UserID: pay.UserID, PlanID: pay.PlanID, Status: SubActive, StartsAt: start, ExpiresAt: &end, PriceCents: pay.PriceCents, Note: "Pago por Pix"}
		if err := insertSubscription(ctx, tx, a); err != nil {
			return false, err
		}
		subID = a.ID
		if inForce { // the trial ends here: the paid one takes over
			cur.ExpiresAt = &now
			if err := saveSubscription(ctx, tx, cur); err != nil {
				return false, err
			}
		}
	}
	if _, err := tx.ExecContext(ctx, `UPDATE payments SET subscription_id = ? WHERE id = ?`, subID, id); err != nil {
		return false, err
	}
	return true, tx.Commit()
}

// ListPayments lists the payments, newest first. Without a status, the Pix
// not paid (yet, or never) are left out.
func (s *Store) ListPayments(ctx context.Context, userID, status string, limit int) ([]Payment, error) {
	where, args := []string{}, []any{}
	if userID != "" {
		where, args = append(where, `g.user_id = ?`), append(args, userID)
	}
	if status != "" {
		where, args = append(where, `g.status = ?`), append(args, status)
	} else {
		where = append(where, `g.status IN ('approved', 'refused')`)
	}
	rows, err := s.ro.QueryContext(ctx, paySelect+`WHERE `+strings.Join(where, ` AND `)+` ORDER BY g.created_at DESC, g.id DESC LIMIT ?`, append(args, limit)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []Payment{}
	for rows.Next() {
		g, err := scanPayment(rows)
		if err != nil {
			return nil, err
		}
		out = append(out, *g)
	}
	return out, rows.Err()
}
