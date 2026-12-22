package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
)

// abrirJanela mostra a página como um programa, sem barra de endereço, usando o navegador
// que o computador já tem (o Edge vem em todo Windows). Sem nenhum deles, abre no navegador
// padrão, numa aba comum.
func abrirJanela(endereco, pasta string) error {
	opcoes := []string{
		"--app=" + endereco, "--user-data-dir=" + filepath.Join(pasta, "janela"), "--window-size=1120,800",
		"--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync", "--hide-crash-restore-bubble",
		"--disable-features=Translate",
	}
	for _, prog := range navegadores() {
		if caminho, err := exec.LookPath(prog); err == nil {
			c := exec.Command(caminho, opcoes...)
			if c.Start() == nil {
				go func() { _ = c.Wait() }()
				return nil
			}
		}
	}
	switch runtime.GOOS {
	case "windows":
		return exec.Command("rundll32", "url.dll,FileProtocolHandler", endereco).Start()
	case "darwin":
		return exec.Command("open", endereco).Start()
	}
	return exec.Command("xdg-open", endereco).Start()
}

func navegadores() []string {
	switch runtime.GOOS {
	case "windows":
		var l []string
		for _, v := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			if b := os.Getenv(v); b != "" {
				l = append(l, filepath.Join(b, `Microsoft\Edge\Application\msedge.exe`), filepath.Join(b, `Google\Chrome\Application\chrome.exe`))
			}
		}
		return l
	case "darwin":
		return []string{
			"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
			"/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
			"/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
		}
	}
	return []string{"google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge", "brave-browser"}
}
