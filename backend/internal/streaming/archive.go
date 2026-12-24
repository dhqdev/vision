package streaming

import (
	"bufio"
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"os"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/dhqdev/vision/backend/internal/mp4join"
	"github.com/dhqdev/vision/backend/internal/ramfile"
)

// ArchivePart is one MP4 of the archive, sent while it is made. Every part
// plays on its own (in the Telegram app it is a video like any other) and the
// parts joined in order are the whole film (see package mp4join).
type ArchivePart struct {
	File *ramfile.File

	thumb chan []byte
}

// Duration of the part, once its file is finished.
func (p *ArchivePart) Duration() (float64, error) {
	return mp4join.Duration(mp4join.Part{R: p.File, Size: p.File.Size()})
}

// Thumb is a JPEG of up to 320 px (Telegram's limit), or nil.
func (p *ArchivePart) Thumb(ctx context.Context) []byte {
	select {
	case b := <-p.thumb:
		p.thumb <- b
		return b
	case <-ctx.Done():
		return nil
	}
}

// Archive is a video being made for the Telegram archive: one MP4, or more
// when it is bigger than one Telegram message can take. Nothing of it is
// written to disk: ffmpeg writes to memory and waits whenever archiveAhead bytes
// have not been sent yet, so a film of any size takes the same few MB.
type Archive struct {
	Width    int
	Height   int
	Duration float64
	Size     int64 // about how many bytes in all (0: unknown)
	Count    int   // planned number of parts

	t       *Transcoder
	src     string
	maxPart int64
	every   float64
	parts   []*ArchivePart
	next    int
	started int // parts ffmpeg has begun (monitor only)
	cancel  context.CancelFunc
	ctx     context.Context
	done    chan struct{} // ffmpeg ended and every file is finished
	mu      sync.Mutex
	err     error
}

// ArchiveOptions say how the archive is made.
type ArchiveOptions struct {
	// MaxPart is the biggest MP4 one message takes; a bigger video goes in
	// parts cut by time (0: one MP4 whatever the size).
	MaxPart int64
	// Convert lets a video in a format MP4 does not play well (not H.264 or
	// HEVC) be encoded again to H.264, which takes a lot of CPU for hours.
	// Off, such a source is refused.
	Convert bool
	// Try is how many times it was made already and a part came out too big
	// (ErrPartTooBig): each time it is cut in more parts.
	Try int
}

// Errors of the archive.
var (
	// ErrNeedsConvert means the video would have to be encoded again.
	ErrNeedsConvert = errors.New("o vídeo precisaria ser convertido para H.264, o que pesa muito no servidor")
	// ErrCut means the MP4 came out shorter than the source.
	ErrCut = errors.New("o vídeo saiu mais curto que o original")
	// ErrPartTooBig means a part passed ArchiveOptions.MaxPart.
	ErrPartTooBig = ramfile.ErrTooBig
)

const (
	// partFill is how full of the limit the parts are planned (the size of a
	// part cut by time is known only after it is made).
	partFill = 0.85
	// archiveSlack is room for a part or two more than planned.
	archiveSlack = 2
)

// archiveAhead is how much may wait in memory to be sent.
var archiveAhead = ramShare(100, 16<<20, 64<<20)

