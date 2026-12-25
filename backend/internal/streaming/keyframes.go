package streaming

import (
	"bytes"
	"context"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
	"net/http"
	"sync"
	"time"
)

// Onde estão os quadros-chave de um vídeo, lidos do índice do arquivo (as
// tabelas do MP4, os Cues do Matroska), sem baixar o vídeo. A miniatura da barra
// de tempo vai direto neles: pular para o meio de um grupo de quadros obriga o
// navegador a baixar e decodificar tudo desde o quadro-chave anterior. Na TV,
// quem tira a imagem de cada um é o servidor (frames.go).

const (
	keyframesTTL     = 6 * time.Hour
	keyframesFilms   = 60 // indexes kept: some 100 KB for a long film
	keyframesTimeout = 40 * time.Second
	keyframesSpacing = 2.0       // seconds: closer ones are left out
	indexBlock       = 256 << 10 // bytes read at a time
	indexSkip        = 4         // blocks read for nothing rather than asking again
	indexMaxRead     = 48 << 20  // of a file, at most
	indexMaxTable    = 16 << 20  // one table, at most
)

var errNoIndex = errors.New("no keyframe index in this file")

// videoIndex is what the index of a file tells about its video: where the
// keyframes are, and what a decoder needs to open one of them by itself.
type videoIndex struct {
	times  []float64  // seconds, in order
	frames []keyframe // where each one is (nil: only the times are known)
	track  []byte     // the video track as Matroska describes it (nil: unknown)

	lookMu sync.Mutex
	look   string // the ffmpeg filter that fits its colours (see Transcoder.frameFilter)
}

// keyframe is where a frame is in the file.
type keyframe struct {
	off  int64 // MP4: its first byte. Matroska: the cluster it is in
	size int64 // MP4: its bytes. Matroska: 0, the block tells
	rel  int64 // Matroska: where the block is in the cluster (-1: not told)
}

// Keyframes lists the times (seconds) of the keyframes of a Vision stream
// path, at least keyframesSpacing apart, and tells whether there are pictures
// of them (see Frame).
func (t *Transcoder) Keyframes(ctx context.Context, src string) (times []float64, pictures bool, err error) {
	x, err := t.videoIndex(ctx, src)
	if err != nil {
		return nil, false, err
	}
	return x.times, x.track != nil && len(x.frames) > 0, nil
}

// videoIndex reads the index of a Vision stream path (an empty one when the
// file has none). Concurrent calls share one reading.
func (t *Transcoder) videoIndex(ctx context.Context, src string) (*videoIndex, error) {
	u, err := t.sourceURL(src)
	if err != nil {
		return nil, err
	}
	key := probeKey(src)
	if v, ok := t.keyframes.Get(key); ok {
		return v, nil
	}
	ch := t.keyframesRun.DoChan(key, func() (any, error) {
		rctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), keyframesTimeout)
		defer cancel()
		file := &httpRanges{ctx: rctx, url: withParam(u, "preview", "1"), blocks: map[int64][]byte{}}
		defer file.close()
		x, err := readIndex(file)
		if err != nil && !errors.Is(err, errNoIndex) {
			return nil, err // may work next time
		}
		if x == nil {
			x = &videoIndex{}
		}
		x.space(keyframesSpacing)
		t.keyframes.Set(key, x, keyframesTTL)
		return x, nil
	})
	select {
	case r := <-ch:
		if r.Err != nil {
			return nil, r.Err
		}
		return r.Val.(*videoIndex), nil
	case <-ctx.Done():
		return nil, ctx.Err()
	}
}

// space leaves out the keyframes that are too close to the one before.
func (x *videoIndex) space(gap float64) {
	whole := len(x.frames) == len(x.times)
	times, frames := make([]float64, 0, len(x.times)), make([]keyframe, 0, len(x.frames))
	for i, v := range x.times {
		if v < 0 || math.IsNaN(v) || (len(times) > 0 && v < times[len(times)-1]+gap) {
			continue
		}
		times = append(times, math.Round(v*1000)/1000)
		if whole {
			frames = append(frames, x.frames[i])
		}
	}
	x.times, x.frames = times, frames
	if !whole {
		x.frames = nil
	}
}

