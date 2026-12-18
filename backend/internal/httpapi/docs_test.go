package httpapi

import (
	"bufio"
	"os"
	"regexp"
	"strings"
	"testing"
)

// TestOpenAPICoversEveryRoute keeps the documentation complete: every route
// registered in server.go must be in openapi.yaml with a topic (tag) and a
// summary.
func TestOpenAPICoversEveryRoute(t *testing.T) {
	src, err := os.ReadFile("server.go")
	if err != nil {
		t.Fatal(err)
	}
	routes := regexp.MustCompile(`m\.Handle(?:Func)?\("([A-Z]+) (/[^"]*)"`).FindAllStringSubmatch(string(src), -1)
	if len(routes) < 50 {
		t.Fatalf("only %d routes found: regexp out of date?", len(routes))
	}

	type op struct{ tag, summary bool }
	ops := map[string]*op{} // "get /api/x"
	tags := map[string]bool{}
	var path, method string
	inTags := false
	sc := bufio.NewScanner(strings.NewReader(string(openAPISpec)))
	for sc.Scan() {
		line := sc.Text()
		switch {
		case line == "tags:":
			inTags = true
		case strings.HasPrefix(line, "  - name: ") && inTags:
			tags[strings.TrimPrefix(line, "  - name: ")] = true
		case line == "paths:" || line == "components:":
			inTags, path = false, ""
		case strings.HasPrefix(line, "  /") && strings.HasSuffix(line, ":"):
			path, method = strings.TrimSuffix(strings.TrimSpace(line), ":"), ""
		case path != "" && len(line) > 4 && line[:4] == "    " && line[4] != ' ' && strings.HasSuffix(line, ":"):
			method = strings.TrimSuffix(strings.TrimSpace(line), ":")
			if method != "parameters" {
				ops[method+" "+path] = &op{}
			}
		case path != "" && method != "" && strings.HasPrefix(line, "      tags: ["):
			tag := strings.TrimSuffix(strings.TrimPrefix(line, "      tags: ["), "]")
			if o := ops[method+" "+path]; o != nil {
				o.tag = tags[tag]
			}
		case path != "" && method != "" && strings.HasPrefix(line, "      summary: "):
			if o := ops[method+" "+path]; o != nil {
				o.summary = true
			}
		}
	}
	for _, r := range routes {
		m, p := strings.ToLower(r[1]), r[2]
		if p == "/" {
			continue // the web interface
		}
		o := ops[m+" "+p]
		switch {
		case o == nil:
			t.Errorf("%s %s is not documented in openapi.yaml", r[1], p)
		case !o.tag:
			t.Errorf("%s %s has no known topic (tag)", r[1], p)
		case !o.summary:
			t.Errorf("%s %s has no summary", r[1], p)
		}
	}
}
