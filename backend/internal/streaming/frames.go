package streaming

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"os/exec"
	"sort"
	"strconv"
	"strings"
	"time"
)

// A imagem do filme em cada ponto, para a caixinha sobre a barra de tempo da TV.
//
// A TV tem um decodificador de vídeo só, e o filme está usando: quem tira a
// imagem é o servidor. O índice do arquivo diz onde está cada quadro-chave, então
// ele lê só aquele quadro (uns 200 KB, seja qual for o tamanho do filme), põe num
// arquivo Matroska de um quadro só e o ffmpeg devolve um JPEG pequeno: uns 80 ms
// de processador. Nada passa pelo disco: os JPEGs ficam na memória por meia hora.

const (
	// The size of the picture, the same as the box on the TV.
	frameWidth, frameHeight = 448, 252

	framesKept   = 1200 // 8 to 15 KB each
	framesTTL    = 30 * time.Minute
	framesAtOnce = 2        // pictures being decoded, for everybody
	frameMax     = 16 << 20 // bytes of a keyframe
	frameGuess   = 256 << 10
	frameTimeout = 25 * time.Second
)

// ErrNoFrame means there is no picture of the video at that point: the file
// has no index (or it does not tell where the frames are), or the picture is
// not at hand and only one that is was asked for.
var ErrNoFrame = errors.New("no picture of this point of the video")

