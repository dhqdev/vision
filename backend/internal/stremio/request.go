package stremio

import (
	"errors"
	"fmt"
	"net/url"
	"strings"
)

// ManifestPath is the suffix every HTTP transport URL must end with.
const ManifestPath = "/manifest.json"

// ExtraValue is one extra argument sent to a resource (search=..., skip=...).
type ExtraValue struct {
	Name  string `json:"name"`
	Value string `json:"value"`
}

// ResourcePath identifies a resource request: /{resource}/{type}/{id}[/{extra}].json
type ResourcePath struct {
	Resource string
	Type     string
	ID       string
	Extra    []ExtraValue
}

// EncodeURIComponent mirrors JavaScript's encodeURIComponent, which is what
// stremio-core's URI_COMPONENT_ENCODE_SET implements.
func EncodeURIComponent(s string) string {
	const hex = "0123456789ABCDEF"
	var b strings.Builder
	for i := 0; i < len(s); i++ {
		c := s[i]
		if ('a' <= c && c <= 'z') || ('A' <= c && c <= 'Z') || ('0' <= c && c <= '9') ||
			strings.IndexByte("-_.!~*'()", c) >= 0 {
			b.WriteByte(c)
			continue
		}
		b.WriteByte('%')
		b.WriteByte(hex[c>>4])
		b.WriteByte(hex[c&15])
	}
	return b.String()
}

// EncodeExtra encodes extras as "name=value&name2=value2" (order preserved).
func EncodeExtra(extra []ExtraValue) string {
	parts := make([]string, 0, len(extra))
	for _, e := range extra {
		parts = append(parts, EncodeURIComponent(e.Name)+"="+EncodeURIComponent(e.Value))
	}
	return strings.Join(parts, "&")
}

// String renders the path part of the request URL.
func (p ResourcePath) String() string {
	base := "/" + EncodeURIComponent(p.Resource) + "/" + EncodeURIComponent(p.Type) + "/" + EncodeURIComponent(p.ID)
	if len(p.Extra) > 0 {
		base += "/" + EncodeExtra(p.Extra)
	}
	return base + ".json"
}

// BuildURL replaces the trailing /manifest.json of transportURL with the resource path.
func BuildURL(transportURL string, p ResourcePath) (string, error) {
	u, err := url.Parse(transportURL)
	if err != nil {
		return "", err
	}
	if !strings.HasSuffix(u.Path, ManifestPath) {
		return "", fmt.Errorf("transport url must end with %s", ManifestPath)
	}
	// Work on the raw (escaped) path so configuration segments such as
	// %7B%22language%22%7D survive untouched.
	escaped := u.EscapedPath()
	prefix := strings.TrimSuffix(escaped, ManifestPath)
	out := u.Scheme + "://" + u.Host + prefix + p.String()
	if u.RawQuery != "" {
		out += "?" + u.RawQuery
	}
	return out, nil
}

// Name returns the resource name.
func (r Resource) name() string { return r.Name }

// IsResourceSupported reports whether the manifest handles the given request,
// with the exact semantics of stremio-core's Manifest::is_resource_supported.
func (m *Manifest) IsResourceSupported(p ResourcePath) bool {
	switch p.Resource {
	case ResourceCatalog:
		for _, c := range m.Catalogs {
			if c.Type == p.Type && c.ID == p.ID && c.IsExtraSupported(p.Extra) {
				return true
			}
		}
		return false
	case ResourceAddonCatalog:
		for _, c := range m.AddonCatalogs {
			if c.Type == p.Type && c.ID == p.ID && c.IsExtraSupported(p.Extra) {
				return true
			}
		}
		return false
	}
	var res *Resource
	for i := range m.Resources {
		if m.Resources[i].name() == p.Resource {
			res = &m.Resources[i]
			break
		}
	}
	if res == nil {
		return false
	}
	types, prefixes := res.Types, res.IDPrefixes
	if res.Short {
		types, prefixes = m.Types, m.IDPrefixes
	}
	if !contains(types, p.Type) {
		return false
	}
	if len(prefixes) == 0 {
		return true
	}
	for _, pre := range prefixes {
		if strings.HasPrefix(p.ID, pre) {
			return true
		}
	}
	return false
}

