// Package mp4join joins MP4 files cut from one video (the same tracks and
// codecs, each part starting on a keyframe, as ffmpeg's segment muxer writes
// them) into one virtual MP4, without copying or touching the media.
//
// Each part is a complete MP4 that plays on its own (that is what goes to the
// Telegram channel). The joined file is a new header (ftyp, a moov with the
// sample tables of every part one after the other, the mdat header) followed
// by the media of each part, in order: only the header is built, the media is
// read from the parts as it is. So the app plays the whole film, seeks
// anywhere and never sees the cuts, with no CPU spent on it.
//
// The sample tables of the parts are concatenated track by track. A track's
// samples are spread over the parts in order, each sample in exactly one part,
// so the concatenation is the track as it was before the cut. The edit list
// (where each track starts) comes from the first part; the edit lists of the
// other parts only matter when they play alone.
package mp4join

import (
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"math"
)

// Part is one MP4 of the video.
type Part struct {
	R    io.ReaderAt
	Size int64
}

// Piece is media of a part that goes into the joined file as it is.
type Piece struct {
	Part   int   // index of the part
	Offset int64 // where it starts in the part
	Length int64
}

// Layout is the joined file: Header, then each piece in order.
type Layout struct {
	Header   []byte
	Pieces   []Piece
	Size     int64
	Duration float64 // seconds
}

// ErrFormat means a part is not an MP4 this package can join.
var ErrFormat = errors.New("mp4join: formato não suportado")

func bad(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrFormat, fmt.Sprintf(format, a...))
}

// maxHeader caps the moov read from a part (a 3 h film has a few MB).
const maxHeader = 64 << 20

// head is what Join reads from a part: the ftyp, the moov and where the media is.
type head struct {
	ftyp      []byte // whole box
	moov      []byte // payload
	dataStart int64  // first byte of the mdat payload
	dataLen   int64
}

func readHead(p Part) (*head, error) {
	h := &head{dataStart: -1}
	var hdr [16]byte
	for off := int64(0); off+8 <= p.Size; {
		n := min(int64(16), p.Size-off)
		got, err := p.R.ReadAt(hdr[:n], off)
		if got < 8 {
			if err == nil {
				err = io.ErrUnexpectedEOF
			}
			return nil, err
		}
		size := int64(binary.BigEndian.Uint32(hdr[0:4]))
		typ := string(hdr[4:8])
		hl := int64(8)
		switch size {
		case 1:
			if got < 16 {
				return nil, bad("caixa %q cortada", typ)
			}
			size, hl = int64(binary.BigEndian.Uint64(hdr[8:16])), 16
		case 0:
			size = p.Size - off
		}
		if size < hl || off+size > p.Size {
			return nil, bad("caixa %q com tamanho %d inválido", typ, size)
		}
		switch typ {
		case "ftyp", "moov":
			if size > maxHeader {
				return nil, bad("caixa %q grande demais", typ)
			}
			b := make([]byte, size)
			if got, err := p.R.ReadAt(b, off); int64(got) < size {
				if err == nil {
					err = io.ErrUnexpectedEOF
				}
				return nil, err
			}
			if typ == "ftyp" {
				h.ftyp = b
			} else {
				h.moov = b[hl:]
			}
		case "mdat":
			if h.dataStart >= 0 {
				return nil, bad("mais de uma caixa mdat")
			}
			h.dataStart, h.dataLen = off+hl, size-hl
		case "moof":
			return nil, bad("MP4 fragmentado")
		}
		off += size
	}
	if h.ftyp == nil || h.moov == nil || h.dataStart < 0 {
		return nil, bad("faltam ftyp, moov ou mdat")
	}
	return h, nil
}

// Boxes ------------------------------------------------------------------------

type box struct {
	typ  string
	data []byte // payload of a leaf
	kids []*box // children of a container
}

var containers = map[string]bool{"moov": true, "trak": true, "mdia": true, "minf": true, "stbl": true, "edts": true, "dinf": true}

