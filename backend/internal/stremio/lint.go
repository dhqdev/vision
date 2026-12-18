package stremio

import (
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
)

// KnownResources are resources defined by the protocol (others only warn).
var KnownResources = []string{ResourceCatalog, ResourceMeta, ResourceStream, ResourceSubtitles, ResourceAddonCatalog, ResourcePlayer, ResourceLibrary}

var semverRe = regexp.MustCompile(`^v?\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.\-+]*)?$`)

// LintResult mirrors stremio-addon-linter's output.
type LintResult struct {
	Valid    bool     `json:"valid"`
	Errors   []string `json:"errors"`
	Warnings []string `json:"warnings"`
}

// LintManifest validates raw manifest JSON with the rules of stremio-addon-linter
// and returns the parsed manifest.
func LintManifest(raw []byte) (*Manifest, LintResult) {
	res := LintResult{Errors: []string{}, Warnings: []string{}}
	var generic map[string]json.RawMessage
	if err := json.Unmarshal(raw, &generic); err != nil {
		res.Errors = append(res.Errors, "manifest is not a JSON object")
		return nil, res
	}
	var m Manifest
	if err := json.Unmarshal(raw, &m); err != nil {
		res.Errors = append(res.Errors, "manifest has invalid field types: "+err.Error())
		return nil, res
	}
	need := func(cond bool, msg string) {
		if !cond {
			res.Errors = append(res.Errors, msg)
		}
	}
	need(strings.TrimSpace(m.ID) != "", "manifest.id must be a non-empty string")
	need(strings.TrimSpace(m.Name) != "", "manifest.name must be a non-empty string")
	need(semverRe.MatchString(m.Version), "manifest.version must be a valid semver string")
	_, hasResources := generic["resources"]
	need(hasResources && len(m.Resources) > 0, "manifest.resources must be a non-empty array")
	_, hasTypes := generic["types"]
	need(hasTypes, "manifest.types must be an array")
	if _, ok := generic["catalogs"]; !ok {
		res.Warnings = append(res.Warnings, "manifest.catalogs is missing (treated as empty)")
	}
	for i, r := range m.Resources {
		if r.Name == "" {
			res.Errors = append(res.Errors, fmt.Sprintf("manifest.resources[%d] has no name", i))
		} else if !contains(KnownResources, r.Name) {
			res.Warnings = append(res.Warnings, "manifest.resources: unknown value "+r.Name)
		}
	}
	for i, c := range m.Catalogs {
		if c.ID == "" || c.Type == "" {
			res.Errors = append(res.Errors, fmt.Sprintf("manifest.catalogs[%d]: id and type must be string properties", i))
		}
		for j, e := range c.Extra {
			if e.Name == "" {
				res.Errors = append(res.Errors, fmt.Sprintf("manifest.catalogs[%d].extra[%d].name must be a string", i, j))
			}
		}
	}
	if m.Description == "" {
		res.Warnings = append(res.Warnings, "manifest.description is empty")
	}
	res.Valid = len(res.Errors) == 0
	if !res.Valid {
		return nil, res
	}
	if m.Catalogs == nil {
		m.Catalogs = []Catalog{}
	}
	return &m, res
}
