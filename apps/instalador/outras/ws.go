// Package outras leva o Vision às TVs que não são Android: LG (webOS) e Samsung (Tizen).
//
// Nas duas dá para abrir o Vision no navegador da TV só aceitando um pedido na tela, sem
// modo desenvolvedor: são os mesmos protocolos que os apps de celular das marcas usam. Na
// LG dá também para instalar o app, pelo modo desenvolvedor.
package outras

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"errors"
	"net/http"
	"net/url"
	"time"

	"github.com/coder/websocket"
)

var (
	// ErrRecusada: a pessoa não aceitou (ou não viu) o pedido na tela da TV.
	ErrRecusada = errors.New("a TV não permitiu")
	// ErrSemResposta: a TV não respondeu nas portas dela.
	ErrSemResposta = errors.New("a TV não respondeu")
)

// EsperaAceite é quanto esperar a pessoa aceitar na TV.
var EsperaAceite = 75 * time.Second

type conversa struct{ c *websocket.Conn }

func conectar(ctx context.Context, endereco string) (conversa, error) {
	ctx, fim := context.WithTimeout(ctx, 8*time.Second)
	defer fim()
	cliente := &http.Client{Transport: &http.Transport{
		Proxy: nil,
		TLSClientConfig: &tls.Config{
			// Cada TV faz o próprio certificado, e as antigas só falam TLS velho. É a rede de
			// casa, com a TV que a pessoa escolheu.
			InsecureSkipVerify: true, MinVersion: tls.VersionTLS10, //nolint:gosec
			CipherSuites: cifras(),
		},
	}}
	c, _, err := websocket.Dial(ctx, endereco, &websocket.DialOptions{HTTPClient: cliente})
	if err != nil {
		return conversa{}, errors.Join(ErrSemResposta, err)
	}
	c.SetReadLimit(1 << 20)
	return conversa{c}, nil
}

// cifras: as de hoje e as antigas (RSA e CBC), que as TVs de 2014 a 2018 pedem.
func cifras() []uint16 {
	var l []uint16
	for _, s := range tls.CipherSuites() {
		l = append(l, s.ID)
	}
	for _, s := range tls.InsecureCipherSuites() {
		l = append(l, s.ID)
	}
	return l
}

func (k conversa) mandar(ctx context.Context, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return k.c.Write(ctx, websocket.MessageText, b)
}

// ler espera a próxima mensagem da TV.
func (k conversa) ler(ctx context.Context, v any) error {
	for {
		_, b, err := k.c.Read(ctx)
		if err != nil {
			return err
		}
		if json.Unmarshal(b, v) == nil {
			return nil
		}
	}
}

func (k conversa) fechar() { _ = k.c.Close(websocket.StatusNormalClosure, "") }

// ComMarca põe ?tv=<marca> no endereço: o Vision já abre no modo TV.
func ComMarca(endereco, marca string) string {
	u, err := url.Parse(endereco)
	if err != nil {
		return endereco
	}
	q := u.Query()
	q.Set("tv", marca)
	u.RawQuery = q.Encode()
	if u.Path == "" {
		u.Path = "/"
	}
	return u.String()
}