// httpRanges reads a file by pieces with HTTP ranges. Pieces in a row come from
// the same answer: each new request waits for the source all over again.
type httpRanges struct {
	ctx    context.Context
	url    string
	blocks map[int64][]byte
	read   int64
	body   io.ReadCloser // the answer being read (nil: none)
	next   int64         // the block that comes now in it
}

func (h *httpRanges) close() {
	if h.body != nil {
		_ = h.body.Close()
		h.body = nil
	}
}

// open asks for the file from block n on; who reads it stops when it has enough.
func (h *httpRanges) open(n int64) error {
	h.close()
	req, err := http.NewRequestWithContext(h.ctx, http.MethodGet, h.url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Range", fmt.Sprintf("bytes=%d-", n*indexBlock))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return err
	}
	if resp.StatusCode == http.StatusPartialContent || (resp.StatusCode == http.StatusOK && n == 0) {
		h.body, h.next = resp.Body, n
		return nil
	}
	_ = resp.Body.Close()
	switch resp.StatusCode {
	case http.StatusRequestedRangeNotSatisfiable:
		return io.EOF
	case http.StatusOK: // ignores ranges: the film would come from the start
		return errNoIndex
	}
	return fmt.Errorf("source answered %d", resp.StatusCode)
}

func (h *httpRanges) block(n int64) ([]byte, error) {
	if b, ok := h.blocks[n]; ok {
		return b, nil
	}
	if n < 0 {
		return nil, io.EOF // a damaged index points outside the file
	}
	if h.body == nil || n < h.next || n > h.next+indexSkip {
		if err := h.open(n); err != nil {
			return nil, err
		}
	}
	for {
		if h.read >= indexMaxRead {
			return nil, errNoIndex
		}
		b, err := io.ReadAll(io.LimitReader(h.body, indexBlock))
		if err != nil {
			h.close()
			return nil, err
		}
		at := h.next
		h.next++
		h.read += int64(len(b))
		h.blocks[at] = b
		if len(b) < indexBlock { // the end of the file
			h.close()
			if at < n {
				return nil, io.EOF
			}
		}
		if at == n {
			return b, nil
		}
	}
}

// ReadAt implements io.ReaderAt.
func (h *httpRanges) ReadAt(p []byte, off int64) (int, error) {
	done := 0
	for done < len(p) {
		at := off + int64(done)
		b, err := h.block(at / indexBlock)
		if err != nil {
			return done, err
		}
		in := at % indexBlock
		if in >= int64(len(b)) {
			return done, io.EOF
		}
		done += copy(p[done:], b[in:])
	}
	return done, nil
}

func readIndex(r io.ReaderAt) (*videoIndex, error) {
	var head [12]byte
	if _, err := r.ReadAt(head[:], 0); err != nil {
		return nil, err
	}
	if binary.BigEndian.Uint32(head[:]) == 0x1A45DFA3 {
		return mkvIndex(r)
	}
	if string(head[4:8]) == "ftyp" {
		return mp4Index(r)
	}
	return nil, errNoIndex
}

// table reads a whole table of the index into memory.
func table(r io.ReaderAt, off, size int64) ([]byte, error) {
	if size < 0 || size > indexMaxTable {
		return nil, errNoIndex
	}
	b := make([]byte, size)
	_, err := r.ReadAt(b, off)
	return b, err
}

// MP4 -------------------------------------------------------------------------

// mp4Box is where the content of a box is.
type mp4Box struct {
	typ       string
	off, size int64
}

// mp4Boxes walks the boxes between off and end (end < 0: up to the end of the
// file), reading only their headers; visit returns false to stop.
func mp4Boxes(r io.ReaderAt, off, end int64, visit func(mp4Box) (bool, error)) error {
	for n := 0; (end < 0 || off+8 <= end) && n < 10_000; n++ {
		var h [16]byte
		if _, err := r.ReadAt(h[:8], off); err != nil {
			if errors.Is(err, io.EOF) {
				return nil
			}
			return err
		}
		size, head := int64(binary.BigEndian.Uint32(h[:4])), int64(8)
		if size == 1 {
			if _, err := r.ReadAt(h[8:], off+8); err != nil {
				return err
			}
			size, head = int64(binary.BigEndian.Uint64(h[8:])), 16
		}
		if size == 0 && end >= 0 {
			size = end - off
		}
		if size < head || off+size < off || (end >= 0 && off+size > end) {
			return nil // the last one goes to the end of the file, or garbage
		}
		if more, err := visit(mp4Box{string(h[4:8]), off + head, size - head}); err != nil || !more {
			return err
		}
		off += size
	}
	return nil
}