func parseBoxes(b []byte) ([]*box, error) {
	var out []*box
	for len(b) > 0 {
		if len(b) < 8 {
			return nil, bad("caixa cortada")
		}
		size := uint64(binary.BigEndian.Uint32(b[0:4]))
		typ := string(b[4:8])
		hl := uint64(8)
		if size == 1 {
			if len(b) < 16 {
				return nil, bad("caixa %q cortada", typ)
			}
			size, hl = binary.BigEndian.Uint64(b[8:16]), 16
		} else if size == 0 {
			size = uint64(len(b))
		}
		if size < hl || size > uint64(len(b)) {
			return nil, bad("caixa %q com tamanho inválido", typ)
		}
		bx := &box{typ: typ}
		if containers[typ] {
			kids, err := parseBoxes(b[hl:size])
			if err != nil {
				return nil, err
			}
			bx.kids = kids
		} else {
			bx.data = b[hl:size]
		}
		out = append(out, bx)
		b = b[size:]
	}
	return out, nil
}

func (b *box) child(typ string) *box {
	for _, k := range b.kids {
		if k.typ == typ {
			return k
		}
	}
	return nil
}

func (b *box) path(types ...string) *box {
	cur := b
	for _, t := range types {
		if cur = cur.child(t); cur == nil {
			return nil
		}
	}
	return cur
}

func (b *box) size() uint64 {
	n := uint64(len(b.data))
	for _, k := range b.kids {
		n += k.size()
	}
	if n+8 > math.MaxUint32 {
		return n + 16
	}
	return n + 8
}

func (b *box) write(out []byte) []byte {
	size := b.size()
	if size > math.MaxUint32 {
		out = binary.BigEndian.AppendUint32(out, 1)
		out = append(out, b.typ...)
		out = binary.BigEndian.AppendUint64(out, size)
	} else {
		out = binary.BigEndian.AppendUint32(out, uint32(size))
		out = append(out, b.typ...)
	}
	out = append(out, b.data...)
	for _, k := range b.kids {
		out = k.write(out)
	}
	return out
}

// Sample tables ------------------------------------------------------------------

type run struct{ count, value uint32 } // stts (value = delta) and ctts (value = offset)

type stscEntry struct{ first, perChunk, desc uint32 }

type elstEntry struct {
	dur       uint64
	mediaTime int64
	rate      uint32 // integer and fraction, as stored
}

// table is the sample table of one track in one part.
type table struct {
	handler     string
	timescale   uint32
	entryType   string // fourcc of the first sample description (avc1, mp4a…)
	stts        []run
	ctts        []run
	cttsVersion byte
	hasCtts     bool
	stss        []uint32
	hasStss     bool
	stsc        []stscEntry
	sizes       []uint32 // per sample (nil when constant)
	constSize   uint32
	samples     uint32
	chunks      []uint64
	elst        []elstEntry
	trak        *box
}

type reader struct {
	b   []byte
	err error
}

func (r *reader) need(n int) bool {
	if r.err != nil {
		return false
	}
	if len(r.b) < n {
		r.err = bad("tabela cortada")
		return false
	}
	return true
}

func (r *reader) u8() byte {
	if !r.need(1) {
		return 0
	}
	v := r.b[0]
	r.b = r.b[1:]
	return v
}

func (r *reader) u16() uint16 {
	if !r.need(2) {
		return 0
	}
	v := binary.BigEndian.Uint16(r.b)
	r.b = r.b[2:]
	return v
}

func (r *reader) u32() uint32 {
	if !r.need(4) {
		return 0
	}
	v := binary.BigEndian.Uint32(r.b)
	r.b = r.b[4:]
	return v
}

func (r *reader) u64() uint64 {
	if !r.need(8) {
		return 0
	}
	v := binary.BigEndian.Uint64(r.b)
	r.b = r.b[8:]
	return v
}

// count reads an entry count, checking it fits in what is left.
func (r *reader) count(entrySize int) int {
	n := r.u32()
	if r.err == nil && uint64(n)*uint64(entrySize) > uint64(len(r.b)) {
		r.err = bad("tabela com %d entradas cortada", n)
		return 0
	}
	return int(n)
}

// fullBox skips version and flags, returning the version.
func (r *reader) fullBox() byte {
	v := r.u8()
	r.u8()
	r.u16()
	return v
}

