package routing

import (
	"testing"
	"time"
)

type clock struct{ t time.Time }

func (c *clock) now() time.Time { return c.t }

func newTest() (*Tracker, *clock) {
	c := &clock{t: time.Date(2026, 1, 1, 12, 0, 0, 0, time.UTC)}
	tr := New()
	tr.now = c.now
	return tr, c
}

var (
	fast = Ref{Key: "fast", Name: "Rápido"}
	slow = Ref{Key: "slow", Name: "Lento"}
)

func ok(ms int, count int, q float64) Outcome {
	return Outcome{Source: SourceRequest, Duration: time.Duration(ms) * time.Millisecond, Count: count, Quality: q}
}

func TestRankingAndLeader(t *testing.T) {
	tr, _ := newTest()
	for range 5 {
		tr.Observe(fast, "movie", ok(300, 15, 0.9))
		tr.Observe(slow, "movie", ok(6000, 3, 0.7))
	}
	if l := tr.Leader("movie"); l != "fast" {
		t.Fatalf("leader = %q", l)
	}
	r := tr.Ranking("movie", nil)
	if len(r) != 2 || r[0].Addon.Key != "fast" || !r[0].Leader || r[0].Score <= r[1].Score {
		t.Fatalf("ranking = %+v", r)
	}
	order, open := tr.Order("movie", []string{"slow", "new", "fast"})
	if order[0] != 2 || order[1] != 0 || order[2] != 1 || open[0] || open[2] {
		t.Fatalf("order = %v open = %v (working add-ons first, unknown ones get the neutral prior)", order, open)
	}
	if s, _ := tr.Score("movie", "new"); s != priorScore {
		t.Fatalf("unknown add-on score = %v", s)
	}
	// Kinds are independent.
	if tr.Leader("tv") != "" {
		t.Fatal("tv must have no leader")
	}
	if ch := tr.Changes(nil); len(ch) == 0 || ch[0].To.Key != "fast" {
		t.Fatalf("changes = %+v", ch)
	}
}

func TestHysteresis(t *testing.T) {
	tr, _ := newTest()
	for range 6 {
		tr.Observe(fast, "series", ok(1000, 10, 0.9))
	}
	tr.Observe(slow, "series", ok(900, 10, 0.9)) // slightly better, few samples
	if tr.Leader("series") != "fast" {
		t.Fatal("leader switched for a tiny difference")
	}
	// Leader degrades a lot: now the other one wins by a clear margin.
	for range 8 {
		tr.Observe(fast, "series", ok(9000, 0, -1))
		tr.Observe(slow, "series", ok(500, 12, 1))
	}
	if tr.Leader("series") != "slow" {
		t.Fatalf("leader = %q, ranking %+v", tr.Leader("series"), tr.Ranking("series", nil))
	}
	ch := tr.Changes(nil)
	if ch[0].From == nil || ch[0].From.Key != "fast" || ch[0].To.Key != "slow" || ch[0].ToScore < ch[0].FromScore+Hysteresis {
		t.Fatalf("change = %+v", ch[0])
	}
}