func mp4Index(r io.ReaderAt) (*videoIndex, error) {
	var x *videoIndex
	var scale uint32 // of the whole file: ticks per second
	err := mp4Boxes(r, 0, -1, func(b mp4Box) (bool, error) {
		if b.typ != "moov" {
			return true, nil
		}
		return false, mp4Boxes(r, b.off, b.off+b.size, func(b mp4Box) (bool, error) {
			var err error
			switch b.typ {
			case "mvhd":
				var h []byte
				if h, err = table(r, b.off, min(b.size, 32)); err == nil {
					scale = timescale(h)
				}
			case "trak":
				x, err = mp4Track(r, b, scale)
			}
			return x == nil, err
		})
	})
	if err == nil && x == nil {
		err = errNoIndex
	}
	return x, err
}

// timescale of an mvhd or mdhd box.
func timescale(b []byte) uint32 {
	switch {
	case len(b) >= 24 && b[0] == 1:
		return binary.BigEndian.Uint32(b[20:])
	case len(b) >= 16 && b[0] == 0:
		return binary.BigEndian.Uint32(b[12:])
	}
	return 0
}

// mp4Track lists the keyframes of a video track (nil: another kind).
func mp4Track(r io.ReaderAt, trak mp4Box, movieScale uint32) (*videoIndex, error) {
	found := map[string]mp4Box{}
	done := false // not a video: the rest of the track does not matter
	var walk func(b mp4Box) error
	walk = func(b mp4Box) error {
		return mp4Boxes(r, b.off, b.off+b.size, func(b mp4Box) (bool, error) {
			var err error
			switch b.typ {
			case "mdia", "minf", "stbl", "edts":
				err = walk(b)
			case "hdlr", "mdhd", "stts", "stss", "ctts", "elst", "stsd", "stsz", "stsc", "stco", "co64":
				if _, dup := found[b.typ]; dup {
					break
				}
				found[b.typ] = b
				if b.typ == "hdlr" {
					var h []byte
					h, err = table(r, b.off, min(b.size, 12))
					done = len(h) < 12 || string(h[8:12]) != "vide"
				}
			}
			return !done, err
		})
	}
	if err := walk(trak); err != nil {
		return nil, err
	}
	load := func(typ string, limit int64) ([]byte, error) {
		b, ok := found[typ]
		if !ok {
			return nil, nil
		}
		if limit > 0 {
			b.size = min(b.size, limit)
		}
		return table(r, b.off, b.size)
	}
	if h, err := load("hdlr", 12); err != nil || len(h) < 12 || string(h[8:12]) != "vide" {
		return nil, err
	}
	mdhd, err := load("mdhd", 32)
	if err != nil {
		return nil, err
	}
	scale := timescale(mdhd)
	if scale == 0 {
		return nil, nil
	}
	stts, err := load("stts", 0)
	if err != nil {
		return nil, err
	}
	stss, err := load("stss", 0)
	if err != nil || len(stss) < 8 || len(stts) < 8 {
		return nil, err // no table: every frame is a keyframe
	}
	// The pictures are shown later than they are decoded (B-frames), and the
	// edit list usually takes that delay back.
	var shift int64
	if b, err := load("ctts", 16); err != nil {
		return nil, err
	} else if len(b) == 16 && binary.BigEndian.Uint32(b[4:]) > 0 {
		shift = int64(int32(binary.BigEndian.Uint32(b[12:])))
	}
	at0 := float64(0) // seconds before the first picture (an empty edit)
	if b, err := load("elst", 48); err != nil {
		return nil, err
	} else if len(b) >= 8 {
		entry := 12
		if b[0] == 1 {
			entry = 20
		}
		for n, b := min(2, int(binary.BigEndian.Uint32(b[4:]))), b[8:]; n > 0 && len(b) >= entry; n, b = n-1, b[entry:] {
			length, media := uint64(binary.BigEndian.Uint32(b)), int64(int32(binary.BigEndian.Uint32(b[4:])))
			if entry == 20 {
				length, media = binary.BigEndian.Uint64(b), int64(binary.BigEndian.Uint64(b[8:]))
			}
			if media >= 0 {
				shift -= media
				break
			}
			if movieScale > 0 {
				at0 += float64(length) / float64(movieScale)
			}
		}
	}
	x := &videoIndex{}
	var samples []uint64
	runs, keys := stts[8:], stss[8:]
	keys = keys[:min(len(keys)/4, int(binary.BigEndian.Uint32(stss[4:])))*4]
	var sample, at uint64 = 1, 0 // the first sample of the run and its time
	for ; len(runs) >= 8 && len(keys) >= 4; runs = runs[8:] {
		n, delta := uint64(binary.BigEndian.Uint32(runs)), uint64(binary.BigEndian.Uint32(runs[4:]))
		for len(keys) >= 4 {
			k := uint64(binary.BigEndian.Uint32(keys))
			if k >= sample+n {
				break
			}
			if k >= sample {
				x.times = append(x.times, max(0, at0+float64(int64(at+(k-sample)*delta)+shift)/float64(scale)))
				samples = append(samples, k)
			}
			keys = keys[4:]
		}
		sample += n
		at += n * delta
	}
	if len(x.times) == 0 {
		return nil, nil
	}
	// Where they are. Without this the times are still good.
	var tables [4][]byte
	for i, typ := range []string{"stsz", "stsc", "stco", "stsd"} {
		if tables[i], err = load(typ, 0); err != nil {
			return nil, err
		}
	}
	wide := tables[2] == nil
	if wide {
		if tables[2], err = load("co64", 0); err != nil {
			return nil, err
		}
	}
	x.frames = mp4Frames(samples, tables[0], tables[1], tables[2], wide)
	x.track = mp4Description(tables[3])
	return x, nil
}