func readTable(trak *box) (*table, error) {
	t := &table{trak: trak}
	mdhd := trak.path("mdia", "mdhd")
	hdlr := trak.path("mdia", "hdlr")
	stbl := trak.path("mdia", "minf", "stbl")
	if mdhd == nil || hdlr == nil || stbl == nil || len(hdlr.data) < 12 {
		return nil, bad("trilha sem mdhd, hdlr ou stbl")
	}
	t.handler = string(hdlr.data[8:12])
	r := &reader{b: mdhd.data}
	if r.fullBox() == 1 {
		r.u64()
		r.u64()
	} else {
		r.u32()
		r.u32()
	}
	t.timescale = r.u32()
	if r.err != nil || t.timescale == 0 {
		return nil, bad("mdhd inválido")
	}
	if e := trak.path("edts", "elst"); e != nil {
		r := &reader{b: e.data}
		v := r.fullBox()
		size := 12
		if v == 1 {
			size = 20
		}
		for n := r.count(size); n > 0; n-- {
			var en elstEntry
			if v == 1 {
				en.dur, en.mediaTime = r.u64(), int64(r.u64())
			} else {
				en.dur, en.mediaTime = uint64(r.u32()), int64(int32(r.u32()))
			}
			en.rate = r.u32()
			t.elst = append(t.elst, en)
		}
		if r.err != nil {
			return nil, r.err
		}
	}
	for _, k := range stbl.kids {
		r := &reader{b: k.data}
		switch k.typ {
		case "stsd":
			r.fullBox()
			if r.u32() == 0 || !r.need(8) {
				return nil, bad("stsd vazio")
			}
			t.entryType = string(r.b[4:8])
		case "stts", "ctts":
			v := r.fullBox()
			list := make([]run, 0, 16)
			for n := r.count(8); n > 0; n-- {
				list = append(list, run{r.u32(), r.u32()})
			}
			if k.typ == "stts" {
				t.stts = list
			} else {
				t.ctts, t.cttsVersion, t.hasCtts = list, v, true
			}
		case "stss":
			r.fullBox()
			n := r.count(4)
			t.stss, t.hasStss = make([]uint32, 0, n), true
			for ; n > 0; n-- {
				t.stss = append(t.stss, r.u32())
			}
		case "stsc":
			r.fullBox()
			for n := r.count(12); n > 0; n-- {
				t.stsc = append(t.stsc, stscEntry{r.u32(), r.u32(), r.u32()})
			}
		case "stsz":
			r.fullBox()
			t.constSize = r.u32()
			t.samples = r.u32()
			if t.constSize == 0 {
				if r.err == nil && uint64(t.samples)*4 > uint64(len(r.b)) {
					return nil, bad("stsz cortado")
				}
				t.sizes = make([]uint32, t.samples)
				for i := range t.sizes {
					t.sizes[i] = r.u32()
				}
			}
		case "stz2":
			return nil, bad("stz2 não suportado")
		case "stco", "co64":
			r.fullBox()
			size := 4
			if k.typ == "co64" {
				size = 8
			}
			n := r.count(size)
			t.chunks = make([]uint64, 0, n)
			for ; n > 0; n-- {
				if k.typ == "co64" {
					t.chunks = append(t.chunks, r.u64())
				} else {
					t.chunks = append(t.chunks, uint64(r.u32()))
				}
			}
		}
		if r.err != nil {
			return nil, r.err
		}
	}
	var n uint64
	for _, s := range t.stts {
		n += uint64(s.count)
	}
	if t.entryType == "" || n != uint64(t.samples) || (t.samples > 0 && (len(t.stsc) == 0 || len(t.chunks) == 0)) {
		return nil, bad("tabela da trilha %s incoerente", t.handler)
	}
	return t, nil
}

func (t *table) mediaDuration() uint64 {
	var d uint64
	for _, s := range t.stts {
		d += uint64(s.count) * uint64(s.value)
	}
	return d
}

// Join --------------------------------------------------------------------------

type parsed struct {
	head   *head
	moov   *box
	tables []*table
}

func parsePart(p Part) (*parsed, error) {
	h, err := readHead(p)
	if err != nil {
		return nil, err
	}
	kids, err := parseBoxes(h.moov)
	if err != nil {
		return nil, err
	}
	moov := &box{typ: "moov", kids: kids}
	out := &parsed{head: h, moov: moov}
	for _, k := range kids {
		if k.typ == "trak" {
			t, err := readTable(k)
			if err != nil {
				return nil, err
			}
			out.tables = append(out.tables, t)
		}
	}
	if moov.child("mvhd") == nil || len(out.tables) == 0 {
		return nil, bad("moov sem mvhd ou sem trilhas")
	}
	return out, nil
}

