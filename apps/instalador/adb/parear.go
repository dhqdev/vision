package adb

import (
	"bytes"
	"context"
	"crypto/aes"
	"crypto/cipher"
	"crypto/hkdf"
	"crypto/sha256"
	"crypto/tls"
	"encoding/binary"
	"errors"
	"fmt"
	"io"
	"net"
	"time"
)

// Pareamento da "Depuração sem fio" (Android 11+): a TV mostra um código de 6
// números e uma porta; os dois lados provam que sabem o código e trocam as chaves.

const (
	pacoteSpake2  = 0
	pacotePessoa  = 1
	tamanhoPessoa = 8192
)

// ErrCodigo: o código digitado não é o que está na TV.
var ErrCodigo = errors.New("código errado")

// Parear registra a chave deste computador na TV.
func Parear(ctx context.Context, endereco, codigo string, chave *Chave) error {
	conf, err := chave.tls()
	if err != nil {
		return err
	}
	ctx, fim := context.WithTimeout(ctx, 20*time.Second)
	defer fim()
	bruto, err := (&net.Dialer{Timeout: 6 * time.Second}).DialContext(ctx, "tcp", endereco)
	if err != nil {
		return fmt.Errorf("a TV não respondeu em %s: %w", endereco, err)
	}
	defer bruto.Close()
	prazo, _ := ctx.Deadline()
	_ = bruto.SetDeadline(prazo)
	c := tls.Client(bruto, conf)
	if err := c.HandshakeContext(ctx); err != nil {
		return fmt.Errorf("a TV recusou o pareamento: %w", err)
	}
	dados := make([]byte, tamanhoPessoa) // tipo 0: uma chave pública do ADB
	copy(dados[1:], chave.publica())
	_, err = trocarChaves(c, true, codigo, dados)
	return err
}

// trocarChaves é a conversa inteira, igual dos dois lados. Devolve o que o outro mandou.
func trocarChaves(c *tls.Conn, cliente bool, codigo string, meus []byte) ([]byte, error) {
	estado := c.ConnectionState()
	// O rótulo leva o zero do fim, como no código do Android (sizeof de uma string de C).
	extra, err := estado.ExportKeyingMaterial("adb-label\x00", nil, 64)
	if err != nil {
		return nil, err
	}
	s, err := novoSpake2(cliente, append([]byte(codigo), extra...))
	if err != nil {
		return nil, err
	}
	if err := mandarPacote(c, pacoteSpake2, s.minha); err != nil {
		return nil, err
	}
	dela, err := lerPacote(c, pacoteSpake2)
	if err != nil {
		return nil, err
	}
	segredo, err := s.chave(dela)
	if err != nil {
		return nil, err
	}
	k, err := hkdf.Key(sha256.New, segredo, nil, "adb pairing_auth aes-128-gcm key", 16)
	if err != nil {
		return nil, err
	}
	bloco, err := aes.NewCipher(k)
	if err != nil {
		return nil, err
	}
	gcm, err := cipher.NewGCM(bloco)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, gcm.NonceSize()) // o contador das mensagens, que aqui é sempre a primeira
	if err := mandarPacote(c, pacotePessoa, gcm.Seal(nil, nonce, meus, nil)); err != nil {
		return nil, err
	}
	fechado, err := lerPacote(c, pacotePessoa)
	if err != nil {
		// Código errado: a TV não consegue abrir o que mandamos e desliga.
		return nil, ErrCodigo
	}
	aberto, err := gcm.Open(nil, nonce, fechado, nil)
	if err != nil {
		return nil, ErrCodigo
	}
	return aberto, nil
}

func mandarPacote(w io.Writer, tipo byte, dados []byte) error {
	var b bytes.Buffer
	b.Write([]byte{1, tipo}) // versão 1
	_ = binary.Write(&b, binary.BigEndian, uint32(len(dados)))
	b.Write(dados)
	_, err := w.Write(b.Bytes())
	return err
}

func lerPacote(r io.Reader, tipo byte) ([]byte, error) {
	var cab [6]byte
	if _, err := io.ReadFull(r, cab[:]); err != nil {
		return nil, err
	}
	n := binary.BigEndian.Uint32(cab[2:])
	if cab[1] != tipo || n == 0 || n > 2*tamanhoPessoa {
		return nil, fmt.Errorf("resposta de pareamento inesperada (tipo %d, %d bytes)", cab[1], n)
	}
	b := make([]byte, n)
	_, err := io.ReadFull(r, b)
	return b, err
}