// mp4Frames tells where the samples (numbered from 1, in order) are (nil:
// the tables do not say).
func mp4Frames(samples []uint64, stsz, stsc, chunks []byte, wide bool) []keyframe {
	if len(stsz) < 12 || len(stsc) < 20 || len(chunks) < 8 {
		return nil
	}
	fixed, count, sizes := int64(binary.BigEndian.Uint32(stsz[4:])), uint64(binary.BigEndian.Uint32(stsz[8:])), stsz[12:]
	if fixed == 0 {
		count = min(count, uint64(len(sizes)/4))
	}
	size := func(n uint64) int64 {
		if fixed > 0 {
			return fixed
		}
		return int64(binary.BigEndian.Uint32(sizes[(n-1)*4:]))
	}
	runs, offs, each := stsc[8:], chunks[8:], uint64(4)
	if wide {
		each = 8
	}
	var out []keyframe
	first := uint64(1) // sample of the chunk
	for chunk := uint64(1); len(out) < len(samples) && chunk <= uint64(len(offs))/each; chunk++ {
		for len(runs) >= 24 && uint64(binary.BigEndian.Uint32(runs[12:])) <= chunk {
			runs = runs[12:]
		}
		per := uint64(binary.BigEndian.Uint32(runs[4:]))
		if per == 0 || first+per-1 > count {
			return nil
		}
		if samples[len(out)] < first+per {
			var off int64
			if at := offs[(chunk-1)*each:]; wide {
				off = int64(binary.BigEndian.Uint64(at))
			} else {
				off = int64(binary.BigEndian.Uint32(at))
			}
			for n := first; n < first+per && len(out) < len(samples); n++ {
				if n == samples[len(out)] {
					out = append(out, keyframe{off: off, size: size(n)})
				}
				off += size(n)
			}
		}
		first += per
	}
	if len(out) < len(samples) {
		return nil
	}
	return out
}

