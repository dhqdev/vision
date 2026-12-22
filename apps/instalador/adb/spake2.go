package adb

import (
	"crypto/rand"
	"crypto/sha512"
	"encoding/binary"
	"encoding/hex"
	"errors"

	"filippo.io/edwards25519"
)

// O SPAKE2 do Android é o do BoringSSL (crypto/curve25519/spake25519.c): Ed25519,
// com os pontos M e N abaixo. Os dois lados provam que sabem o mesmo código sem
// mandá-lo pela rede, e saem com uma chave em comum.
//
// Os escalares de lá são múltiplos de 8, para anular pontos de ordem pequena. Aqui
// o mesmo resultado sai multiplicando o ponto por 8 antes.

func ponto(h string) *edwards25519.Point {
	b, _ := hex.DecodeString(h)
	p, err := new(edwards25519.Point).SetBytes(b)
	if err != nil {
		panic(err)
	}
	return p
}

var (
	spakeM = ponto("5ada7e4bf6ddd9adb6626d32131c6b5c51a1e347a3478f53cfcf441b88eed12e")
	spakeN = ponto("10e3df0ae37d8e7a99b5fe74b44672103dbddcbd06af680d71329a11693bc778")
)

type spake2 struct {
	cliente     bool // quem pareia (o computador); o outro lado é a TV
	x           *edwards25519.Scalar
	senha       *edwards25519.Scalar // o escalar da senha, dividido por 8
	hashSenha   [64]byte
	minha       []byte
	nomeCliente []byte
	nomeTv      []byte
}

func novoSpake2(cliente bool, senha []byte) (*spake2, error) {
	var sorte [64]byte
	if _, err := rand.Read(sorte[:]); err != nil {
		return nil, err
	}
	x, err := new(edwards25519.Scalar).SetUniformBytes(sorte[:])
	if err != nil {
		return nil, err
	}
	s := &spake2{cliente: cliente, x: x, hashSenha: sha512.Sum512(senha),
		nomeCliente: []byte("adb pair client\x00"), nomeTv: []byte("adb pair server\x00")}
	w, err := new(edwards25519.Scalar).SetUniformBytes(s.hashSenha[:])
	if err != nil {
		return nil, err
	}
	// O BoringSSL soma múltiplos da ordem até o escalar ser múltiplo de 8 e multiplica
	// o ponto por ele: é o mesmo que (w/8 mod ordem) vezes 8 vezes o ponto.
	oito, _ := new(edwards25519.Scalar).SetCanonicalBytes(append([]byte{8}, make([]byte, 31)...))
	s.senha = new(edwards25519.Scalar).Multiply(w, new(edwards25519.Scalar).Invert(oito))

	meu := new(edwards25519.Point).ScalarBaseMult(new(edwards25519.Scalar).Multiply(x, oito))
	s.minha = meu.Add(meu, s.mascara(cliente)).Bytes()
	return s, nil
}

func (s *spake2) mascara(doCliente bool) *edwards25519.Point {
	base := spakeN
	if doCliente {
		base = spakeM
	}
	p := new(edwards25519.Point).MultByCofactor(base)
	return p.ScalarMult(s.senha, p)
}

// chave junta a mensagem do outro lado e devolve os 64 bytes em comum.
func (s *spake2) chave(dele []byte) ([]byte, error) {
	q, err := new(edwards25519.Point).SetBytes(dele)
	if err != nil {
		return nil, errors.New("mensagem de pareamento inválida")
	}
	q.Subtract(q, s.mascara(!s.cliente))
	q.MultByCofactor(q)
	segredo := q.ScalarMult(s.x, q).Bytes()

	h := sha512.New()
	junta := func(b []byte) {
		var n [8]byte
		binary.LittleEndian.PutUint64(n[:], uint64(len(b)))
		h.Write(n[:])
		h.Write(b)
	}
	junta(s.nomeCliente)
	junta(s.nomeTv)
	if s.cliente {
		junta(s.minha)
		junta(dele)
	} else {
		junta(dele)
		junta(s.minha)
	}
	junta(segredo)
	junta(s.hashSenha[:])
	return h.Sum(nil), nil
}
