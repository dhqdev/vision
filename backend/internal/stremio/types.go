// Package stremio implements the Stremio add-on protocol (v3): manifest and
// resource types, request URL building and resource matching, mirroring the
// behaviour of github.com/Stremio/stremio-core.
package stremio

import (
	"bytes"
	"encoding/json"
	"strconv"
	"strings"
)

// Resource names defined by the protocol.
const (
	ResourceCatalog      = "catalog"
	ResourceMeta         = "meta"
	ResourceStream       = "stream"
	ResourceSubtitles    = "subtitles"
	ResourceAddonCatalog = "addon_catalog"
	ResourcePlayer       = "player"
	ResourceLibrary      = "library"
)

// Manifest describes an add-on (manifest.json).
type Manifest struct {
	ID            string                `json:"id"`
	Version       string                `json:"version"`
	Name          string                `json:"name"`
	Description   string                `json:"description,omitempty"`
	ContactEmail  string                `json:"contactEmail,omitempty"`
	Logo          string                `json:"logo,omitempty"`
	Background    string                `json:"background,omitempty"`
	Types         []string              `json:"types"`
	Resources     []Resource            `json:"resources"`
	IDPrefixes    []string              `json:"idPrefixes,omitempty"`
	Catalogs      []Catalog             `json:"catalogs"`
	AddonCatalogs []Catalog             `json:"addonCatalogs,omitempty"`
	BehaviorHints ManifestBehaviorHints `json:"behaviorHints"`
	Config        []ConfigField         `json:"config,omitempty"`
}

// ManifestBehaviorHints are add-on level hints.
type ManifestBehaviorHints struct {
	Adult                 bool `json:"adult,omitempty"`
	P2P                   bool `json:"p2p,omitempty"`
	Configurable          bool `json:"configurable,omitempty"`
	ConfigurationRequired bool `json:"configurationRequired,omitempty"`
	EPGProvider           bool `json:"epgProvider,omitempty"`
}

// UnmarshalJSON tolerates non-boolean garbage some add-ons send.
func (h *ManifestBehaviorHints) UnmarshalJSON(b []byte) error {
	var raw map[string]any
	if err := json.Unmarshal(b, &raw); err != nil {
		return nil // invalid behaviorHints are ignored, like stremio-core does
	}
	h.Adult = truthy(raw["adult"])
	h.P2P = truthy(raw["p2p"])
	h.Configurable = truthy(raw["configurable"])
	h.ConfigurationRequired = truthy(raw["configurationRequired"])
	h.EPGProvider = truthy(raw["epgProvider"])
	return nil
}

func truthy(v any) bool { b, _ := v.(bool); return b }

// ConfigField is a user setting declared by the add-on SDK.
type ConfigField struct {
	Key      string   `json:"key"`
	Type     string   `json:"type"`
	Default  any      `json:"default,omitempty"`
	Title    string   `json:"title,omitempty"`
	Options  []string `json:"options,omitempty"`
	Required bool     `json:"required,omitempty"`
}

// Resource is either the short form ("stream") or the full form
// ({"name":"stream","types":["movie"],"idPrefixes":["tt"]}).
type Resource struct {
	Name       string   `json:"name"`
	Types      []string `json:"types,omitempty"`
	IDPrefixes []string `json:"idPrefixes,omitempty"`
	Short      bool     `json:"-"`
}

// UnmarshalJSON accepts both resource forms.
func (r *Resource) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	if len(b) > 0 && b[0] == '"' {
		r.Short = true
		return json.Unmarshal(b, &r.Name)
	}
	type full struct {
		Name       string   `json:"name"`
		Types      []string `json:"types"`
		IDPrefixes []string `json:"idPrefixes"`
	}
	var f full
	if err := json.Unmarshal(b, &f); err != nil {
		return err
	}
	*r = Resource{Name: f.Name, Types: f.Types, IDPrefixes: f.IDPrefixes}
	return nil
}

// MarshalJSON writes the resource back in its original form.
func (r Resource) MarshalJSON() ([]byte, error) {
	if r.Short {
		return json.Marshal(r.Name)
	}
	type full struct {
		Name       string   `json:"name"`
		Types      []string `json:"types,omitempty"`
		IDPrefixes []string `json:"idPrefixes,omitempty"`
	}
	return json.Marshal(full{r.Name, r.Types, r.IDPrefixes})
}