// Join reads the header of each part and builds the joined file. One part
// gives back that part as it is.
func Join(parts []Part) (*Layout, error) {
	if len(parts) == 0 {
		return nil, bad("nenhuma parte")
	}
	ps := make([]*parsed, len(parts))
	for i, p := range parts {
		var err error
		if ps[i], err = parsePart(p); err != nil {
			return nil, fmt.Errorf("parte %d: %w", i+1, err)
		}
		if i > 0 {
			if len(ps[i].tables) != len(ps[0].tables) {
				return nil, bad("a parte %d tem %d trilhas, a primeira %d", i+1, len(ps[i].tables), len(ps[0].tables))
			}
			for j, t := range ps[i].tables {
				f := ps[0].tables[j]
				if t.handler != f.handler || t.timescale != f.timescale || t.entryType != f.entryType {
					return nil, bad("a trilha %d da parte %d não bate com a da primeira", j+1, i+1)
				}
			}
		}
	}
	first := ps[0]
	movieScale, err := mvhdTimescale(first.moov.child("mvhd"))
	if err != nil {
		return nil, err
	}
	var payload int64
	for _, p := range ps {
		payload += p.head.dataLen
	}
	mdatHdr := 8
	if payload+8 > math.MaxUint32 {
		mdatHdr = 16
	}
	// The size of the moov does not depend on the chunk offsets (only on
	// whether they need 64 bits): build it with zeros, then with the real ones.
	build := func(co64 bool, base int64) ([]byte, uint64, error) {
		return buildMoov(ps, movieScale, co64, base)
	}
	moov, _, err := build(false, 0)
	if err != nil {
		return nil, err
	}
	co64 := int64(len(first.head.ftyp)+len(moov)+mdatHdr)+payload > math.MaxUint32
	if co64 {
		if moov, _, err = build(true, 0); err != nil {
			return nil, err
		}
	}
	hdrLen := int64(len(first.head.ftyp) + len(moov) + mdatHdr)
	moov, movieDur, err := build(co64, hdrLen)
	if err != nil {
		return nil, err
	}
	if int64(len(first.head.ftyp)+len(moov)+mdatHdr) != hdrLen {
		return nil, errors.New("mp4join: o cabeçalho mudou de tamanho")
	}
	header := make([]byte, 0, hdrLen)
	header = append(header, first.head.ftyp...)
	header = append(header, moov...)
	if mdatHdr == 16 {
		header = binary.BigEndian.AppendUint32(header, 1)
		header = append(header, "mdat"...)
		header = binary.BigEndian.AppendUint64(header, uint64(payload+16))
	} else {
		header = binary.BigEndian.AppendUint32(header, uint32(payload+8))
		header = append(header, "mdat"...)
	}
	l := &Layout{Header: header, Size: hdrLen + payload, Duration: float64(movieDur) / float64(movieScale)}
	for i, p := range ps {
		if p.head.dataLen > 0 {
			l.Pieces = append(l.Pieces, Piece{Part: i, Offset: p.head.dataStart, Length: p.head.dataLen})
		}
	}
	return l, nil
}

// Duration reads how long one MP4 lasts, in seconds, from its header.
func Duration(p Part) (float64, error) {
	h, err := readHead(p)
	if err != nil {
		return 0, err
	}
	kids, err := parseBoxes(h.moov)
	if err != nil {
		return 0, err
	}
	mvhd := (&box{kids: kids}).child("mvhd")
	if mvhd == nil {
		return 0, bad("moov sem mvhd")
	}
	scale, err := mvhdTimescale(mvhd)
	if err != nil {
		return 0, err
	}
	r := &reader{b: mvhd.data}
	var d uint64
	if r.fullBox() == 1 {
		r.u64()
		r.u64()
		r.u32()
		d = r.u64()
	} else {
		r.u32()
		r.u32()
		r.u32()
		d = uint64(r.u32())
	}
	return float64(d) / float64(scale), r.err
}

func mvhdTimescale(mvhd *box) (uint32, error) {
	r := &reader{b: mvhd.data}
	if r.fullBox() == 1 {
		r.u64()
		r.u64()
	} else {
		r.u32()
		r.u32()
	}
	ts := r.u32()
	if r.err != nil || ts == 0 {
		return 0, bad("mvhd inválido")
	}
	return ts, nil
}