// mp4Description turns the sample description of a video track into the entry
// of a Matroska file (nil: not a format that can be told that way).
func mp4Description(stsd []byte) []byte {
	const entry, boxes = 8, 8 + 86 // where the first entry and the boxes in it start
	if len(stsd) < boxes {
		return nil
	}
	end := min(int64(len(stsd)), entry+int64(binary.BigEndian.Uint32(stsd[entry:])))
	codec, config := "", ""
	switch string(stsd[entry+4 : entry+8]) {
	case "avc1", "avc3":
		codec, config = "V_MPEG4/ISO/AVC", "avcC"
	case "hvc1", "hev1", "dvh1", "dvhe":
		codec, config = "V_MPEGH/ISO/HEVC", "hvcC"
	case "av01":
		codec, config = "V_AV1", "av1C"
	case "vp09":
		codec, config = "V_VP9", "vpcC"
	default:
		return nil
	}
	w, h := uint64(binary.BigEndian.Uint16(stsd[entry+32:])), uint64(binary.BigEndian.Uint16(stsd[entry+34:]))
	video := [][]byte{ebmlUint(0xB0, w), ebmlUint(0xBA, h)}
	var private []byte
	_ = mp4Boxes(bytes.NewReader(stsd[:max(end, boxes)]), boxes, max(end, boxes), func(b mp4Box) (bool, error) {
		data := stsd[b.off : b.off+b.size]
		switch b.typ {
		case config:
			private = data
		case "pasp": // pixels that are not square
			if len(data) >= 8 && binary.BigEndian.Uint32(data[4:]) > 0 {
				wide := w * uint64(binary.BigEndian.Uint32(data)) / uint64(binary.BigEndian.Uint32(data[4:]))
				video = append(video, ebmlUint(0x54B0, wide), ebmlUint(0x54BA, h))
			}
		case "colr":
			if len(data) >= 10 && string(data[:4]) == "nclx" {
				video = append(video, ebml(0x55B0, ebmlUint(0x55BB, uint64(binary.BigEndian.Uint16(data[4:]))),
					ebmlUint(0x55BA, uint64(binary.BigEndian.Uint16(data[6:]))), ebmlUint(0x55B1, uint64(binary.BigEndian.Uint16(data[8:])))))
			}
		}
		return true, nil
	})
	if w == 0 || h == 0 || private == nil {
		return nil
	}
	track := [][]byte{ebmlUint(0xD7, 1), ebmlUint(0x73C5, 1), ebmlUint(0x83, 1), ebml(0x86, []byte(codec)), ebml(0xE0, video...)}
	if codec != "V_VP9" {
		track = append(track, ebml(0x63A2, private))
	}
	return ebml(mkvTrackEntry, track...)
}

// Matroska / WebM --------------------------------------------------------------

const (
	mkvSegment  = 0x18538067
	mkvSeekHead = 0x114D9B74
	mkvInfo     = 0x1549A966
	mkvTracks   = 0x1654AE6B
	mkvCues     = 0x1C53BB6B
	mkvCluster  = 0x1F43B675

	mkvTrackEntry  = 0xAE
	mkvTimestamp   = 0xE7
	mkvSimpleBlock = 0xA3
	mkvBlockGroup  = 0xA0
	mkvBlock       = 0xA1
	mkvReference   = 0xFB
)

// ebml writes an element.
func ebml(id uint64, parts ...[]byte) []byte {
	var out []byte
	for shift := 24; shift >= 0; shift -= 8 {
		if b := byte(id >> shift); b != 0 || len(out) > 0 {
			out = append(out, b)
		}
	}
	n := 0
	for _, p := range parts {
		n += len(p)
	}
	out = binary.BigEndian.AppendUint64(out, 1<<56|uint64(n))
	for _, p := range parts {
		out = append(out, p...)
	}
	return out
}

func ebmlUint(id, v uint64) []byte { return ebml(id, binary.BigEndian.AppendUint64(nil, v)) }

// mkvVint reads an EBML variable size integer (id: keeps the length marker);
// n is 0 when b does not hold one.
func mkvVint(b []byte, id bool) (v uint64, n int) {
	if len(b) == 0 || b[0] == 0 {
		return 0, 0
	}
	n = 1
	for mask := byte(0x80); b[0]&mask == 0; mask >>= 1 {
		n++
	}
	if len(b) < n {
		return 0, 0
	}
	v = uint64(b[0])
	if !id {
		v &= 1<<(8-n) - 1
	}
	for _, c := range b[1:n] {
		v = v<<8 | uint64(c)
	}
	if !id && v == 1<<(7*n)-1 {
		v = math.MaxInt64 // unknown size
	}
	return v, n
}

func mkvUint(b []byte) (v uint64) {
	for _, c := range b[:min(len(b), 8)] {
		v = v<<8 | uint64(c)
	}
	return v
}