// Catalog is an entry of manifest.catalogs.
type Catalog struct {
	Type  string      `json:"type"`
	ID    string      `json:"id"`
	Name  string      `json:"name,omitempty"`
	Extra []ExtraProp `json:"extra,omitempty"`
}

// UnmarshalJSON also understands the legacy "short" extra format
// (extraSupported / extraRequired / genres).
func (c *Catalog) UnmarshalJSON(b []byte) error {
	type raw struct {
		Type           string      `json:"type"`
		ID             string      `json:"id"`
		Name           string      `json:"name"`
		Extra          []ExtraProp `json:"extra"`
		ExtraSupported []string    `json:"extraSupported"`
		ExtraRequired  []string    `json:"extraRequired"`
		Genres         []string    `json:"genres"`
	}
	var r raw
	if err := json.Unmarshal(b, &r); err != nil {
		return err
	}
	c.Type, c.ID, c.Name, c.Extra = r.Type, r.ID, r.Name, r.Extra
	if len(c.Extra) == 0 && (len(r.ExtraSupported) > 0 || len(r.ExtraRequired) > 0) {
		seen := map[string]bool{}
		for _, name := range append(append([]string{}, r.ExtraRequired...), r.ExtraSupported...) {
			if seen[name] {
				continue
			}
			seen[name] = true
			c.Extra = append(c.Extra, ExtraProp{Name: name, IsRequired: contains(r.ExtraRequired, name)})
		}
	}
	if len(r.Genres) > 0 {
		for i := range c.Extra {
			if c.Extra[i].Name == "genre" && len(c.Extra[i].Options) == 0 {
				c.Extra[i].Options = r.Genres
			}
		}
	}
	return nil
}

// ExtraProp is a supported extra argument of a catalog (search, genre, skip...).
type ExtraProp struct {
	Name         string   `json:"name"`
	IsRequired   bool     `json:"isRequired,omitempty"`
	Options      []string `json:"options,omitempty"`
	OptionsLimit int      `json:"optionsLimit,omitempty"`
}

// UnmarshalJSON tolerates options that are numbers.
func (e *ExtraProp) UnmarshalJSON(b []byte) error {
	type raw struct {
		Name         string `json:"name"`
		IsRequired   bool   `json:"isRequired"`
		Options      []any  `json:"options"`
		OptionsLimit int    `json:"optionsLimit"`
	}
	var r raw
	if err := json.Unmarshal(b, &r); err != nil {
		return err
	}
	e.Name, e.IsRequired, e.OptionsLimit = r.Name, r.IsRequired, r.OptionsLimit
	for _, o := range r.Options {
		switch v := o.(type) {
		case string:
			e.Options = append(e.Options, v)
		case float64:
			e.Options = append(e.Options, strconv.FormatFloat(v, 'f', -1, 64))
		}
	}
	return nil
}

// MetaLink links a meta item to a person, genre, external page...
type MetaLink struct {
	Name     string `json:"name"`
	Category string `json:"category"`
	URL      string `json:"url"`
}

// Trailer is the legacy trailer format.
type Trailer struct {
	Source string `json:"source"`
	Type   string `json:"type,omitempty"`
}

// MetaPreview is an item of a catalog response.
type MetaPreview struct {
	ID            string            `json:"id"`
	Type          string            `json:"type"`
	Name          string            `json:"name"`
	Poster        string            `json:"poster,omitempty"`
	PosterShape   string            `json:"posterShape,omitempty"`
	Background    string            `json:"background,omitempty"`
	Logo          string            `json:"logo,omitempty"`
	Description   string            `json:"description,omitempty"`
	ReleaseInfo   FlexString        `json:"releaseInfo,omitempty"`
	IMDBRating    Rating            `json:"imdbRating,omitempty"`
	Genres        []string          `json:"genres,omitempty"`
	Links         []MetaLink        `json:"links,omitempty"`
	Trailers      []Trailer         `json:"trailers,omitempty"`
	Runtime       FlexString        `json:"runtime,omitempty"`
	Released      string            `json:"released,omitempty"`
	BehaviorHints MetaBehaviorHints `json:"behaviorHints,omitempty"`
}

