package httpapi

import (
	"testing"

	"github.com/dhqdev/vision/backend/internal/streaming"
	"github.com/dhqdev/vision/backend/internal/stremio"
)

func torrentItem(title, filename string) StreamItem {
	st := stremio.Stream{Name: "Torrentio", Title: title, InfoHash: "0123456789abcdef0123456789abcdef01234567"}
	st.BehaviorHints.Filename = filename
	s := streaming.NewSigner([]byte("k"), 0)
	pb := s.Describe(st, streaming.DescribeOptions{TorrentEnabled: true, TranscodeEnabled: true})
	return StreamItem{Stream: st, Playback: pb, Info: streaming.ParseInfo(st), Playable: true}
}

// The automatic choice must favour what starts on a phone: a light H.264 MP4
// with seeders over a giant HEVC/REMUX/lossless file from a better add-on.
func TestAutoScoreFavoursPlayableSources(t *testing.T) {
	remux := torrentItem("The.Matrix.1999.2160p.UHD.BluRay.REMUX.HDR.HEVC.TrueHD.Atmos\n👤 120 💾 62.4 GB", "The.Matrix.1999.2160p.REMUX.mkv")
	hevc := torrentItem("The.Matrix.1999.1080p.BluRay.10bit.x265.DTS\n👤 300 💾 9.1 GB", "The.Matrix.1999.1080p.x265.mkv")
	yify := torrentItem("The.Matrix.1999.1080p.BrRip.x264.YIFY\n👤 180 💾 1.9 GB", "The.Matrix.1999.1080p.BrRip.x264.YIFY.mp4")
	dead := torrentItem("The.Matrix.1999.1080p.x264\n👤 1 💾 1.8 GB", "The.Matrix.1999.1080p.x264.mp4")

	sRemux := autoScore(remux, 100, 0) // the best add-on
	sHevc := autoScore(hevc, 100, 0)
	sYify := autoScore(yify, 70, 0)
	sDead := autoScore(dead, 70, 0)
	if !(sYify > sHevc && sHevc > sRemux) {
		t.Fatalf("yify %.1f, hevc %.1f, remux %.1f: the light MP4 must win", sYify, sHevc, sRemux)
	}
	if sDead >= sYify {
		t.Fatalf("a torrent without seeders (%.1f) must lose to one with many (%.1f)", sDead, sYify)
	}
	if c := streamCompat(yify); c != 1 {
		t.Fatalf("H.264 MP4 compat = %v", c)
	}
}

func TestWrongYear(t *testing.T) {
	for name, want := range map[string]bool{
		"The.Matrix.Reloaded.2003.1080p.BrRip.x264.YIFY.mp4": true,
		"The.Matrix.1999.1080p.BrRip.x264.YIFY.mp4":          false,
		"The.Matrix.2000.1080p.mkv":                          false, // ±1
		"The Matrix 1080p BluRay x264.mkv":                   false, // no year: no opinion
		"Blade.Runner.2049.2017.2160p.mkv":                   true,  // asked for 1982
	} {
		it := torrentItem(name, name)
		if got := wrongYear(it, 1999); name == "Blade.Runner.2049.2017.2160p.mkv" {
			if got = wrongYear(it, 1982); got != want {
				t.Errorf("%s: %v", name, got)
			}
		} else if got != want {
			t.Errorf("%s: %v", name, got)
		}
	}
}
