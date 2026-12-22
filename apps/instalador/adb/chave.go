// Package adb fala com a TV pelo Android Debug Bridge, sem precisar do programa
// "adb" instalado: conecta pela rede (porta 5555, ou a depuração sem fio do
// Android 11+), pede a permissão na tela da TV, manda arquivos e roda comandos.
package adb

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/base64"
	"encoding/binary"
	"encoding/pem"
	"errors"
	"math/big"
	"os"
	"path/filepath"
	"time"
)

// Chave identifica este computador para as TVs. A TV pergunta uma vez se aceita
// e guarda a parte pública; por isso ela fica no disco para as próximas vezes.
type Chave struct {
	rsa  *rsa.PrivateKey
	nome string // aparece na lista de aparelhos pareados da TV
}

// AbrirChave lê a chave guardada em arquivo, ou cria uma.
func AbrirChave(arquivo, nome string) (*Chave, error) {
	if b, err := os.ReadFile(arquivo); err == nil {
		if p, _ := pem.Decode(b); p != nil {
			if k := lerRSA(p.Bytes); k != nil && k.N.BitLen() == 2048 {
				return &Chave{rsa: k, nome: nome}, nil
			}
		}
	}
	c, err := NovaChave(nome)
	if err != nil {
		return nil, err
	}
	if err := os.MkdirAll(filepath.Dir(arquivo), 0o700); err != nil {
		return c, err
	}
	b := pem.EncodeToMemory(&pem.Block{Type: "RSA PRIVATE KEY", Bytes: x509.MarshalPKCS1PrivateKey(c.rsa)})
	return c, os.WriteFile(arquivo, b, 0o600)
}

// lerRSA aceita o formato daqui e o do adb do Google (PKCS#8).
func lerRSA(b []byte) *rsa.PrivateKey {
	if k, err := x509.ParsePKCS1PrivateKey(b); err == nil {
		return k
	}
	k, _ := x509.ParsePKCS8PrivateKey(b)
	r, _ := k.(*rsa.PrivateKey)
	return r
}

// NovaChave cria uma chave só na memória.
func NovaChave(nome string) (*Chave, error) {
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return nil, err
	}
	return &Chave{rsa: k, nome: nome}, nil
}

// assinar responde ao desafio da TV: ela manda 20 bytes que já valem como SHA-1.
func (c *Chave) assinar(desafio []byte) ([]byte, error) {
	if len(desafio) != 20 {
		return nil, errors.New("desafio com tamanho inesperado")
	}
	return rsa.SignPKCS1v15(nil, c.rsa, crypto.SHA1, desafio)
}

// publica é a chave pública no formato do Android (RSAPublicKey do mincrypt), em
// base64, com o nome e um zero no fim.
func (c *Chave) publica() []byte {
	const palavras = 64 // 2048 bits
	n := c.rsa.N
	b32 := new(big.Int).Lsh(big.NewInt(1), 32)
	n0 := new(big.Int).ModInverse(new(big.Int).Mod(n, b32), b32)
	n0inv := uint32(new(big.Int).Sub(b32, n0).Uint64())
	rr := new(big.Int).Exp(big.NewInt(2), big.NewInt(4096), n)
	b := make([]byte, 0, 4+4+256+256+4)
	b = binary.LittleEndian.AppendUint32(b, palavras)
	b = binary.LittleEndian.AppendUint32(b, n0inv)
	b = append(b, menorPrimeiro(n)...)
	b = append(b, menorPrimeiro(rr)...)
	b = binary.LittleEndian.AppendUint32(b, uint32(c.rsa.E))
	return append([]byte(base64.StdEncoding.EncodeToString(b)+" "+c.nome), 0)
}

func menorPrimeiro(v *big.Int) []byte {
	b := v.FillBytes(make([]byte, 256))
	for i, j := 0, len(b)-1; i < j; i, j = i+1, j-1 {
		b[i], b[j] = b[j], b[i]
	}
	return b
}

// certificado leva a chave no TLS da depuração sem fio. Quem a TV confere é a
// chave, que ela guardou no pareamento; nome e datas não contam.
func (c *Chave) certificado() (tls.Certificate, error) {
	molde := &x509.Certificate{
		SerialNumber: big.NewInt(1), Subject: pkix.Name{CommonName: "Adb", Organization: []string{"Android"}, Country: []string{"US"}},
		NotBefore: time.Now().Add(-24 * time.Hour), NotAfter: time.Now().AddDate(10, 0, 0),
		IsCA: true, BasicConstraintsValid: true, KeyUsage: x509.KeyUsageCertSign | x509.KeyUsageCRLSign | x509.KeyUsageDigitalSignature,
	}
	der, err := x509.CreateCertificate(rand.Reader, molde, molde, &c.rsa.PublicKey, c.rsa)
	if err != nil {
		return tls.Certificate{}, err
	}
	return tls.Certificate{Certificate: [][]byte{der}, PrivateKey: c.rsa}, nil
}

func (c *Chave) tls() (*tls.Config, error) {
	cert, err := c.certificado()
	if err != nil {
		return nil, err
	}
	return &tls.Config{
		MinVersion: tls.VersionTLS13,
		// A TV usa um certificado feito por ela mesma: não há autoridade a conferir. No
		// pareamento, quem prova que é a TV certa é o código de 6 números (SPAKE2).
		InsecureSkipVerify:   true, //nolint:gosec
		GetClientCertificate: func(*tls.CertificateRequestInfo) (*tls.Certificate, error) { return &cert, nil },
	}, nil
}
