package addons

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/dhqdev/vision/backend/internal/cache"
	"github.com/dhqdev/vision/backend/internal/store"
	"github.com/dhqdev/vision/backend/internal/stremio"
	"github.com/dhqdev/vision/backend/internal/worldtv"
)

const (
	fenixOld = "https://fenixflix-ur9u.onrender.com/manifest.json"
	fenixNew = "https://fenixflix.fenixhub.online/manifest.json"
)

// web answers every add-on request (nothing leaves the machine); down makes the
// new address fail.
type web struct{ down bool }

func (w *web) RoundTrip(r *http.Request) (*http.Response, error) {
	code, body := 200, `{"id":"x","version":"1.0.0","name":"X","description":"x","types":["movie"],"catalogs":[],"resources":["stream"],"streams":[]}`
	if w.down || strings.Contains(r.URL.Host, "onrender") {
		code, body = 503, ""
	}
	return &http.Response{StatusCode: code, Header: http.Header{}, Body: io.NopCloser(strings.NewReader(body)), Request: r}, nil
}

func fenixInstall(t *testing.T, w *web, rows ...store.SystemAddon) (*Service, func() *store.SystemAddon) {
	t.Helper()
	st, err := store.Open(":memory:")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	ctx := context.Background()
	for _, k := range []string{stateSeeded, stateSeededV2, stateRetiredV3, stateNoRadioV4} {
		if err := st.SetState(ctx, k, "x"); err != nil {
			t.Fatal(err)
		}
	}
	for i := range rows {
		rows[i].Key, rows[i].RegistryID = KeyFor(rows[i].TransportURL), "fenixflix"
		if err := st.InsertSystemAddon(ctx, &rows[i]); err != nil {
			t.Fatal(err)
		}
		if err := st.UpdateSystemAddon(ctx, rows[i].Key, rows[i].Enabled, rows[i].Note); err != nil {
			t.Fatal(err)
		}
	}
	client := stremio.NewClient(&http.Client{Transport: w}, cache.New[[]byte](10), time.Second)
	svc := NewService(st, client, nil, nil, slog.New(slog.NewTextHandler(io.Discard, nil)))
	return svc, func() *store.SystemAddon {
		a, err := st.GetSystemAddon(ctx, KeyFor(fenixNew))
		if err != nil {
			return nil
		}
		return a
	}
}

func TestFenixIsTurnedOnOnce(t *testing.T) {
	ctx, entries := context.Background(), []string{"cinemeta", "fenixflix"}
	for name, rows := range map[string][]store.SystemAddon{
		"switched off at the old address": {{TransportURL: fenixOld, Note: retiredNote + "fora do ar (HTTP 503)."}},
		"already moved, still off":        {{TransportURL: fenixNew, Note: movedNote + " Confira o status."}},
		"not installed":                   nil,
		"both addresses":                  {{TransportURL: fenixOld}, {TransportURL: fenixNew}},
	} {
		t.Run(name, func(t *testing.T) {
			svc, fenix := fenixInstall(t, &web{}, rows...)
			svc.UpgradeSystem(ctx, entries)
			a := fenix()
			if a == nil || !a.Enabled || a.Note != "" {
				t.Fatalf("FenixFlix = %+v, want it on and without our note", a)
			}
			// The super admin switches it off: it stays off after a restart.
			off := false
			if _, err := svc.UpdateSystem(ctx, a.Key, SystemPatch{Enabled: &off}); err != nil {
				t.Fatal(err)
			}
			svc.UpgradeSystem(ctx, entries)
			if fenix().Enabled {
				t.Fatal("turned on again against the super admin's choice")
			}
		})
	}
	t.Run("new address down: next boot", func(t *testing.T) {
		w := &web{down: true}
		svc, fenix := fenixInstall(t, w, store.SystemAddon{TransportURL: fenixOld, Note: retiredNote})
		svc.UpgradeSystem(ctx, entries)
		if fenix() != nil {
			t.Fatal("moved to an address that does not answer")
		}
		w.down = false
		svc.UpgradeSystem(ctx, entries)
		if a := fenix(); a == nil || !a.Enabled {
			t.Fatalf("not turned on at the next boot: %+v", a)
		}
	})
	t.Run("own list without it", func(t *testing.T) {
		svc, fenix := fenixInstall(t, &web{})
		svc.UpgradeSystem(ctx, []string{"cinemeta"})
		if fenix() != nil {
			t.Fatal("installed although the stack chose its own list")
		}
	})
}

// The channels by country reach an existing install once: removed by the super
// admin, they stay out; a stack with its own list of add-ons never gets them.
func TestWorldTVIsAddedOnce(t *testing.T) {
	ctx, entries := context.Background(), []string{"cinemeta", worldtv.AddonID}
	installed := func(svc *Service) bool {
		_, err := svc.store.GetSystemAddon(ctx, KeyFor(worldtv.URL))
		return err == nil
	}
	svc, _ := fenixInstall(t, &web{})
	svc.UpgradeSystem(ctx, []string{"cinemeta"})
	if installed(svc) {
		t.Fatal("installed although the stack chose its own list")
	}
	svc.UpgradeSystem(ctx, entries)
	if !installed(svc) {
		t.Fatal("not added to an existing install")
	}
	if err := svc.store.DeleteSystemAddon(ctx, KeyFor(worldtv.URL)); err != nil {
		t.Fatal(err)
	}
	svc.UpgradeSystem(ctx, entries)
	if installed(svc) {
		t.Fatal("came back after being removed")
	}
}