// OpenArchive starts making src (a signed Vision stream path) into MP4 with
// the index at the start (Telegram plays it without downloading it all).
// H.264 and HEVC are copied, never compressed again; other video is encoded
// to H.264 only when o.Convert allows. The audio is copied when it is AAC or
// MP3 and becomes stereo AAC otherwise (light).
//
// A video bigger than o.MaxPart comes in parts cut by time, each a complete
// MP4 that plays alone, in the same single pass of ffmpeg.
//
// It is made to weigh little on the server: ffmpeg runs with the lowest CPU
// priority, only remuxes in the normal case and reads the source once.
//
// The parts come from Next, in order; when it ends, Finish says whether the
// video is whole. Close frees everything, at any time.
func (t *Transcoder) OpenArchive(ctx context.Context, src string, o ArchiveOptions) (*Archive, error) {
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
	probe, err := t.probe(ctx, src)
	if err != nil {
		return nil, err
	}
	var video *ProbeStream
	audioCopy := false
	for i := range probe.Streams {
		s := &probe.Streams[i]
		if s.Type == "video" && video == nil && s.Codec != "mjpeg" && s.Codec != "png" {
			video = s
		}
		if s.Type == "audio" && !audioCopy && (s.Codec == "aac" || s.Codec == "mp3") {
			audioCopy = true
		}
	}
	if video == nil {
		return nil, errors.New("a fonte não tem faixa de vídeo")
	}
	codec := []string{}
	switch video.Codec {
	case "h264":
		codec = append(codec, "-c:v", "copy")
	case "hevc":
		codec = append(codec, "-c:v", "copy", "-tag:v", "hvc1")
	default:
		if !o.Convert {
			return nil, fmt.Errorf("%w (vídeo em %s): escolha outra fonte ou ligue \"Converter outros formatos\" na aba Telegram", ErrNeedsConvert, strings.ToUpper(video.Codec))
		}
		codec = append(codec, "-c:v", "libx264", "-preset", "veryfast", "-crf", "22", "-pix_fmt", "yuv420p", "-threads", "1")
	}
	if audioCopy {
		codec = append(codec, "-c:a", "copy")
	} else {
		codec = append(codec, "-c:a", "aac", "-b:a", "192k", "-ac", "2")
	}
	// The MP4 is about the size of the source.
	est := int64(probe.Duration * float64(probe.BitRate) / 8)
	n := partsFor(est, o.MaxPart)
	for range o.Try {
		n = max(n+1, n*3/2)
	}
	if probe.Duration <= 0 {
		n = 1 // no telling where to cut
	}
	a := &Archive{Width: video.Width, Height: video.Height, Duration: probe.Duration, Size: est, Count: n,
		t: t, src: u, maxPart: o.MaxPart, every: probe.Duration / float64(n), done: make(chan struct{})}
	a.ctx, a.cancel = context.WithCancel(ctx)
	if err := a.start(codec, indexRoom(a.every, probe.frameRate, probe.sampleRate)); err != nil {
		a.cancel()
		a.free()
		return nil, err
	}
	return a, nil
}

// indexRoom is the room left at the start of an MP4 of about seconds for its
// index: at most some 44 bytes for each video frame and 32 for each audio
// frame. Generous: what is left over is padding, but too little is an error.
func indexRoom(seconds, frameRate, sampleRate float64) int64 {
	if frameRate <= 0 || frameRate > 240 {
		frameRate = 60
	}
	if seconds <= 0 {
		seconds = 4 * 3600
	}
	audio := max(sampleRate, 48000) / 1000 // AAC and MP3 frames have 1024 samples or more
	return int64((seconds*1.2+30)*(frameRate*44+audio*32)) + 64<<10
}