// Preview is the item as a list shows it: without links (cast, genres,
// share...) and trailers, which only the detail page uses, and with a short
// description. Catalog rows get several times smaller with it.
func (m MetaPreview) Preview() MetaPreview {
	m.Links, m.Trailers = nil, nil
	if r := []rune(m.Description); len(r) > previewDescription {
		m.Description = strings.TrimSpace(string(r[:previewDescription])) + "…"
	}
	return m
}

const previewDescription = 280

// Previews returns a copy of the list with every item as Preview.
func Previews(list []MetaPreview) []MetaPreview {
	if list == nil {
		return nil
	}
	out := make([]MetaPreview, len(list))
	for i, m := range list {
		out[i] = m.Preview()
	}
	return out
}

// Meta is the detailed meta item (meta resource).
type Meta struct {
	MetaPreview
	Director []string `json:"director,omitempty"`
	Cast     []string `json:"cast,omitempty"`
	Writer   []string `json:"writer,omitempty"`
	Videos   []Video  `json:"videos,omitempty"`
	Language string   `json:"language,omitempty"`
	Country  string   `json:"country,omitempty"`
	Awards   string   `json:"awards,omitempty"`
	Website  string   `json:"website,omitempty"`
}

// MetaBehaviorHints are item level hints.
type MetaBehaviorHints struct {
	DefaultVideoID     string `json:"defaultVideoId,omitempty"`
	IsLive             bool   `json:"isLive,omitempty"`
	HasScheduledVideos bool   `json:"hasScheduledVideos,omitempty"`
}

// UnmarshalJSON ignores malformed hints instead of failing the whole item.
func (h *MetaBehaviorHints) UnmarshalJSON(b []byte) error {
	var raw map[string]any
	if json.Unmarshal(b, &raw) != nil {
		return nil
	}
	h.DefaultVideoID, _ = raw["defaultVideoId"].(string)
	h.IsLive = truthy(raw["isLive"])
	h.HasScheduledVideos = truthy(raw["hasScheduledVideos"])
	return nil
}

// Video is an episode, a channel upload or an EPG programme.
type Video struct {
	ID        string     `json:"id"`
	Title     string     `json:"title,omitempty"`
	Name      string     `json:"name,omitempty"`
	Released  string     `json:"released,omitempty"`
	Thumbnail string     `json:"thumbnail,omitempty"`
	Streams   []Stream   `json:"streams,omitempty"`
	Available bool       `json:"available,omitempty"`
	Season    FlexInt    `json:"season,omitempty"`
	Episode   FlexInt    `json:"episode,omitempty"`
	Overview  string     `json:"overview,omitempty"`
	Runtime   FlexString `json:"runtime,omitempty"`
	StartTime string     `json:"startTime,omitempty"`
	EndTime   string     `json:"endTime,omitempty"`
}

// Stream is a playable source returned by the stream resource.
type Stream struct {
	URL           string              `json:"url,omitempty"`
	YtID          string              `json:"ytId,omitempty"`
	InfoHash      string              `json:"infoHash,omitempty"`
	FileIdx       *int                `json:"fileIdx,omitempty"`
	ExternalURL   string              `json:"externalUrl,omitempty"`
	NzbURL        string              `json:"nzbUrl,omitempty"`
	Name          string              `json:"name,omitempty"`
	Title         string              `json:"title,omitempty"`
	Description   string              `json:"description,omitempty"`
	Subtitles     []Subtitle          `json:"subtitles,omitempty"`
	Sources       []string            `json:"sources,omitempty"`
	BehaviorHints StreamBehaviorHints `json:"behaviorHints,omitempty"`
}

// UnmarshalJSON tolerates fileIdx sent as a string.
func (s *Stream) UnmarshalJSON(b []byte) error {
	type alias Stream
	type wrapper struct {
		alias
		FileIdx any `json:"fileIdx"`
	}
	var w wrapper
	if err := json.Unmarshal(b, &w); err != nil {
		return err
	}
	*s = Stream(w.alias)
	s.FileIdx = nil
	switch v := w.FileIdx.(type) {
	case float64:
		i := int(v)
		s.FileIdx = &i
	case string:
		if i, err := strconv.Atoi(v); err == nil {
			s.FileIdx = &i
		}
	}
	return nil
}

