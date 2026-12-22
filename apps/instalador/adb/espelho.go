package adb

import (
	"crypto/rsa"
	"crypto/tls"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"math/big"
	"strings"
)

// O lado da TV, usado só pelos testes (pacote tvfalsa).

// LerPublica abre uma chave pública no formato do Android.
func LerPublica(b []byte) (*rsa.PublicKey, error) {
	texto, _, _ := strings.Cut(strings.TrimRight(string(b), "\x00"), " ")
	d, err := base64.StdEncoding.DecodeString(texto)
	if err != nil || len(d) != 524 || binary.LittleEndian.Uint32(d) != 64 {
		return nil, errors.New("chave pública fora do formato")
	}
	inteiro := func(b []byte) *big.Int {
		r := make([]byte, len(b))
		for i := range b {
			r[len(b)-1-i] = b[i]
		}
		return new(big.Int).SetBytes(r)
	}
	n := inteiro(d[8:264])
	b32 := new(big.Int).Lsh(big.NewInt(1), 32)
	n0 := new(big.Int).Mul(new(big.Int).Mod(n, b32), big.NewInt(int64(binary.LittleEndian.Uint32(d[4:]))))
	if n0.Add(n0, big.NewInt(1)).Mod(n0, b32).Sign() != 0 {
		return nil, errors.New("n0inv errado")
	}
	if new(big.Int).Exp(big.NewInt(2), big.NewInt(4096), n).Cmp(inteiro(d[264:520])) != 0 {
		return nil, errors.New("rr errado")
	}
	return &rsa.PublicKey{N: n, E: int(binary.LittleEndian.Uint32(d[520:]))}, nil
}

// PareamentoDaTv responde a um pareamento como a TV e devolve a chave que recebeu.
func PareamentoDaTv(c *tls.Conn, codigo string) ([]byte, error) {
	meus := make([]byte, tamanhoPessoa)
	meus[0] = 1 // tipo 1: o identificador da TV
	copy(meus[1:], "tv-de-teste")
	b, err := trocarChaves(c, false, codigo, meus)
	if err != nil {
		return nil, err
	}
	return []byte(strings.TrimRight(string(b[1:]), "\x00")), nil
}

// CertificadoDaTv é o certificado que a TV mostra no TLS.
func CertificadoDaTv(c *Chave) (tls.Certificate, error) { return c.certificado() }