func TestCircuitBreaker(t *testing.T) {
	tr, c := newTest()
	for range 3 {
		tr.Observe(fast, "tv", ok(200, 5, -1))
		tr.Observe(slow, "tv", ok(3000, 5, -1))
	}
	if tr.Leader("tv") != "fast" {
		t.Fatal("fast should lead")
	}
	for range FailThreshold {
		tr.Observe(fast, "tv", Outcome{Source: SourceRequest, Err: true})
	}
	if _, open := tr.Score("tv", "fast"); !open {
		t.Fatal("circuit should be open")
	}
	if tr.Leader("tv") != "slow" {
		t.Fatalf("leader must move at once when the leader goes down: %q", tr.Leader("tv"))
	}
	if ch := tr.Changes(nil); ch[0].Reason != "o anterior está fora do ar" {
		t.Fatalf("reason = %q", ch[0].Reason)
	}
	order, open := tr.Order("tv", []string{"fast", "slow"})
	if order[0] != 1 || !open[0] {
		t.Fatalf("open add-on must go last: %v %v", order, open)
	}
	// After the cooldown one request goes through; a new failure doubles it.
	c.t = c.t.Add(BaseCooldown + time.Second)
	if _, open := tr.Score("tv", "fast"); open {
		t.Fatal("circuit should be half-open after the cooldown")
	}
	tr.Observe(fast, "tv", Outcome{Source: SourceRequest, Err: true})
	r := tr.Ranking("tv", nil)
	var st Entry
	for _, e := range r {
		if e.Addon.Key == "fast" {
			st = e
		}
	}
	if !st.CircuitOpen || st.Cooldown != 2*BaseCooldown {
		t.Fatalf("cooldown = %v open = %v", st.Cooldown, st.CircuitOpen)
	}
	// Recovery closes the circuit.
	c.t = c.t.Add(3 * BaseCooldown)
	tr.Observe(fast, "tv", ok(200, 5, -1))
	if _, open := tr.Score("tv", "fast"); open {
		t.Fatal("success must close the circuit")
	}
}

func TestPlaybackReports(t *testing.T) {
	tr, _ := newTest()
	for range 4 {
		tr.Observe(fast, "movie", ok(400, 10, 0.9))
		tr.Observe(slow, "movie", ok(500, 10, 0.9))
	}
	before, _ := tr.Score("movie", "fast")
	for range 4 {
		tr.Observe(fast, "movie", Outcome{Source: SourcePlayback, Played: false})
		tr.Observe(slow, "movie", Outcome{Source: SourcePlayback, Played: true})
	}
	after, _ := tr.Score("movie", "fast")
	if after >= before || tr.Leader("movie") != "slow" {
		t.Fatalf("streams that do not play must lower the score: %v → %v, leader %q", before, after, tr.Leader("movie"))
	}
}

func TestSnapshotForgetReset(t *testing.T) {
	tr, _ := newTest()
	tr.Observe(fast, "movie", ok(300, 10, 1))
	tr.Observe(slow, "radio", ok(300, 1, -1))
	b := tr.Snapshot()
	tr2 := New()
	if err := tr2.Restore(b); err != nil {
		t.Fatal(err)
	}
	s1, _ := tr.Score("movie", "fast")
	s2, _ := tr2.Score("movie", "fast")
	if s1 != s2 || tr2.Leader("movie") != "fast" || len(tr2.Kinds()) != 2 || tr2.Kinds()[0] != "movie" {
		t.Fatalf("restore: %v %v %v", s1, s2, tr2.Kinds())
	}
	tr2.Forget("fast")
	if tr2.Leader("movie") != "" || len(tr2.Ranking("movie", nil)) != 0 {
		t.Fatal("forget failed")
	}
	tr2.Reset()
	if len(tr2.Kinds()) != 0 {
		t.Fatal("reset failed")
	}
	var nilTracker *Tracker
	nilTracker.Observe(fast, "movie", ok(1, 1, 1))
	if s, open := nilTracker.Score("movie", "x"); s != priorScore || open || nilTracker.Leader("movie") != "" || len(nilTracker.Kinds()) != 0 {
		t.Fatal("nil tracker must be inert")
	}
}

func TestQualityOf(t *testing.T) {
	cases := map[string]float64{
		"Torrentio\n4k HDR": 1, "Movie.2160p.WEB": 1, "1080p": 0.9, "Rede Globo HD 720p": 0.7, "CAM rip": 0.4, "Canal ao vivo": -1,
	}
	for in, want := range cases {
		if got := QualityOf(in); got != want {
			t.Errorf("QualityOf(%q) = %v, want %v", in, got, want)
		}
	}
	if Kind(" TV ") != "tv" || Kind("") != "other" {
		t.Fatal("Kind")
	}
}
