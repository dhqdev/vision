package httpapi

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/dhqdev/vision/backend/internal/addons"
	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/store"
)

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
	Name     string `json:"name"`
}

func (s *Server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var in credentials
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	count, err := s.Store.CountUsers(ctx)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if !s.Config.AllowRegistration && count > 0 {
		writeError(w, r, http.StatusForbidden, "registration_closed", "registration is disabled on this server")
		return
	}
	email, err := auth.NormalizeEmail(in.Email)
	if err != nil {
		badRequest(w, r, err.Error())
		return
	}
	hash, err := auth.HashPassword(in.Password)
	if err != nil {
		badRequest(w, r, err.Error())
		return
	}
	name := strings.TrimSpace(in.Name)
	if name == "" {
		name, _, _ = strings.Cut(email, "@")
	}
	if len([]rune(name)) > 80 {
		badRequest(w, r, "name is too long")
		return
	}
	role := store.RoleUser
	if count == 0 {
		role = store.RoleAdmin // the first account administers the server
	}
	u := &store.User{ID: auth.NewID(), Email: email, Name: name, PasswordHash: hash, Role: role}
	if err := s.Store.CreateUser(ctx, u); err != nil {
		if errors.Is(err, store.ErrConflict) {
			writeError(w, r, http.StatusConflict, "email_taken", "an account with this e-mail already exists")
			return
		}
		s.fail(w, r, err)
		return
	}
	s.Log.Info("user registered", "user", u.ID, "role", role)

	dctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), s.Config.AddonTimeout+5*time.Second)
	defaults := s.Addons.InstallDefaults(dctx, u.ID)
	cancel()

	_ = s.Store.RecordLogin(ctx, &store.LoginEvent{UserID: u.ID, Email: u.Email, OK: true, Reason: "cadastro", IP: s.clientIP(r), UserAgent: r.UserAgent()})
	pair, err := s.Auth.Issue(s.clientCtx(r), u, r.UserAgent())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, struct {
		*auth.TokenPair
		DefaultAddons addons.DefaultsResult `json:"defaultAddons"`
	}{pair, defaults})
}

func (s *Server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var in credentials
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	pair, err := s.Auth.Login(s.clientCtx(r), in.Email, in.Password, r.UserAgent())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, pair)
}

type refreshInput struct {
	RefreshToken string `json:"refreshToken"`
}

func (s *Server) handleRefresh(w http.ResponseWriter, r *http.Request) {
	var in refreshInput
	if err := readJSON(r, &in); err != nil || in.RefreshToken == "" {
		badRequest(w, r, "refreshToken is required")
		return
	}
	pair, err := s.Auth.Refresh(s.clientCtx(r), in.RefreshToken, r.UserAgent())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, pair)
}

func (s *Server) handleLogout(w http.ResponseWriter, r *http.Request) {
	var in refreshInput
	if err := readJSON(r, &in); err != nil || in.RefreshToken == "" {
		badRequest(w, r, "refreshToken is required")
		return
	}
	_ = s.Auth.Logout(r.Context(), in.RefreshToken)
	w.WriteHeader(http.StatusNoContent)
}

func (s *Server) handleMe(w http.ResponseWriter, r *http.Request) {
	u, err := s.Store.GetUserByID(r.Context(), principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, u)
}

func (s *Server) handleUpdateMe(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Name  *string `json:"name"`
		Email *string `json:"email"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	u, err := s.Store.GetUserByID(ctx, principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if u.SuperAdmin && in.Email != nil && !strings.EqualFold(strings.TrimSpace(*in.Email), u.Email) {
		writeError(w, r, http.StatusConflict, "managed_by_stack", "o e-mail do super admin é definido na stack (VISION_SUPERADMIN_EMAIL)")
		return
	}
	name, email := u.Name, u.Email
	if in.Name != nil {
		name = strings.TrimSpace(*in.Name)
		if name == "" || len([]rune(name)) > 80 {
			badRequest(w, r, "name must have between 1 and 80 characters")
			return
		}
	}
	if in.Email != nil {
		if email, err = auth.NormalizeEmail(*in.Email); err != nil {
			badRequest(w, r, err.Error())
			return
		}
	}
	if err := s.Store.UpdateUserProfile(ctx, u.ID, name, email); err != nil {
		if errors.Is(err, store.ErrConflict) {
			writeError(w, r, http.StatusConflict, "email_taken", "an account with this e-mail already exists")
			return
		}
		s.fail(w, r, err)
		return
	}
	s.handleMe(w, r)
}

func (s *Server) handleChangePassword(w http.ResponseWriter, r *http.Request) {
	var in struct {
		CurrentPassword string `json:"currentPassword"`
		NewPassword     string `json:"newPassword"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	u, err := s.Store.GetUserByID(ctx, principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if u.SuperAdmin {
		writeError(w, r, http.StatusConflict, "managed_by_stack", "a senha do super admin é definida na stack (VISION_SUPERADMIN_PASSWORD)")
		return
	}
	if !auth.CheckPassword(u.PasswordHash, in.CurrentPassword) {
		writeError(w, r, http.StatusUnauthorized, "invalid_password", "current password is wrong")
		return
	}
	hash, err := auth.HashPassword(in.NewPassword)
	if err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if err := s.Store.UpdatePassword(ctx, u.ID, hash); err != nil {
		s.fail(w, r, err)
		return
	}
	// Sign out every other session and hand out a fresh pair.
	_ = s.Store.RevokeUserTokens(ctx, u.ID)
	pair, err := s.Auth.Issue(s.clientCtx(r), u, r.UserAgent())
	if err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, pair)
}

func (s *Server) handleDeleteMe(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Password string `json:"password"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, "password confirmation is required")
		return
	}
	ctx := r.Context()
	u, err := s.Store.GetUserByID(ctx, principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if u.SuperAdmin {
		writeError(w, r, http.StatusConflict, "managed_by_stack", "o super admin é definido na stack e não pode ser apagado")
		return
	}
	if !auth.CheckPassword(u.PasswordHash, in.Password) {
		writeError(w, r, http.StatusUnauthorized, "invalid_password", "password is wrong")
		return
	}
	if u.Role == store.RoleAdmin {
		if n, err := s.Store.CountAdmins(ctx); err == nil && n <= 1 {
			writeError(w, r, http.StatusConflict, "last_admin", "promote another administrator before deleting this account")
			return
		}
	}
	if err := s.Store.DeleteUser(ctx, u.ID); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// clientCtx carries the caller's IP to the sessions the auth service creates.
func (s *Server) clientCtx(r *http.Request) context.Context {
	return auth.WithClient(r.Context(), auth.Client{IP: s.clientIP(r)})
}
