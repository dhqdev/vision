package addons

import (
	"testing"

	"github.com/dhqdev/vision/backend/internal/stremio"
)

// The add-ons that moved must point at the address the catalog has now,
// otherwise the system entry loses its registry id.
func TestMovedAddonsAreInTheCatalog(t *testing.T) {
	for from, to := range movedURLs {
		u, err := stremio.NormalizeTransportURL(to)
		if err != nil || u != to {
			t.Errorf("%s: normalized to %q (%v)", to, u, err)
		}
		if _, ok := CuratedByURL(u); !ok {
			t.Errorf("%s is not in the catalog", to)
		}
		if _, ok := CuratedByURL(from); ok {
			t.Errorf("the catalog still has the old address %s", from)
		}
	}
}

func TestCatalogHasNoRepeatedAddress(t *testing.T) {
	seen := map[string]string{}
	for _, e := range Curated {
		seen[e.TransportURL] = e.ID
	}
	for _, e := range Community {
		if id, ok := seen[e.TransportURL]; ok && e.TransportURL != "" {
			t.Errorf("%s repeats %s of the curated list", e.ID, id)
		}
	}
}
