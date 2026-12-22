// Package pacotes guarda os apps que vão para a TV. Vêm dentro do instalador (montados
// antes dele no release) e, se o servidor tiver um mais novo, são baixados de lá.
package pacotes

import (
	"context"
	"crypto/sha256"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"time"
)

// Os arquivos VisionTV.apk, VisionTV-LG.ipk e apps.json entram aqui na hora de montar
// (apps/montar.sh); no repositório só há este código.
//
//go:embed *
var dentro embed.FS

// Nomes no servidor (em /apps/) e aqui dentro.
const (
	NomeAPK   = "VisionTV.apk"
	NomeIPK   = "VisionTV-LG.ipk"
	NomeFicha = "apps.json"
)

// App é um pacote pronto para mandar.
type App struct {
	Dados  []byte
	Codigo int    // versionCode do APK
	Nome   string // versão para gente ler
}

// Ficha é o apps.json, que diz o que há no servidor.
type Ficha struct {
	APK Item `json:"apk"`
	IPK Item `json:"ipk"`
}

// Item da Ficha.
type Item struct {
	Codigo int    `json:"codigo"`
	Versao string `json:"versao"`
	SHA256 string `json:"sha256"`
}

func daqui(nome string, i Item) App {
	b, _ := dentro.ReadFile(nome)
	return App{Dados: b, Codigo: i.Codigo, Nome: i.Versao}
}

// Pegar devolve o app mais novo que der: o do servidor, se for mais novo que o daqui.
func Pegar(ctx context.Context, site, nome string) (App, error) {
	var minha Ficha
	b, _ := dentro.ReadFile(NomeFicha)
	_ = json.Unmarshal(b, &minha)
	item := func(f Ficha) Item {
		if nome == NomeAPK {
			return f.APK
		}
		return f.IPK
	}
	meu := daqui(nome, item(minha))
	base := strings.TrimRight(site, "/") + "/apps/"

	var dela Ficha
	b, err := baixar(ctx, base+NomeFicha, 4*time.Second, 64<<10)
	if err == nil && json.Unmarshal(b, &dela) == nil {
		i := item(dela)
		if len(meu.Dados) == 0 || i.Codigo > meu.Codigo {
			if b, err := baixar(ctx, base+nome, time.Minute, 64<<20); err == nil && confere(b, i.SHA256) {
				return App{Dados: b, Codigo: i.Codigo, Nome: i.Versao}, nil
			}
		}
	}
	if len(meu.Dados) == 0 {
		return App{}, errors.New("não deu para baixar o app do Vision")
	}
	return meu, nil
}

func confere(b []byte, soma string) bool {
	s := sha256.Sum256(b)
	return soma != "" && strings.EqualFold(hex.EncodeToString(s[:]), soma)
}

func baixar(ctx context.Context, endereco string, limite time.Duration, maior int64) ([]byte, error) {
	ctx, fim := context.WithTimeout(ctx, limite)
	defer fim()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, endereco, nil)
	if err != nil {
		return nil, err
	}
	r, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer r.Body.Close()
	if r.StatusCode != http.StatusOK {
		return nil, errors.New(r.Status)
	}
	return io.ReadAll(io.LimitReader(r.Body, maior))
}