// start runs ffmpeg writing the parts to files in memory.
func (a *Archive) start(codec []string, room int64) error {
	args := append([]string{"-hide_banner", "-loglevel", "error", "-nostdin", "-y"}, reconnect...)
	args = append(args, "-i", a.src, "-map", "0:v:0", "-map", "0:a:0?", "-sn", "-dn", "-map_metadata", "-1", "-map_chapters", "-1")
	args = append(args, codec...)

	files := 1
	if a.Count > 1 {
		files = a.Count + archiveSlack
	}
	var extra []*os.File
	for i := range files {
		// 64 KB more: the boxes around the index.
		f, err := ramfile.New(fmt.Sprintf("vision-parte-%d", i+1), room+64<<10)
		if err != nil {
			return err
		}
		a.parts = append(a.parts, &ArchivePart{File: f, thumb: make(chan []byte, 1)})
		extra = append(extra, f.OS())
	}
	// The files are descriptors 3, 4, 5… of ffmpeg.
	moov := "moov_size=" + strconv.FormatInt(room, 10)
	var ended *os.File // ffmpeg writes a line here as each part ends
	if a.Count > 1 {
		r, w, err := os.Pipe()
		if err != nil {
			return err
		}
		ended = r
		extra = append(extra, w)
		cuts := make([]string, 0, a.Count-1)
		for i := 1; i < a.Count; i++ {
			cuts = append(cuts, strconv.FormatFloat(a.every*float64(i), 'f', 3, 64))
		}
		// Each part starts on a keyframe, so it plays alone.
		args = append(args, "-f", "segment", "-segment_times", strings.Join(cuts, ","), "-reset_timestamps", "1",
			"-segment_format", "mp4", "-segment_format_options", moov, "-segment_start_number", "3",
			"-segment_list_type", "flat", "-segment_list", fmt.Sprintf("pipe:%d", 3+files), "/proc/self/fd/%d")
	} else {
		args = append(args, "-moov_size", strconv.FormatInt(room, 10), "-f", "mp4", "/proc/self/fd/3")
	}

	var stderr strings.Builder
	cmd := lowPriority(a.ctx, a.t.ffmpeg, args...)
	cmd.Stderr = &limitedWriter{w: &stderr, n: 4096}
	cmd.ExtraFiles = extra
	err := cmd.Start()
	if ended != nil {
		_ = extra[files].Close()
	}
	if err != nil {
		if ended != nil {
			_ = ended.Close()
		}
		return fmt.Errorf("ffmpeg: %w", err)
	}
	go func() {
		var finished sync.WaitGroup
		if ended != nil {
			finished.Go(func() {
				defer ended.Close()
				for sc, i := bufio.NewScanner(ended), 0; sc.Scan() && i < files; i++ {
					a.finish(i, nil)
				}
			})
		}
		stop := make(chan struct{})
		finished.Go(func() { a.watch(cmd.Process, stop) })
		finishedList := make(chan struct{})
		go func() { finished.Wait(); close(finishedList) }()
		err := cmd.Wait()
		close(stop)
		<-finishedList
		if err != nil {
			err = fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
			if a.ctx.Err() != nil {
				err = a.ctx.Err()
			}
			a.fail(err)
		}
		err = a.failed()
		for i := range a.parts {
			a.finish(i, err)
		}
		close(a.done)
	}()
	return nil
}

// watch pauses ffmpeg while too much waits to be sent, and stops it when a
// part passes the limit.
func (a *Archive) watch(p *os.Process, stop <-chan struct{}) {
	tick := time.NewTicker(25 * time.Millisecond)
	defer tick.Stop()
	paused := false
	for {
		select {
		case <-stop:
			return
		case <-tick.C:
		}
		var waiting int64
		for i, part := range a.parts {
			size := part.File.Size()
			if size == 0 {
				break
			}
			if i >= a.started {
				a.started = i + 1
				go a.takeThumb(i)
			}
			if a.maxPart > 0 && size > a.maxPart {
				a.finish(i, nil)
				return
			}
			waiting += part.File.Waiting()
		}
		switch {
		case !paused && waiting > archiveAhead:
			paused = pauseProcess(p, true)
		case paused && waiting < archiveAhead/2:
			pauseProcess(p, false)
			paused = false
		}
	}
}

// finish ends the file of a part: it is complete, unless err or its size say
// otherwise.
func (a *Archive) finish(i int, err error) {
	f := a.parts[i].File
	if err == nil && a.maxPart > 0 && f.Size() > a.maxPart {
		err = ErrPartTooBig
		a.fail(err)
		a.cancel()
	}
	f.Finish(err)
}

// fail keeps the first thing that went wrong.
func (a *Archive) fail(err error) {
	a.mu.Lock()
	defer a.mu.Unlock()
	if a.err == nil {
		a.err = err
	}
}