// buildMoov writes the joined moov; base is where the media of the first
// part starts in the joined file. It returns the moov and its duration.
func buildMoov(ps []*parsed, movieScale uint32, co64 bool, base int64) ([]byte, uint64, error) {
	first := ps[0]
	moov := &box{typ: "moov"}
	var movieDur uint64
	trakN := 0
	for _, k := range first.moov.kids {
		switch k.typ {
		case "mvhd":
			moov.kids = append(moov.kids, &box{typ: "mvhd"}) // filled at the end
		case "trak":
			tables := make([]*table, len(ps))
			for i, p := range ps {
				tables[i] = p.tables[trakN]
			}
			trakN++
			trak, dur, err := joinTrack(ps, tables, movieScale, co64, base)
			if err != nil {
				return nil, 0, err
			}
			movieDur = max(movieDur, dur)
			moov.kids = append(moov.kids, trak)
		case "udta", "meta", "iods":
			// metadata of the first part only: left out
		default:
			moov.kids = append(moov.kids, k)
		}
	}
	mvhd, err := setDuration(first.moov.child("mvhd").data, movieDur, false)
	if err != nil {
		return nil, 0, err
	}
	moov.kids[0].data = mvhd
	return moov.write(nil), movieDur, nil
}

// setDuration writes duration into an mvhd or mdhd payload (tkhd when
// tkhd is true: its duration comes after the track id).
func setDuration(src []byte, d uint64, tkhd bool) ([]byte, error) {
	b := append([]byte(nil), src...)
	if len(b) < 4 {
		return nil, bad("cabeçalho de duração cortado")
	}
	v1 := b[0] == 1
	pos := 16 // version/flags, creation, modification, timescale (v0)
	if tkhd {
		pos = 20 // creation, modification, track id, reserved
	}
	if v1 {
		pos += 8 // creation and modification with 64 bits
		if tkhd {
			pos = 28
		}
		if len(b) < pos+8 {
			return nil, bad("cabeçalho de duração cortado")
		}
		binary.BigEndian.PutUint64(b[pos:], d)
		return b, nil
	}
	if len(b) < pos+4 {
		return nil, bad("cabeçalho de duração cortado")
	}
	if d > math.MaxUint32 {
		return nil, bad("vídeo longo demais para o cabeçalho")
	}
	binary.BigEndian.PutUint32(b[pos:], uint32(d))
	return b, nil
}