// mkvEach visits the elements inside b.
func mkvEach(b []byte, visit func(id uint64, data []byte)) {
	for len(b) > 0 {
		id, n := mkvVint(b, true)
		if n == 0 {
			return
		}
		size, m := mkvVint(b[n:], false)
		if m == 0 || size > uint64(len(b)-n-m) {
			return
		}
		visit(id, b[n+m:n+m+int(size)])
		b = b[n+m+int(size):]
	}
}

func mkvIndex(r io.ReaderAt) (*videoIndex, error) {
	element := func(off int64) (id uint64, data, size int64, err error) {
		var h [12]byte
		n, err := r.ReadAt(h[:], off)
		if n < 2 {
			return 0, 0, 0, err
		}
		id, a := mkvVint(h[:n], true)
		s, b := mkvVint(h[a:n], false)
		if a == 0 || b == 0 {
			return 0, 0, 0, errNoIndex
		}
		return id, off + int64(a+b), int64(s), nil
	}
	_, off, size, err := element(0) // the EBML header
	if err != nil {
		return nil, err
	}
	id, start, _, err := element(off + size)
	if err != nil {
		return nil, err
	}
	if id != mkvSegment {
		return nil, errNoIndex
	}
	where := map[uint64]int64{} // from the SeekHead: element -> offset
	parts := map[uint64][]byte{}
	for at, n := start, 0; n < 64; n++ {
		id, off, size, err := element(at)
		if err != nil || id == mkvCluster || size == math.MaxInt64 || off+size < off {
			break
		}
		where[id] = at
		if id == mkvSeekHead {
			b, err := table(r, off, size)
			if err != nil {
				return nil, err
			}
			mkvEach(b, func(id uint64, seek []byte) {
				if id != 0x4DBB {
					return
				}
				var target, pos uint64
				mkvEach(seek, func(id uint64, v []byte) {
					switch id {
					case 0x53AB:
						target = mkvUint(v)
					case 0x53AC:
						pos = mkvUint(v)
					}
				})
				if _, have := where[target]; !have && pos < math.MaxInt64/2 {
					where[target] = start + int64(pos)
				}
			})
		}
		at = off + size
	}
	for _, want := range []uint64{mkvInfo, mkvTracks, mkvCues} {
		at, ok := where[want]
		if !ok {
			return nil, errNoIndex
		}
		id, off, size, err := element(at)
		if err != nil {
			return nil, err
		}
		if id != want {
			return nil, errNoIndex
		}
		if parts[want], err = table(r, off, size); err != nil {
			return nil, err
		}
	}
	scale := uint64(1_000_000) // ns per tick
	mkvEach(parts[mkvInfo], func(id uint64, v []byte) {
		if id == 0x2AD7B1 && mkvUint(v) > 0 {
			scale = mkvUint(v)
		}
	})
	x := &videoIndex{}
	video := uint64(0)
	mkvEach(parts[mkvTracks], func(id uint64, entry []byte) {
		var number, kind uint64
		mkvEach(entry, func(id uint64, v []byte) {
			switch id {
			case 0xD7:
				number = mkvUint(v)
			case 0x83:
				kind = mkvUint(v)
			}
		})
		if id == mkvTrackEntry && kind == 1 && video == 0 {
			video, x.track = number, ebml(mkvTrackEntry, entry)
		}
	})
	mkvEach(parts[mkvCues], func(id uint64, point []byte) {
		if id != 0xBB {
			return
		}
		at, ours := uint64(0), false
		var frame keyframe
		mkvEach(point, func(id uint64, v []byte) {
			switch id {
			case 0xB3:
				at = mkvUint(v)
			case 0xB7:
				track, f := uint64(0), keyframe{off: -1, rel: -1}
				mkvEach(v, func(id uint64, v []byte) {
					switch id {
					case 0xF7:
						track = mkvUint(v)
					case 0xF1:
						f.off = start + int64(mkvUint(v))
					case 0xF0:
						f.rel = int64(mkvUint(v))
					}
				})
				if track == video && !ours {
					ours, frame = true, f
				}
			}
		})
		if ours {
			x.times = append(x.times, float64(at)*float64(scale)/1e9)
			x.frames = append(x.frames, frame)
		}
	})
	if video == 0 || len(x.times) == 0 {
		return nil, errNoIndex
	}
	return x, nil
}
