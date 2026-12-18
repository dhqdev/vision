// Package version exposes build metadata injected at link time via -ldflags.
package version

import "runtime"

// These values are overridden at build time:
//
//	go build -ldflags "-X github.com/dhqdev/vision/backend/internal/version.Version=1.2.3 ..."
var (
	Version = "dev"
	Commit  = "none"
	Date    = "unknown"
)

// Info is the public build information returned by /api/version.
type Info struct {
	Version   string `json:"version"`
	Commit    string `json:"commit"`
	BuildDate string `json:"buildDate"`
	GoVersion string `json:"goVersion"`
	OS        string `json:"os"`
	Arch      string `json:"arch"`
}

// Get returns the build information of the running binary.
func Get() Info {
	return Info{
		Version:   Version,
		Commit:    Commit,
		BuildDate: Date,
		GoVersion: runtime.Version(),
		OS:        runtime.GOOS,
		Arch:      runtime.GOARCH,
	}
}

// UserAgent is sent to addons and remote hosts.
func UserAgent() string { return "Vision/" + Version + " (+https://github.com/dhqdev/vision)" }