func joinTrack(ps []*parsed, ts []*table, movieScale uint32, co64 bool, base int64) (*box, uint64, error) {
	f := ts[0]
	var (
		stts, ctts []run
		stss       []uint32
		stsc       []stscEntry
		sizes      []uint32
		chunks     []uint64
		samples    uint64
		nChunks    uint64
		anyCtts    bool
		anyStss    bool
		cttsV      byte
		sameConst  = f.constSize > 0
		dataBase   = base
	)
	for _, t := range ts {
		anyCtts = anyCtts || t.hasCtts
		anyStss = anyStss || t.hasStss
		cttsV = max(cttsV, t.cttsVersion)
		if t.constSize != f.constSize || t.constSize == 0 {
			sameConst = false
		}
	}
	for i, t := range ts {
		h := ps[i].head
		if samples+uint64(t.samples) > math.MaxUint32 {
			return nil, 0, bad("amostras demais")
		}
		if i < len(ts)-1 {
			stts = appendRuns(stts, fixLastDelta(t.stts))
		} else {
			stts = appendRuns(stts, t.stts)
		}
		if anyCtts {
			if t.hasCtts {
				ctts = appendRuns(ctts, t.ctts)
			} else if t.samples > 0 {
				ctts = appendRuns(ctts, []run{{t.samples, 0}})
			}
		}
		if anyStss {
			if t.hasStss {
				for _, s := range t.stss {
					stss = append(stss, s+uint32(samples))
				}
			} else {
				for s := uint32(1); s <= t.samples; s++ {
					stss = append(stss, s+uint32(samples))
				}
			}
		}
		for _, e := range t.stsc {
			e.first += uint32(nChunks)
			if n := len(stsc); n > 0 && stsc[n-1].perChunk == e.perChunk && stsc[n-1].desc == e.desc {
				continue
			}
			stsc = append(stsc, e)
		}
		if !sameConst {
			if t.constSize > 0 {
				for j := uint32(0); j < t.samples; j++ {
					sizes = append(sizes, t.constSize)
				}
			} else {
				sizes = append(sizes, t.sizes...)
			}
		}
		for _, c := range t.chunks {
			o := int64(c)
			if o < h.dataStart || o > h.dataStart+h.dataLen {
				return nil, 0, bad("bloco fora da mídia na parte %d", i+1)
			}
			chunks = append(chunks, uint64(dataBase+o-h.dataStart))
		}
		samples += uint64(t.samples)
		nChunks += uint64(len(t.chunks))
		dataBase += h.dataLen
	}
	var mediaDur uint64
	for _, s := range stts {
		mediaDur += uint64(s.count) * uint64(s.value)
	}
	// Edit list: the first part's, its last edit stretched to the end.
	var elst []elstEntry
	var trackDur uint64
	toMovie := func(d uint64) uint64 {
		return uint64(math.Ceil(float64(d) * float64(movieScale) / float64(f.timescale)))
	}
	if len(f.elst) > 0 {
		elst = append(elst, f.elst...)
		last := -1
		for i, e := range elst {
			if e.mediaTime >= 0 {
				last = i
			}
		}
		if last >= 0 && uint64(elst[last].mediaTime) < mediaDur {
			elst[last].dur = toMovie(mediaDur - uint64(elst[last].mediaTime))
			elst = elst[:last+1]
		}
		for _, e := range elst {
			trackDur += e.dur
		}
	} else {
		trackDur = toMovie(mediaDur)
	}

	// The trak of the first part with the new tables and durations.
	trak := &box{typ: "trak"}
	for _, k := range f.trak.kids {
		switch k.typ {
		case "tkhd":
			d, err := setDuration(k.data, trackDur, true)
			if err != nil {
				return nil, 0, err
			}
			trak.kids = append(trak.kids, &box{typ: "tkhd", data: d})
		case "edts":
			if len(elst) > 0 {
				trak.kids = append(trak.kids, &box{typ: "edts", kids: []*box{{typ: "elst", data: writeElst(elst)}}})
			}
		case "mdia":
			mdia, err := rebuildMdia(k, mediaDur, func(stbl *box) *box {
				out := &box{typ: "stbl"}
				for _, s := range stbl.kids {
					switch s.typ {
					case "stsd":
						out.kids = append(out.kids, s)
					case "stts", "ctts", "stss", "stsc", "stsz", "stco", "co64", "sdtp", "sgpd", "sbgp", "stps", "subs", "cslg":
						// rebuilt below or left out (only matter inside one part)
					default:
						out.kids = append(out.kids, s)
					}
				}
				out.kids = append(out.kids, &box{typ: "stts", data: writeRuns(0, stts)})
				if anyCtts {
					out.kids = append(out.kids, &box{typ: "ctts", data: writeRuns(cttsV, ctts)})
				}
				if anyStss {
					out.kids = append(out.kids, &box{typ: "stss", data: writeU32s(stss)})
				}
				out.kids = append(out.kids, &box{typ: "stsc", data: writeStsc(stsc)})
				out.kids = append(out.kids, &box{typ: "stsz", data: writeStsz(sameConst, f.constSize, uint32(samples), sizes)})
				if co64 {
					out.kids = append(out.kids, &box{typ: "co64", data: writeCo64(chunks)})
				} else {
					if len(chunks) > 0 && chunks[len(chunks)-1] > math.MaxUint32 {
						return nil
					}
					out.kids = append(out.kids, &box{typ: "stco", data: writeStco(chunks)})
				}
				return out
			})
			if err != nil {
				return nil, 0, err
			}
			trak.kids = append(trak.kids, mdia)
		default:
			trak.kids = append(trak.kids, k)
		}
	}
	return trak, trackDur, nil
}

func rebuildMdia(mdia *box, mediaDur uint64, stbl func(*box) *box) (*box, error) {
	out := &box{typ: "mdia"}
	for _, k := range mdia.kids {
		switch k.typ {
		case "mdhd":
			d, err := setDuration(k.data, mediaDur, false)
			if err != nil {
				return nil, err
			}
			out.kids = append(out.kids, &box{typ: "mdhd", data: d})
		case "minf":
			minf := &box{typ: "minf"}
			for _, m := range k.kids {
				if m.typ == "stbl" {
					s := stbl(m)
					if s == nil {
						return nil, bad("deslocamento grande demais para stco")
					}
					minf.kids = append(minf.kids, s)
				} else {
					minf.kids = append(minf.kids, m)
				}
			}
			out.kids = append(out.kids, minf)
		default:
			out.kids = append(out.kids, k)
		}
	}
	return out, nil
}