func (a *Archive) failed() error {
	a.mu.Lock()
	defer a.mu.Unlock()
	return a.err
}

// Next returns the next part as soon as ffmpeg starts writing it, or io.EOF
// after the last one.
func (a *Archive) Next(ctx context.Context) (*ArchivePart, error) {
	if a.next >= len(a.parts) {
		return nil, io.EOF
	}
	p := a.parts[a.next]
	have, _, err := p.File.Wait(ctx, 1)
	if err != nil {
		return nil, err
	}
	if have == 0 {
		return nil, io.EOF
	}
	a.next++
	return p, nil
}

// Finish checks the video once every part was read: nothing incomplete stays
// in the channel. With more than one part it returns them joined as one MP4.
func (a *Archive) Finish(ctx context.Context) (*mp4join.Layout, error) {
	select {
	case <-a.done:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	if err := a.failed(); err != nil {
		return nil, err
	}
	var made []mp4join.Part
	for _, p := range a.parts[:a.next] {
		made = append(made, mp4join.Part{R: p.File, Size: p.File.Size()})
	}
	if len(made) == 0 {
		return nil, errors.New("ffmpeg não gerou nenhum vídeo")
	}
	var joined *mp4join.Layout
	var got float64
	var err error
	if len(made) > 1 {
		if joined, err = mp4join.Join(made); err != nil {
			return nil, fmt.Errorf("as partes do vídeo não se juntam: %w", err)
		}
		got = joined.Duration
	} else if got, err = mp4join.Duration(made[0]); err != nil {
		return nil, err
	}
	if want := a.Duration; want > 0 && got < want-max(2, want*0.01) {
		return nil, fmt.Errorf("%w (%.0f de %.0f s)", ErrCut, got, want)
	}
	return joined, nil
}

// Close stops ffmpeg and frees the memory.
func (a *Archive) Close() {
	a.cancel()
	<-a.done
	a.free()
}

func (a *Archive) free() {
	for _, p := range a.parts {
		_ = p.File.Close()
	}
}

// partsFor is how many parts a video of about est bytes needs.
func partsFor(est, maxPart int64) int {
	if est <= 0 || maxPart <= 0 || float64(est) <= float64(maxPart)*0.95 {
		return 1
	}
	return int(math.Ceil(float64(est) / (float64(maxPart) * partFill)))
}

// takeThumb grabs a frame at about 10% of a part, from the source (what was
// made of the part is already on its way).
func (a *Archive) takeThumb(i int) {
	at := a.every * float64(i)
	if a.every > 30 {
		at += a.every * 0.1
	}
	scale := "scale=320:-2"
	if a.Height > a.Width {
		scale = "scale=-2:320"
	}
	args := append([]string{"-hide_banner", "-loglevel", "error", "-nostdin"}, reconnect...)
	args = append(args, "-ss", strconv.FormatFloat(at, 'f', 2, 64), "-i", a.src, "-frames:v", "1", "-vf", scale, "-q:v", "5", "-c:v", "mjpeg", "-f", "image2pipe", "pipe:1")
	ctx, cancel := context.WithTimeout(a.ctx, time.Minute)
	defer cancel()
	b, err := lowPriority(ctx, a.t.ffmpeg, args...).Output()
	if err != nil || !bytes.HasPrefix(b, []byte{0xff, 0xd8}) || len(b) >= 200_000 {
		b = nil
	}
	a.parts[i].thumb <- b
}

func lastLine(s string, err error) string {
	lines := strings.Split(strings.TrimSpace(s), "\n")
	if l := strings.TrimSpace(lines[len(lines)-1]); l != "" {
		if len(l) > 300 {
			l = l[:300]
		}
		return l
	}
	return err.Error()
}

// HLSActive counts the running HLS sessions.
func (t *Transcoder) HLSActive() int {
	t.hls.mu.Lock()
	defer t.hls.mu.Unlock()
	return len(t.hls.sessions)
}