// HasResource reports whether the add-on declares the resource at all.
func (m *Manifest) HasResource(name string) bool {
	if name == ResourceCatalog && len(m.Catalogs) > 0 {
		return true
	}
	for _, r := range m.Resources {
		if r.Name == name {
			return true
		}
	}
	return false
}

// ResourceNames lists the declared resource names.
func (m *Manifest) ResourceNames() []string {
	out := make([]string, 0, len(m.Resources))
	for _, r := range m.Resources {
		out = append(out, r.Name)
	}
	return out
}

// IsExtraSupported: every given extra is declared and every required extra is given.
func (c Catalog) IsExtraSupported(extra []ExtraValue) bool {
	for _, ev := range extra {
		if !c.hasExtra(ev.Name) {
			return false
		}
	}
	for _, p := range c.Extra {
		if p.IsRequired {
			found := false
			for _, ev := range extra {
				if ev.Name == p.Name {
					found = true
					break
				}
			}
			if !found {
				return false
			}
		}
	}
	return true
}

// ExtraNamesSupported is like IsExtraSupported for a set of names.
func (c Catalog) ExtraNamesSupported(names ...string) bool {
	ev := make([]ExtraValue, 0, len(names))
	for _, n := range names {
		ev = append(ev, ExtraValue{Name: n})
	}
	return c.IsExtraSupported(ev)
}

func (c Catalog) hasExtra(name string) bool {
	for _, p := range c.Extra {
		if p.Name == name {
			return true
		}
	}
	return false
}

// ExtraProp returns the declared extra with that name.
func (c Catalog) ExtraProp(name string) (ExtraProp, bool) {
	for _, p := range c.Extra {
		if p.Name == name {
			return p, true
		}
	}
	return ExtraProp{}, false
}

// ErrInvalidTransportURL is returned for URLs that cannot be add-on URLs.
var ErrInvalidTransportURL = errors.New("invalid add-on url: expected http(s)://.../manifest.json")

// NormalizeTransportURL turns what users paste into a canonical transport URL:
//   - stremio://host/manifest.json  -> https://host/manifest.json
//   - https://host/                 -> https://host/manifest.json
//   - https://host/cfg/configure    -> https://host/cfg/manifest.json
func NormalizeTransportURL(raw string) (string, error) {
	s := strings.TrimSpace(raw)
	if s == "" {
		return "", ErrInvalidTransportURL
	}
	if strings.HasPrefix(strings.ToLower(s), "stremio://") {
		s = "https://" + s[len("stremio://"):]
	}
	if !strings.Contains(s, "://") {
		s = "https://" + s
	}
	u, err := url.Parse(s)
	if err != nil || u.Host == "" || (u.Scheme != "http" && u.Scheme != "https") {
		return "", ErrInvalidTransportURL
	}
	u.Fragment = ""
	path := u.EscapedPath()
	switch {
	case strings.HasSuffix(path, ManifestPath):
	case strings.HasSuffix(path, "/configure"):
		path = strings.TrimSuffix(path, "/configure") + ManifestPath
	case strings.HasSuffix(path, "/stremio/v1"):
		return "", fmt.Errorf("legacy (v1) add-ons are not supported")
	default:
		path = strings.TrimRight(path, "/") + ManifestPath
	}
	out := u.Scheme + "://" + strings.ToLower(u.Host) + path
	if u.RawQuery != "" {
		out += "?" + u.RawQuery
	}
	return out, nil
}

// ConfigureURL returns the configuration page of an add-on.
func ConfigureURL(transportURL string) string {
	return strings.TrimSuffix(transportURL, ManifestPath) + "/configure"
}

// RedactURL hides path segments that usually carry secrets (debrid keys,
// base64 configs) so URLs can be logged safely.
func RedactURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return "<invalid-url>"
	}
	segs := strings.Split(strings.Trim(u.Path, "/"), "/")
	for i, s := range segs {
		if len(s) > 24 {
			segs[i] = "…"
		}
	}
	return u.Scheme + "://" + u.Host + "/" + strings.Join(segs, "/")
}