// fixLastDelta gives the last sample of a part the most common duration of
// the part. The muxer only guesses how long the last frame lasts (nothing
// comes after it in the part); in the joined file the next part comes right
// after it, and a bad guess would move everything after the cut a little.
func fixLastDelta(rs []run) []run {
	if len(rs) == 0 {
		return rs
	}
	seen := map[uint32]uint64{}
	var mode uint32
	for _, r := range rs {
		seen[r.value] += uint64(r.count)
		if seen[r.value] > seen[mode] || (seen[r.value] == seen[mode] && r.value > mode) {
			mode = r.value
		}
	}
	out := append([]run(nil), rs...)
	last := &out[len(out)-1]
	if last.value == mode {
		return out
	}
	if last.count == 1 {
		last.value = mode
		return out
	}
	last.count--
	return append(out, run{1, mode})
}

func appendRuns(dst, src []run) []run {
	for _, r := range src {
		if r.count == 0 {
			continue
		}
		if n := len(dst); n > 0 && dst[n-1].value == r.value {
			dst[n-1].count += r.count
			continue
		}
		dst = append(dst, r)
	}
	return dst
}

func fullBoxHeader(version byte, entries int) []byte {
	b := []byte{version, 0, 0, 0}
	return binary.BigEndian.AppendUint32(b, uint32(entries))
}

func writeRuns(version byte, rs []run) []byte {
	b := fullBoxHeader(version, len(rs))
	for _, r := range rs {
		b = binary.BigEndian.AppendUint32(b, r.count)
		b = binary.BigEndian.AppendUint32(b, r.value)
	}
	return b
}

func writeU32s(v []uint32) []byte {
	b := fullBoxHeader(0, len(v))
	for _, x := range v {
		b = binary.BigEndian.AppendUint32(b, x)
	}
	return b
}

func writeStsc(es []stscEntry) []byte {
	b := fullBoxHeader(0, len(es))
	for _, e := range es {
		b = binary.BigEndian.AppendUint32(b, e.first)
		b = binary.BigEndian.AppendUint32(b, e.perChunk)
		b = binary.BigEndian.AppendUint32(b, e.desc)
	}
	return b
}

func writeStsz(constant bool, size, count uint32, sizes []uint32) []byte {
	b := []byte{0, 0, 0, 0}
	if constant {
		b = binary.BigEndian.AppendUint32(b, size)
		return binary.BigEndian.AppendUint32(b, count)
	}
	b = binary.BigEndian.AppendUint32(b, 0)
	b = binary.BigEndian.AppendUint32(b, uint32(len(sizes)))
	for _, s := range sizes {
		b = binary.BigEndian.AppendUint32(b, s)
	}
	return b
}

func writeStco(cs []uint64) []byte {
	b := fullBoxHeader(0, len(cs))
	for _, c := range cs {
		b = binary.BigEndian.AppendUint32(b, uint32(c))
	}
	return b
}

func writeCo64(cs []uint64) []byte {
	b := fullBoxHeader(0, len(cs))
	for _, c := range cs {
		b = binary.BigEndian.AppendUint64(b, c)
	}
	return b
}

func writeElst(es []elstEntry) []byte {
	v1 := false
	for _, e := range es {
		if e.dur > math.MaxUint32 || e.mediaTime > math.MaxInt32 || e.mediaTime < math.MinInt32 {
			v1 = true
		}
	}
	var version byte
	if v1 {
		version = 1
	}
	b := fullBoxHeader(version, len(es))
	for _, e := range es {
		if v1 {
			b = binary.BigEndian.AppendUint64(b, e.dur)
			b = binary.BigEndian.AppendUint64(b, uint64(e.mediaTime))
		} else {
			b = binary.BigEndian.AppendUint32(b, uint32(e.dur))
			b = binary.BigEndian.AppendUint32(b, uint32(int32(e.mediaTime)))
		}
		b = binary.BigEndian.AppendUint32(b, e.rate)
	}
	return b
}

