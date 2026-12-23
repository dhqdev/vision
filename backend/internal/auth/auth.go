// Package auth implements password hashing, JWT access tokens and rotating
// refresh tokens.
package auth

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/golang-jwt/jwt/v5"
	"golang.org/x/crypto/bcrypt"

	"github.com/dhqdev/vision/backend/internal/store"
)

// Errors.
var (
	ErrInvalidCredentials = errors.New("invalid email or password")
	ErrInvalidToken       = errors.New("invalid or expired token")
	ErrAccountDisabled    = errors.New("account disabled")
	ErrWeakPassword       = errors.New("password must have at least 8 characters")
)

// Claims are carried by access tokens.
type Claims struct {
	Role       string `json:"role"`
	Email      string `json:"email"`
	SuperAdmin bool   `json:"sa,omitempty"`
	// Session is the family of the refresh token issued with it, so ending the
	// session (or the account) also ends the access token already handed out.
	Session string `json:"sid,omitempty"`
	jwt.RegisteredClaims
}

// Service issues and validates credentials.
type Service struct {
	store      *store.Store
	secret     []byte
	accessTTL  time.Duration
	refreshTTL time.Duration
	issuer     string
}

// NewService creates the auth service.
func NewService(s *store.Store, secret []byte, accessTTL, refreshTTL time.Duration) *Service {
	return &Service{store: s, secret: secret, accessTTL: accessTTL, refreshTTL: refreshTTL, issuer: "vision"}
}

// TokenPair is returned on login, register and refresh.
type TokenPair struct {
	AccessToken      string      `json:"accessToken"`
	TokenType        string      `json:"tokenType"`
	ExpiresIn        int64       `json:"expiresIn"`
	RefreshToken     string      `json:"refreshToken"`
	RefreshExpiresIn int64       `json:"refreshExpiresIn"`
	User             *store.User `json:"user"`
}

// HashPassword hashes a password with bcrypt.
func HashPassword(pw string) (string, error) {
	if utf8.RuneCountInString(pw) < 8 {
		return "", ErrWeakPassword
	}
	if len(pw) > 72 {
		return "", errors.New("password must have at most 72 bytes")
	}
	h, err := bcrypt.GenerateFromPassword([]byte(pw), bcrypt.DefaultCost)
	return string(h), err
}

// CheckPassword compares a password with its hash in constant time.
func CheckPassword(hash, pw string) bool {
	return bcrypt.CompareHashAndPassword([]byte(hash), []byte(pw)) == nil
}

// NewID returns a random 128-bit identifier (UUIDv4 format).
func NewID() string {
	b := make([]byte, 16)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	b[6] = (b[6] & 0x0f) | 0x40
	b[8] = (b[8] & 0x3f) | 0x80
	h := hex.EncodeToString(b)
	return h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:32]
}

// NormalizeEmail trims and lowercases an email and performs a light validation.
func NormalizeEmail(email string) (string, error) {
	e := strings.ToLower(strings.TrimSpace(email))
	at := strings.LastIndex(e, "@")
	if at < 1 || at == len(e)-1 || !strings.Contains(e[at:], ".") || len(e) > 254 || strings.ContainsAny(e, " \t\r\n") {
		return "", errors.New("invalid email address")
	}
	return e, nil
}

// Login validates credentials and issues tokens. Every attempt is recorded
// (with the caller's IP from WithClient) for the panel's access log.
func (s *Service) Login(ctx context.Context, email, password, userAgent string) (*TokenPair, error) {
	ip := clientFrom(ctx).IP
	record := func(userID, mail, reason string, ok bool) {
		_ = s.store.RecordLogin(context.WithoutCancel(ctx), &store.LoginEvent{
			UserID: userID, Email: mail, OK: ok, Reason: reason, IP: ip, UserAgent: userAgent,
		})
	}
	email, err := NormalizeEmail(email)
	if err != nil {
		CheckPassword(dummyHash(), password)
		record("", truncate(strings.TrimSpace(email), 254), "email_invalido", false)
		return nil, ErrInvalidCredentials
	}
	u, err := s.store.GetUserByEmail(ctx, email)
	if errors.Is(err, store.ErrNotFound) {
		// Spend the same time as a real check to avoid user enumeration by timing.
		CheckPassword(dummyHash(), password)
		record("", email, "conta_inexistente", false)
		return nil, ErrInvalidCredentials
	}
	if err != nil {
		return nil, err
	}
	if !CheckPassword(u.PasswordHash, password) {
		record(u.ID, email, "senha_errada", false)
		return nil, ErrInvalidCredentials
	}
	if u.Disabled {
		record(u.ID, email, "conta_bloqueada", false)
		return nil, ErrAccountDisabled
	}
	record(u.ID, email, "", true)
	return s.Issue(ctx, u, userAgent)
}

