package outras

import (
	"context"
	"errors"
	"fmt"
	"time"
)

// AppLG é o id do app do Vision na LG (apps/webos/appinfo.json).
const AppLG = "com.tekvosoft.vision"

type mensagemLG struct {
	Type    string `json:"type"`
	ID      string `json:"id"`
	Error   string `json:"error"`
	Payload struct {
		ClientKey   string `json:"client-key"`
		ReturnValue *bool  `json:"returnValue"`
	} `json:"payload"`
}

// AbrirLG abre o Vision na TV: o app, se estiver instalado, ou o navegador dela. Na
// primeira vez a TV pergunta se aceita (aoPedir). Devolve a chave para não perguntar mais.
func AbrirLG(ctx context.Context, ip, site, chave string, aoPedir func()) (noApp bool, nova string, err error) {
	return abrirLG(ctx, []string{"wss://" + ip + ":3001/", "ws://" + ip + ":3000/"}, site, chave, aoPedir)
}

func abrirLG(ctx context.Context, enderecos []string, site, chave string, aoPedir func()) (noApp bool, nova string, err error) {
	var k conversa
	for _, e := range enderecos {
		if k, err = conectar(ctx, e); err == nil {
			break
		}
	}
	if err != nil {
		return false, "", err
	}
	defer k.fechar()

	carga := map[string]any{
		"forcePairing": false, "pairingType": "PROMPT",
		"manifest": map[string]any{
			"manifestVersion": 1, "appVersion": "1.0", "appId": "com.tekvosoft.vision.instalador", "vendorId": "com.tekvosoft",
			"localizedAppNames": map[string]string{"": "Vision"},
			"permissions":       []string{"LAUNCH", "LAUNCH_WEBAPP", "APP_TO_APP"},
		},
	}
	if chave != "" {
		carga["client-key"] = chave
	}
	if err := k.mandar(ctx, map[string]any{"type": "register", "id": "registrar", "payload": carga}); err != nil {
		return false, "", err
	}
	espera, fim := context.WithTimeout(ctx, EsperaAceite)
	defer fim()
	for {
		var m mensagemLG
		if err := k.ler(espera, &m); err != nil {
			if ctx.Err() != nil {
				return false, "", ctx.Err()
			}
			return false, "", ErrRecusada
		}
		if m.Type == "registered" {
			nova = m.Payload.ClientKey
			break
		}
		if m.Type == "error" {
			return false, "", ErrRecusada
		}
		// "response" com o pairingType: a TV está perguntando.
		if aoPedir != nil {
			aoPedir()
		}
	}

	pedir := func(id, uri string, carga any) error {
		ctx, fim := context.WithTimeout(ctx, 12*time.Second)
		defer fim()
		if err := k.mandar(ctx, map[string]any{"type": "request", "id": id, "uri": uri, "payload": carga}); err != nil {
			return err
		}
		for {
			var m mensagemLG
			if err := k.ler(ctx, &m); err != nil {
				return err
			}
			if m.ID != id {
				continue
			}
			if m.Type != "response" || (m.Payload.ReturnValue != nil && !*m.Payload.ReturnValue) {
				return fmt.Errorf("a TV respondeu: %s", m.Error)
			}
			return nil
		}
	}
	if pedir("app", "ssap://system.launcher/launch", map[string]string{"id": AppLG}) == nil {
		return true, nova, nil
	}
	if err := pedir("site", "ssap://system.launcher/open", map[string]string{"target": ComMarca(site, "webos")}); err != nil {
		return false, nova, errors.Join(errors.New("a TV não abriu o navegador"), err)
	}
	return false, nova, nil
}