// AudioFirst is the same film with audio track n (0 is the first one) before
// the other audio tracks and marked as the one to play. Browsers and TVs play
// the first audio track, or the marked one, and do not let the viewer choose:
// this way each version (the dub, the original audio) plays as it is, without
// converting anything. Only the header changes, never its size.
func (l *Layout) AudioFirst(n int) (*Layout, error) {
	if n <= 0 {
		return l, nil
	}
	kids, start, err := moovKids(l.Header)
	if err != nil {
		return nil, err
	}
	var audio []int // which of kids are audio tracks
	for i, k := range kids {
		if string(k[4:8]) != "trak" {
			continue
		}
		b, err := parseBoxes(k)
		if err != nil {
			return nil, err
		}
		if h := b[0].path("mdia", "hdlr"); h != nil && len(h.data) >= 12 && string(h.data[8:12]) == "soun" {
			audio = append(audio, i)
		}
	}
	if n >= len(audio) {
		return nil, bad("não há a faixa de áudio %d", n+1)
	}
	order := append([]int{audio[n]}, append(append([]int{}, audio[:n]...), audio[n+1:]...)...)
	header := append(make([]byte, 0, len(l.Header)), l.Header[:start]...)
	next := 0
	for i, k := range kids {
		if next == len(audio) || i != audio[next] {
			header = append(header, k...)
			continue
		}
		at := len(header)
		header = append(header, kids[order[next]]...)
		if err := markTrack(header[at:], next == 0); err != nil {
			return nil, err
		}
		next++
	}
	out := *l
	out.Header = append(header, l.Header[len(header):]...)
	return &out, nil
}

// moovKids cuts the boxes inside the moov of a header, each one whole, and
// says where the first starts.
func moovKids(header []byte) (kids [][]byte, start int, err error) {
	next := func(b []byte) (size, hdr int, err error) {
		if len(b) < 8 {
			return 0, 0, bad("caixa cortada")
		}
		size, hdr = int(binary.BigEndian.Uint32(b)), 8
		if size == 1 && len(b) >= 16 {
			size, hdr = int(binary.BigEndian.Uint64(b[8:])), 16
		}
		if size < hdr || size > len(b) {
			return 0, 0, bad("caixa %q com tamanho inválido", b[4:8])
		}
		return size, hdr, nil
	}
	for off := 0; off < len(header); {
		size, hdr, err := next(header[off:])
		if err != nil {
			return nil, 0, err
		}
		if string(header[off+4:off+8]) != "moov" {
			off += size
			continue
		}
		start = off + hdr
		for b := header[start : off+size]; len(b) > 0; {
			n, _, err := next(b)
			if err != nil {
				return nil, 0, err
			}
			kids, b = append(kids, b[:n]), b[n:]
		}
		return kids, start, nil
	}
	return nil, 0, bad("cabeçalho sem moov")
}

// markTrack turns on or off the "enabled" flag of a trak: among tracks that
// replace each other, players that look at it play the enabled one.
func markTrack(trak []byte, on bool) error {
	b, err := parseBoxes(trak)
	if err != nil {
		return err
	}
	tkhd := b[0].child("tkhd")
	if tkhd == nil || len(tkhd.data) < 4 {
		return bad("trilha sem tkhd")
	}
	if on {
		tkhd.data[3] |= 1
	} else {
		tkhd.data[3] &^= 1
	}
	return nil
}

// ReadAt writes bytes [off, off+n) of the joined file to w; part reads
// a stretch of one part.
func (l *Layout) ReadAt(off, n int64, w io.Writer, part func(index int, off, n int64, w io.Writer) error) error {
	if off < 0 || n < 0 || off+n > l.Size {
		return errors.New("mp4join: trecho fora do arquivo")
	}
	if off < int64(len(l.Header)) && n > 0 {
		end := min(int64(len(l.Header)), off+n)
		if _, err := w.Write(l.Header[off:end]); err != nil {
			return err
		}
		n -= end - off
		off = end
	}
	base := int64(len(l.Header))
	for _, p := range l.Pieces {
		if n <= 0 {
			return nil
		}
		if off < base+p.Length {
			rel := off - base
			take := min(n, p.Length-rel)
			if err := part(p.Part, p.Offset+rel, take, w); err != nil {
				return err
			}
			off, n = off+take, n-take
		}
		base += p.Length
	}
	if n > 0 {
		return io.ErrUnexpectedEOF
	}
	return nil
}
