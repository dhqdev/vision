package httpapi

import (
	"errors"
	"net/http"
	"regexp"
	"strings"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"

	"github.com/dhqdev/vision/backend/internal/auth"
	"github.com/dhqdev/vision/backend/internal/store"
)

// MaxProfiles is how many profiles one account can have.
const MaxProfiles = 10

// ProfileHeader carries the profile chosen on the device.
const ProfileHeader = "X-Vision-Profile"

// Age bands of a kids profile (0 = Livre).
var kidsAges = map[int]bool{0: true, 10: true, 12: true, 14: true, 16: true}

var (
	pinRe    = regexp.MustCompile(`^[0-9]{4}$`)
	avatarRe = regexp.MustCompile(`^[A-Za-z0-9._/-]{0,120}$`)
)

type profileView struct {
	*store.Profile
	Main   bool `json:"main"`
	HasPin bool `json:"hasPin"`
}

func viewProfile(p *store.Profile) profileView {
	return profileView{Profile: p, Main: p.Main(), HasPin: p.PinHash != ""}
}

func pinHash(id, pin string) (string, error) {
	h, err := bcrypt.GenerateFromPassword([]byte("vision-pin:"+id+":"+pin), bcrypt.DefaultCost)
	return string(h), err
}

func pinOK(p *store.Profile, pin string) bool {
	return p.PinHash != "" && bcrypt.CompareHashAndPassword([]byte(p.PinHash), []byte("vision-pin:"+p.ID+":"+pin)) == nil
}

// withProfile resolves the profile chosen on the device (header) for an
// authenticated request. An unknown or foreign profile falls back to the main
// one, so a profile deleted on another device never breaks the app.
func (s *Server) withProfile(r *http.Request, p *auth.Principal) {
	id := strings.TrimSpace(r.Header.Get(ProfileHeader))
	if id == "" || id == p.UserID || len(id) > 64 {
		return
	}
	prof, err := s.Store.GetProfile(r.Context(), p.UserID, id)
	if err != nil {
		return
	}
	p.ProfileID, p.Kids, p.MaxAge = prof.ID, prof.Kids, prof.MaxAge
}

// owner is who the library, progress, settings and searches of the request belong to.
func owner(r *http.Request) string { return principal(r).Owner() }

type profileInput struct {
	Name   *string `json:"name"`
	Avatar *string `json:"avatar"`
	Kids   *bool   `json:"kids"`
	MaxAge *int    `json:"maxAge"`
	// Pin: 4 digits; "" removes it.
	Pin *string `json:"pin"`
}

// apply validates the input and writes it into p.
func (in profileInput) apply(p *store.Profile) error {
	if in.Name != nil {
		name := strings.Join(strings.Fields(*in.Name), " ")
		if name == "" || utf8.RuneCountInString(name) > 20 {
			return errors.New("o nome do perfil precisa ter de 1 a 20 caracteres")
		}
		p.Name = name
	}
	if in.Avatar != nil {
		a := strings.TrimSpace(*in.Avatar)
		if !avatarRe.MatchString(a) || strings.Contains(a, "..") {
			return errors.New("avatar inválido")
		}
		p.Avatar = a
	}
	if in.Kids != nil {
		if *in.Kids && p.Main() {
			return errors.New("o perfil principal não pode ser Kids")
		}
		p.Kids = *in.Kids
	}
	if in.MaxAge != nil {
		if !kidsAges[*in.MaxAge] {
			return errors.New("faixa etária inválida (use 0, 10, 12, 14 ou 16)")
		}
		p.MaxAge = *in.MaxAge
	}
	if in.Pin != nil {
		switch pin := strings.TrimSpace(*in.Pin); {
		case pin == "":
			p.PinHash = ""
		case pinRe.MatchString(pin):
			h, err := pinHash(p.ID, pin)
			if err != nil {
				return err
			}
			p.PinHash = h
		default:
			return errors.New("o PIN precisa ter 4 números")
		}
	}
	// Sair do Kids pede o PIN dele: sem PIN, a criança sairia sozinha.
	if p.Kids && p.PinHash == "" {
		return errors.New("o perfil Kids precisa de um PIN de 4 números")
	}
	return nil
}

func (s *Server) handleListProfiles(w http.ResponseWriter, r *http.Request) {
	ctx := r.Context()
	u, err := s.Store.GetUserByID(ctx, principal(r).UserID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if _, err := s.Store.EnsureMainProfile(ctx, u); err != nil {
		s.fail(w, r, err)
		return
	}
	list, err := s.Store.ListProfiles(ctx, u.ID)
	if err != nil {
		s.fail(w, r, err)
		return
	}
	out := make([]profileView, 0, len(list))
	for i := range list {
		out = append(out, viewProfile(&list[i]))
	}
	writeJSON(w, http.StatusOK, map[string]any{"profiles": out, "max": MaxProfiles, "current": owner(r)})
}

func (s *Server) handleCreateProfile(w http.ResponseWriter, r *http.Request) {
	var in profileInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if in.Name == nil {
		badRequest(w, r, "o nome do perfil é obrigatório")
		return
	}
	ctx := r.Context()
	uid := principal(r).UserID
	if n, err := s.Store.CountProfiles(ctx, uid); err != nil {
		s.fail(w, r, err)
		return
	} else if n >= MaxProfiles {
		writeError(w, r, http.StatusConflict, "too_many_profiles", "cada conta pode ter até 10 perfis")
		return
	}
	p := &store.Profile{ID: auth.NewID(), UserID: uid, MaxAge: 12}
	if err := in.apply(p); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if err := s.Store.CreateProfile(ctx, p); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusCreated, map[string]any{"profile": viewProfile(p)})
}

func (s *Server) handlePatchProfile(w http.ResponseWriter, r *http.Request) {
	var in profileInput
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	ctx := r.Context()
	p, err := s.Store.GetProfile(ctx, principal(r).UserID, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if err := in.apply(p); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	if err := s.Store.UpdateProfile(ctx, p); err != nil {
		s.fail(w, r, err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": viewProfile(p)})
}

func (s *Server) handleDeleteProfile(w http.ResponseWriter, r *http.Request) {
	uid, id := principal(r).UserID, r.PathValue("id")
	if id == uid {
		writeError(w, r, http.StatusConflict, "main_profile", "o perfil principal só sai junto com a conta")
		return
	}
	if err := s.Store.DeleteProfile(r.Context(), uid, id); err != nil {
		s.fail(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// handleUnlockProfile checks the PIN of a profile (before entering or editing it).
func (s *Server) handleUnlockProfile(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Pin string `json:"pin"`
	}
	if err := readJSON(r, &in); err != nil {
		badRequest(w, r, err.Error())
		return
	}
	p, err := s.Store.GetProfile(r.Context(), principal(r).UserID, r.PathValue("id"))
	if err != nil {
		s.fail(w, r, err)
		return
	}
	if p.PinHash != "" && !pinOK(p, strings.TrimSpace(in.Pin)) {
		writeError(w, r, http.StatusForbidden, "wrong_pin", "PIN incorreto")
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"profile": viewProfile(p)})
}
