package outras

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"
)

type mensagemSamsung struct {
	Event string          `json:"event"`
	Data  json.RawMessage `json:"data"`
}

// AbrirSamsung abre o Vision no navegador da TV Samsung (2016 em diante). Na primeira vez
// ela pergunta se permite (aoPedir). Devolve a chave para não perguntar mais.
func AbrirSamsung(ctx context.Context, ip, site, chave string, aoPedir func()) (nova string, err error) {
	return abrirSamsung(ctx, []string{"wss://" + ip + ":8002", "ws://" + ip + ":8001"}, site, chave, aoPedir)
}

func abrirSamsung(ctx context.Context, enderecos []string, site, chave string, aoPedir func()) (nova string, err error) {
	q := url.Values{"name": {base64.StdEncoding.EncodeToString([]byte("Vision"))}}
	if chave != "" {
		q.Set("token", chave)
	}
	var k conversa
	for _, e := range enderecos {
		if k, err = conectar(ctx, e+"/api/v2/channels/samsung.remote.control?"+q.Encode()); err == nil {
			break
		}
	}
	if err != nil {
		return "", err
	}
	defer k.fechar()

	espera, fim := context.WithTimeout(ctx, EsperaAceite)
	defer fim()
	// Quem já é conhecido entra na hora; se a TV ficar quieta, é porque está perguntando.
	pediu := time.AfterFunc(900*time.Millisecond, func() {
		if aoPedir != nil {
			aoPedir()
		}
	})
	for nova == "" {
		var m mensagemSamsung
		if err := k.ler(espera, &m); err != nil {
			pediu.Stop()
			if ctx.Err() != nil {
				return "", ctx.Err()
			}
			return "", ErrRecusada
		}
		switch m.Event {
		case "ms.channel.connect":
			var d struct {
				Token json.RawMessage `json:"token"` // texto ou número, conforme o ano
			}
			_ = json.Unmarshal(m.Data, &d)
			if nova = strings.Trim(string(d.Token), `"`); nova == "" || nova == "null" {
				nova = chave
			}
			if nova == "" {
				nova = "-" // a TV aceitou e não usa chave
			}
		case "ms.channel.unauthorized", "ms.channel.timeOut":
			pediu.Stop()
			return "", ErrRecusada
		}
	}
	pediu.Stop()

	err = k.mandar(ctx, map[string]any{"method": "ms.channel.emit", "params": map[string]any{
		"event": "ed.apps.launch", "to": "host",
		"data": map[string]string{"appId": "org.tizen.browser", "action_type": "NATIVE_LAUNCH", "metaTag": ComMarca(site, "tizen")},
	}})
	if err != nil {
		return nova, err
	}
	// A TV responde com o código (200 deu certo). Há modelo que não responde nada: segue.
	resposta, acabou := context.WithTimeout(ctx, 6*time.Second)
	defer acabou()
	for {
		var m mensagemSamsung
		if k.ler(resposta, &m) != nil {
			return nova, nil
		}
		if m.Event != "ed.apps.launch" {
			continue
		}
		if n, err := strconv.Atoi(strings.Trim(string(m.Data), `"`)); err == nil && n != 200 {
			return nova, fmt.Errorf("a TV não abriu o navegador (código %d)", n)
		}
		return nova, nil
	}
}
