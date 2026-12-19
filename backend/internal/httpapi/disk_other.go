//go:build !unix

package httpapi

// diskUsage is not measured off Unix; the panel then hides the disk card.
func diskUsage(string) map[string]int64 { return nil }