// StreamBehaviorHints are stream level hints.
type StreamBehaviorHints struct {
	NotWebReady      bool          `json:"notWebReady,omitempty"`
	BingeGroup       string        `json:"bingeGroup,omitempty"`
	CountryWhitelist []string      `json:"countryWhitelist,omitempty"`
	ProxyHeaders     *ProxyHeaders `json:"proxyHeaders,omitempty"`
	VideoHash        string        `json:"videoHash,omitempty"`
	VideoSize        int64         `json:"videoSize,omitempty"`
	Filename         string        `json:"filename,omitempty"`
}

// UnmarshalJSON ignores malformed values.
func (h *StreamBehaviorHints) UnmarshalJSON(b []byte) error {
	type alias StreamBehaviorHints
	var a alias
	if err := json.Unmarshal(b, &a); err != nil {
		var raw map[string]any
		if json.Unmarshal(b, &raw) != nil {
			return nil
		}
		a = alias{}
		a.NotWebReady = truthy(raw["notWebReady"])
		a.BingeGroup, _ = raw["bingeGroup"].(string)
		a.Filename, _ = raw["filename"].(string)
		a.VideoHash, _ = raw["videoHash"].(string)
		if f, ok := raw["videoSize"].(float64); ok {
			a.VideoSize = int64(f)
		}
	}
	*h = StreamBehaviorHints(a)
	return nil
}

// ProxyHeaders are headers the player must use for a URL stream.
type ProxyHeaders struct {
	Request  map[string]string `json:"request,omitempty"`
	Response map[string]string `json:"response,omitempty"`
}

// Subtitle is a subtitle track.
type Subtitle struct {
	ID    string `json:"id,omitempty"`
	URL   string `json:"url"`
	Lang  string `json:"lang"`
	Label string `json:"label,omitempty"`
}

// AddonDescriptor is an entry of an add-on collection (addon_catalog resource).
type AddonDescriptor struct {
	TransportURL  string          `json:"transportUrl"`
	TransportName string          `json:"transportName,omitempty"`
	Manifest      json.RawMessage `json:"manifest"`
	Flags         map[string]any  `json:"flags,omitempty"`
}

// Response envelopes.
type (
	CatalogResponse struct {
		Metas []MetaPreview `json:"metas"`
	}
	MetaResponse struct {
		Meta *Meta `json:"meta"`
	}
	StreamsResponse struct {
		Streams []Stream `json:"streams"`
	}
	SubtitlesResponse struct {
		Subtitles []Subtitle `json:"subtitles"`
	}
	AddonCatalogResponse struct {
		Addons []AddonDescriptor `json:"addons"`
	}
)

// FlexString accepts strings and numbers (releaseInfo: 2010 vs "2010").
type FlexString string

// UnmarshalJSON implements json.Unmarshaler.
func (f *FlexString) UnmarshalJSON(b []byte) error {
	b = bytes.TrimSpace(b)
	if len(b) == 0 || string(b) == "null" {
		*f = ""
		return nil
	}
	if b[0] == '"' {
		var s string
		if err := json.Unmarshal(b, &s); err != nil {
			return err
		}
		*f = FlexString(s)
		return nil
	}
	*f = FlexString(strings.Trim(string(b), `"`))
	return nil
}

// Rating is a score with one decimal place, as the screens show it. Add-ons send "8.5", 8.5 and 8.518.
type Rating string

// UnmarshalJSON implements json.Unmarshaler.
func (r *Rating) UnmarshalJSON(b []byte) error {
	var s FlexString
	if err := s.UnmarshalJSON(b); err != nil {
		return err
	}
	*r = Rating(s)
	if _, decimals, _ := strings.Cut(string(s), "."); len(decimals) > 1 {
		if n, err := strconv.ParseFloat(string(s), 64); err == nil {
			*r = Rating(strconv.FormatFloat(n, 'f', 1, 64))
		}
	}
	return nil
}

// FlexInt accepts numbers and numeric strings (season: 1 vs "1").
type FlexInt int

// UnmarshalJSON implements json.Unmarshaler.
func (f *FlexInt) UnmarshalJSON(b []byte) error {
	s := strings.Trim(strings.TrimSpace(string(b)), `"`)
	if s == "" || s == "null" {
		*f = 0
		return nil
	}
	n, err := strconv.ParseFloat(s, 64)
	if err != nil {
		*f = 0
		return nil
	}
	*f = FlexInt(int(n))
	return nil
}

func contains(list []string, s string) bool {
	for _, v := range list {
		if v == s {
			return true
		}
	}
	return false
}