func truncate(s string, n int) string {
	if len(s) > n {
		return s[:n]
	}
	return s
}

// Issue creates a new access + refresh token pair for u. It also marks the
// account's last access (login, sign-up and every token refresh, so someone
// who stays signed in still counts as active), except when the super admin
// opens a session as the user.
func (s *Service) Issue(ctx context.Context, u *store.User, userAgent string) (*TokenPair, error) {
	ci := clientFrom(ctx)
	id := NewID()
	if ci.Family == "" {
		ci.Family = id
	}
	access, err := s.signAccess(u, ci.Family)
	if err != nil {
		return nil, err
	}
	raw := make([]byte, 32)
	if _, err := rand.Read(raw); err != nil {
		return nil, err
	}
	refresh := base64.RawURLEncoding.EncodeToString(raw)
	now := time.Now()
	if len(userAgent) > 255 {
		userAgent = userAgent[:255]
	}
	if err := s.store.CreateRefreshToken(ctx, &store.RefreshToken{
		ID: id, UserID: u.ID, TokenHash: hashToken(refresh), UserAgent: userAgent,
		CreatedAt: now, ExpiresAt: now.Add(s.refreshTTL), IP: ci.IP, Family: ci.Family, ByAdmin: ci.ByAdmin,
	}); err != nil {
		return nil, err
	}
	if ci.ByAdmin == "" {
		_ = s.store.TouchLogin(ctx, u.ID)
	}
	return &TokenPair{
		AccessToken: access, TokenType: "Bearer", ExpiresIn: int64(s.accessTTL.Seconds()),
		RefreshToken: refresh, RefreshExpiresIn: int64(s.refreshTTL.Seconds()), User: u,
	}, nil
}

// Refresh rotates a refresh token: the old one is revoked and a new pair issued.
// Reusing a revoked token revokes every session of the user (theft detection).
func (s *Service) Refresh(ctx context.Context, refreshToken, userAgent string) (*TokenPair, error) {
	t, err := s.store.GetRefreshTokenByHash(ctx, hashToken(refreshToken))
	if errors.Is(err, store.ErrNotFound) {
		return nil, ErrInvalidToken
	}
	if err != nil {
		return nil, err
	}
	if t.RevokedAt != nil {
		_ = s.store.RevokeUserTokens(ctx, t.UserID)
		return nil, ErrInvalidToken
	}
	if time.Now().After(t.ExpiresAt) {
		return nil, ErrInvalidToken
	}
	u, err := s.store.GetUserByID(ctx, t.UserID)
	if err != nil {
		return nil, ErrInvalidToken
	}
	if u.Disabled {
		return nil, ErrAccountDisabled
	}
	ci := clientFrom(ctx)
	ci.Family, ci.ByAdmin = t.Family, t.ByAdmin
	// The new pair first: with the old one revoked before, the session would look
	// ended for an instant to whatever else the device is asking for.
	pair, err := s.Issue(WithClient(ctx, ci), u, userAgent)
	if err != nil {
		return nil, err
	}
	if err := s.store.RevokeRefreshToken(ctx, t.ID); err != nil {
		return nil, err
	}
	return pair, nil
}

// Logout revokes a refresh token (unknown tokens are ignored).
func (s *Service) Logout(ctx context.Context, refreshToken string) error {
	t, err := s.store.GetRefreshTokenByHash(ctx, hashToken(refreshToken))
	if err != nil {
		return nil
	}
	return s.store.RevokeRefreshToken(ctx, t.ID)
}

func (s *Service) signAccess(u *store.User, session string) (string, error) {
	now := time.Now()
	claims := Claims{
		Role:       u.Role,
		Email:      u.Email,
		SuperAdmin: u.SuperAdmin,
		Session:    session,
		RegisteredClaims: jwt.RegisteredClaims{
			Subject:   u.ID,
			Issuer:    s.issuer,
			IssuedAt:  jwt.NewNumericDate(now),
			NotBefore: jwt.NewNumericDate(now.Add(-30 * time.Second)),
			ExpiresAt: jwt.NewNumericDate(now.Add(s.accessTTL)),
			ID:        NewID(),
		},
	}
	return jwt.NewWithClaims(jwt.SigningMethodHS256, claims).SignedString(s.secret)
}

// ParseAccess validates an access token and returns its claims.
func (s *Service) ParseAccess(token string) (*Claims, error) {
	claims := &Claims{}
	t, err := jwt.ParseWithClaims(token, claims, func(t *jwt.Token) (any, error) {
		if t.Method != jwt.SigningMethodHS256 {
			return nil, fmt.Errorf("unexpected signing method %v", t.Header["alg"])
		}
		return s.secret, nil
	}, jwt.WithIssuer(s.issuer), jwt.WithLeeway(30*time.Second))
	if err != nil || !t.Valid || claims.Subject == "" {
		return nil, ErrInvalidToken
	}
	return claims, nil
}