// Frame returns a small JPEG of the keyframe closest to at (seconds). With
// near, only when it costs little: a torrent is not asked for a piece it does
// not have in memory.
func (t *Transcoder) Frame(ctx context.Context, src string, at float64, near bool) ([]byte, error) {
	x, err := t.videoIndex(ctx, src)
	if err != nil {
		return nil, err
	}
	i := x.closest(at)
	if i < 0 || x.track == nil {
		return nil, ErrNoFrame
	}
	key := probeKey(src) + "#" + strconv.Itoa(i)
	if b, ok := t.frames.Get(key); ok {
		return b, nil
	}
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
	ctx, cancel := context.WithTimeout(ctx, frameTimeout)
	defer cancel()
	how := "1"
	if near {
		how = previewNear
	}
	block, err := x.block(&window{ctx: ctx, url: withParam(u, "preview", how)}, i)
	if err != nil {
		return nil, err
	}
	select {
	case t.frameSlots <- struct{}{}:
		defer func() { <-t.frameSlots }()
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	b, err := t.decodeFrame(ctx, x, aloneFile(x.track, block))
	if err != nil {
		return nil, err
	}
	t.frames.Set(key, b, framesTTL)
	return b, nil
}

// closest is the keyframe nearest to at (-1: they can't be read).
func (x *videoIndex) closest(at float64) int {
	n := len(x.frames)
	if n == 0 || math.IsNaN(at) {
		return -1
	}
	i := sort.SearchFloat64s(x.times, at)
	if i == n || i > 0 && at-x.times[i-1] <= x.times[i]-at {
		i--
	}
	return i
}

// aloneFile is a Matroska file with one frame. All the decoders of ffmpeg open
// it the same way, whatever the video came in.
func aloneFile(track, block []byte) []byte {
	return append(ebml(0x1A45DFA3, ebml(0x4282, []byte("matroska")), ebmlUint(0x4287, 4), ebmlUint(0x4285, 2)),
		ebml(mkvSegment, ebml(mkvInfo, ebmlUint(0x2AD7B1, 1_000_000)), ebml(mkvTracks, track),
			ebml(mkvCluster, ebmlUint(mkvTimestamp, 0), block))...)
}

// block reads a keyframe, as a block of a Matroska file.
func (x *videoIndex) block(w *window, i int) ([]byte, error) {
	f := x.frames[i]
	if f.size > 0 { // MP4
		if f.size > frameMax {
			return nil, ErrNoFrame
		}
		b, err := w.at(f.off, f.size, f.size)
		if err != nil {
			return nil, err
		}
		return ebml(mkvSimpleBlock, []byte{0x81, 0, 0, 0x80}, b), nil // track 1, a keyframe
	}
	if f.off < 0 {
		return nil, ErrNoFrame
	}
	id, data, _, err := w.element(f.off)
	if err != nil {
		return nil, err
	}
	if id != mkvCluster {
		return nil, ErrNoFrame // a damaged index
	}
	if f.rel >= 0 {
		id, off, size, err := w.element(data + f.rel)
		if err != nil {
			return nil, err
		}
		if id != mkvSimpleBlock && id != mkvBlockGroup || size > frameMax {
			return nil, ErrNoFrame
		}
		b, err := w.at(off, size, size)
		if err != nil {
			return nil, err
		}
		return ebml(id, b), nil
	}
	// The index tells only the cluster: the first keyframe of the video in it.
	track := mkvNumber(x.track)
	for at, n := data, 0; n < 4000 && at-data < frameMax; n++ {
		id, off, size, err := w.element(at)
		if err != nil {
			return nil, err
		}
		if id == mkvCluster || size > frameMax {
			break
		}
		if id == mkvSimpleBlock || id == mkvBlockGroup {
			b, err := w.at(off, size, size)
			if err != nil {
				return nil, err
			}
			if mkvIsKeyframe(id, b, track) {
				return ebml(id, b), nil
			}
		}
		at = off + size
	}
	return nil, ErrNoFrame
}

// mkvNumber is the number of the track of an entry.
func mkvNumber(entry []byte) (n uint64) {
	mkvEach(entry, func(_ uint64, entry []byte) {
		mkvEach(entry, func(id uint64, v []byte) {
			if id == 0xD7 {
				n = mkvUint(v)
			}
		})
	})
	return n
}

// mkvIsKeyframe tells whether a block (or a group with one) is a keyframe of
// the track.
func mkvIsKeyframe(id uint64, b []byte, track uint64) bool {
	alone := true // a group that refers to no other frame
	block := b
	if id == mkvBlockGroup {
		block = nil
		mkvEach(b, func(id uint64, v []byte) {
			switch id {
			case mkvBlock:
				block = v
			case mkvReference:
				alone = false
			}
		})
	}
	of, n := mkvVint(block, false)
	if n == 0 || len(block) < n+3 || of != track {
		return false
	}
	if id == mkvSimpleBlock {
		alone = block[n+2]&0x80 != 0
	}
	return alone
}

// window reads parts of a file over HTTP, asking for as little as it can.
type window struct {
	ctx context.Context
	url string
	off int64
	b   []byte
}

// at returns n bytes from off, asking for ahead bytes when a new part of the
// file has to be read. Near the end of the file there may be fewer to read.
func (w *window) at(off, n, ahead int64) ([]byte, error) {
	end := w.off + int64(len(w.b))
	if len(w.b) == 0 || off < w.off || off > end {
		b, err := w.get(off, max(n, ahead))
		if err != nil {
			return nil, err
		}
		w.off, w.b = off, b
	} else if off+n > end {
		b, err := w.get(end, off+n-end)
		if err != nil {
			return nil, err
		}
		w.b = append(w.b, b...)
	}
	if off+n > w.off+int64(len(w.b)) {
		return nil, io.ErrUnexpectedEOF
	}
	return w.b[off-w.off:][:n], nil
}

func (w *window) get(off, n int64) ([]byte, error) {
	req, err := http.NewRequestWithContext(w.ctx, http.MethodGet, w.url, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-%d", off, off+n-1))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusPartialContent:
	case http.StatusConflict: // see previewNear
		return nil, ErrNoFrame
	default:
		return nil, fmt.Errorf("source answered %d", resp.StatusCode)
	}
	return io.ReadAll(io.LimitReader(resp.Body, n))
}

// element reads the head of a Matroska element.
func (w *window) element(at int64) (id uint64, data, size int64, err error) {
	h, err := w.at(at, 12, frameGuess)
	if err != nil {
		return 0, 0, 0, err
	}
	id, a := mkvVint(h, true)
	s, b := mkvVint(h[a:], false)
	if a == 0 || b == 0 {
		return 0, 0, 0, ErrNoFrame
	}
	return id, at + int64(a+b), int64(min(s, math.MaxInt64/2)), nil
}

// decodeFrame turns a file of one frame into a JPEG.
func (t *Transcoder) decodeFrame(ctx context.Context, x *videoIndex, file []byte) ([]byte, error) {
	run := func(tool string, args ...string) ([]byte, error) {
		cmd := lowPriority(ctx, tool, args...)
		cmd.Stdin = bytes.NewReader(file)
		var stderr bytes.Buffer
		cmd.Stderr = &stderr
		out, err := cmd.Output()
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		if err != nil {
			return nil, fmt.Errorf("ffmpeg: %s", lastLine(stderr.String(), err))
		}
		return out, nil
	}
	x.lookMu.Lock()
	if x.look == "" {
		// Films in HDR look grey when their colours are taken for ordinary ones.
		out, err := run(t.ffprobe, "-v", "error", "-f", "matroska", "-select_streams", "v:0", "-show_entries", "stream=color_transfer", "-of", "default=nw=1:nk=1", "pipe:0")
		if err != nil {
			x.lookMu.Unlock()
			return nil, err
		}
		x.look = t.frameFilter(strings.TrimSpace(string(out)))
	}
	look := x.look
	x.lookMu.Unlock()
	out, err := run(t.ffmpeg, "-hide_banner", "-loglevel", "error", "-threads", "1", "-flags", "+output_corrupt", "-probesize", "32", "-analyzeduration", "0",
		"-f", "matroska", "-i", "pipe:0", "-frames:v", "1", "-filter_threads", "1", "-vf", look, "-c:v", "mjpeg", "-q:v", "5", "-threads", "1", "-f", "image2pipe", "pipe:1")
	if err != nil {
		return nil, err
	}
	if !bytes.HasPrefix(out, []byte{0xff, 0xd8}) {
		return nil, errors.New("ffmpeg gave no picture")
	}
	return out, nil
}

// frameFilter makes the small picture: it fills the box (a wide film loses the
// sides, one narrower than 16:9 gets black ones) in ordinary colours.
func (t *Transcoder) frameFilter(transfer string) string {
	size := fmt.Sprintf("scale=w='ceil(iw*sar*%[2]d/ih/2)*2':h=%[2]d:flags=area,setsar=1,crop=w='min(iw,%[1]d)':h=%[2]d", frameWidth, frameHeight)
	if transfer == "smpte2084" || transfer == "arib-std-b67" {
		t.toneOnce.Do(func() {
			out, _ := exec.Command(t.ffmpeg, "-hide_banner", "-filters").Output()
			t.toneMaps = bytes.Contains(out, []byte(" zscale ")) && bytes.Contains(out, []byte(" tonemap "))
		})
		if t.toneMaps {
			// Said again: a file may not tell all of it, and zscale needs it all.
			size += ",setparams=color_primaries=bt2020:color_trc=" + transfer + ":colorspace=bt2020nc" +
				",zscale=t=linear:npl=203,format=gbrpf32le,zscale=p=bt709,tonemap=mobius:desat=0,zscale=t=bt709:m=bt709:r=tv"
		} else {
			size += ",eq=gamma=1.3:contrast=1.3:saturation=1.7"
		}
	}
	return size + fmt.Sprintf(",pad=%d:%d:(ow-iw)/2:0:black,format=yuvj420p", frameWidth, frameHeight)
}

// inMemory tells whether the bytes a Range header asks for are all in memory.
func inMemory(rangeHeader string, offset, pieceLength int64, have func(piece int) bool) bool {
	var from, to int64
	if n, err := fmt.Sscanf(rangeHeader, "bytes=%d-%d", &from, &to); n != 2 || err != nil || from < 0 || to < from {
		return false
	}
	for p := (offset + from) / pieceLength; p <= (offset+to)/pieceLength; p++ {
		if !have(int(p)) {
			return false
		}
	}
	return true
}