var (
	dummyOnce sync.Once
	dummy     string
)

// dummyHash is compared against when the user does not exist, so that response
// time does not reveal whether an email is registered.
func dummyHash() string {
	dummyOnce.Do(func() {
		h, _ := bcrypt.GenerateFromPassword([]byte("vision-timing-equalizer"), bcrypt.DefaultCost)
		dummy = string(h)
	})
	return dummy
}

func hashToken(t string) string {
	sum := sha256.Sum256([]byte(t))
	return hex.EncodeToString(sum[:])
}

// Context helpers ------------------------------------------------------------

// Client describes who is asking for a session (recorded with it).
type Client struct {
	IP string
	// Family continues an existing session (refresh); empty starts a new one.
	Family string
	// ByAdmin: the super admin opening a session as the user.
	ByAdmin string
}

type clientKey struct{}

// WithClient attaches the caller's details to ctx for Issue.
func WithClient(ctx context.Context, c Client) context.Context {
	return context.WithValue(ctx, clientKey{}, c)
}

func clientFrom(ctx context.Context) Client {
	c, _ := ctx.Value(clientKey{}).(Client)
	return c
}

type ctxKey struct{}

// Principal is the authenticated user attached to a request context.
type Principal struct {
	UserID     string
	Role       string
	Email      string
	SuperAdmin bool
	// Profile chosen on this device (X-Vision-Profile); empty is the main one.
	ProfileID string
	// Kids profile: only what suits up to MaxAge is shown.
	Kids   bool
	MaxAge int
}

// Owner is the id the library, progress, settings and searches belong to:
// the chosen profile, or the main profile (whose id is the user's).
func (p *Principal) Owner() string {
	if p == nil {
		return ""
	}
	if p.ProfileID != "" {
		return p.ProfileID
	}
	return p.UserID
}

// IsAdmin reports whether the principal is an administrator.
func (p *Principal) IsAdmin() bool { return p != nil && p.Role == store.RoleAdmin }

// IsSuperAdmin reports whether the principal is the super admin defined in the stack.
func (p *Principal) IsSuperAdmin() bool { return p != nil && p.SuperAdmin && p.Role == store.RoleAdmin }

// WithPrincipal stores the principal in ctx.
func WithPrincipal(ctx context.Context, p *Principal) context.Context {
	return context.WithValue(ctx, ctxKey{}, p)
}

// FromContext returns the principal (nil when anonymous).
func FromContext(ctx context.Context) *Principal {
	p, _ := ctx.Value(ctxKey{}).(*Principal)
	return p
}

// SuperAdminResult tells what EnsureSuperAdmin did.
type SuperAdminResult struct {
	Created         bool
	PasswordUpdated bool
}

// EnsureSuperAdmin makes the account defined in the stack
// (VISION_SUPERADMIN_EMAIL / VISION_SUPERADMIN_PASSWORD) the super admin: it is
// created if missing, kept enabled with the admin role, and its password follows
// the stack (changing the variable and restarting resets it; every session of
// the account is then revoked). Any other account loses the super admin flag.
func (s *Service) EnsureSuperAdmin(ctx context.Context, email, password string) (*store.User, SuperAdminResult, error) {
	var res SuperAdminResult
	email, err := NormalizeEmail(email)
	if err != nil {
		return nil, res, fmt.Errorf("VISION_SUPERADMIN_EMAIL: %w", err)
	}
	u, err := s.store.GetUserByEmail(ctx, email)
	switch {
	case errors.Is(err, store.ErrNotFound):
		hash, herr := HashPassword(password)
		if herr != nil {
			return nil, res, fmt.Errorf("VISION_SUPERADMIN_PASSWORD: %w", herr)
		}
		name, _, _ := strings.Cut(email, "@")
		u = &store.User{ID: NewID(), Email: email, Name: name, PasswordHash: hash, Role: store.RoleAdmin, SuperAdmin: true}
		if err := s.store.CreateUser(ctx, u); err != nil {
			return nil, res, err
		}
		res.Created = true
	case err != nil:
		return nil, res, err
	default:
		if !CheckPassword(u.PasswordHash, password) {
			hash, herr := HashPassword(password)
			if herr != nil {
				return nil, res, fmt.Errorf("VISION_SUPERADMIN_PASSWORD: %w", herr)
			}
			if err := s.store.UpdatePassword(ctx, u.ID, hash); err != nil {
				return nil, res, err
			}
			if err := s.store.RevokeUserTokens(ctx, u.ID); err != nil {
				return nil, res, err
			}
			res.PasswordUpdated = true
		}
	}
	if err := s.store.SetSuperAdmin(ctx, u.ID); err != nil {
		return nil, res, err
	}
	u, err = s.store.GetUserByID(ctx, u.ID)
	return u, res, err
}
