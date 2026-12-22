import { esquecerAquecidos } from "../lib/aquecer";
import { IDIOMAS_DE_AUDIO, idiomaPreferido } from "../lib/idiomas";
import { useEffect, useState, type FormEvent } from "react";
import { del, errorMessage, get, logout, patch, put, setSession, updateUser, veFontes } from "../api";
import { ErrorBox, Spinner, Toast, useLoad } from "../components/ui";
import { Bandeira } from "../components/Bandeira";
import { Segmentado } from "../components/Segmentado";
import "../styles/ajustes.css";
import type { Settings, TokenPair, User } from "../types";

const QUALIDADES = [
  { valor: "4K", nome: "4K" },
  { valor: "1080p", nome: "Full HD" },
  { valor: "720p", nome: "HD" },
  { valor: "480p", nome: "SD" },
  { valor: "any", nome: "Qualquer" },
] as const;

export default function SettingsPage() {
  const settings = useLoad(() => get<Settings>("/api/settings"), []);
  const me = useLoad(() => get<User>("/api/me"), []);
  const [form, setForm] = useState<Settings | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  useEffect(() => setForm(settings.data), [settings.data]);

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!form) return;
    try {
      setForm(await patch<Settings>("/api/settings", form));
      esquecerAquecidos();
      setToast("Preferências salvas");
    } catch (err) {
      setToast(errorMessage(err));
    }
  }

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => form && setForm({ ...form, [k]: v });

  return (
    <div className="page narrow pagina-ajustes">
      <h1>Configurações</h1>
      {settings.loading && <Spinner />}
      {settings.error && <ErrorBox error={settings.error} />}
      {form && (
        <form className="card form" onSubmit={save}>
          <h2>Reprodução</h2>
          <label>
            Idiomas de legenda (em ordem, separados por vírgula)
            <input value={form.subtitleLanguages.join(", ")} onChange={(e) => set("subtitleLanguages", e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} />
          </label>
          <div className="aj-campo" role="group" aria-labelledby="aj-audio">
            <span id="aj-audio" className="aj-rotulo">Áudio preferido</span>
            <div className="aj-idiomas">
              {IDIOMAS_DE_AUDIO.map(([v, nome, dica]) => {
                const on = idiomaPreferido(form.audioLanguage) === v;
                return (
                  <button key={v} type="button" className={`aj-idioma${on ? " on" : ""}`} aria-pressed={on} title={dica} onClick={() => set("audioLanguage", v)}>
                    <Bandeira idioma={v} className="aj-bandeira" />
                    <span>{nome}</span>
                  </button>
                );
              })}
            </div>
            <small className="vs-dica-campo">Sem o idioma escolhido, o Vision toca o áudio original com legenda.</small>
          </div>
          <div className="aj-campo" role="group" aria-labelledby="aj-qualidade">
            <span id="aj-qualidade" className="aj-rotulo">Qualidade preferida</span>
            <Segmentado rotulo="Qualidade preferida" valor={form.preferredQuality || "any"} aoEscolher={(q) => set("preferredQuality", q)}
              opcoes={QUALIDADES} />
          </div>
          {veFontes() && <label>
            Ordenação das fontes
            <select value={form.streamSort} onChange={(e) => set("streamSort", e.target.value as Settings["streamSort"])}>
              <option value="auto">Automática: melhor fonte (recomendado)</option>
              <option value="addon">Ranking dos add-ons</option>
              <option value="quality">Qualidade (preferida primeiro)</option>
              <option value="seeders">Seeders</option>
              <option value="size">Tamanho</option>
            </select>
          </label>}
          <label>
            Tamanho da legenda (%)
            <input type="number" min={50} max={300} value={form.subtitleSize} onChange={(e) => set("subtitleSize", Number(e.target.value))} />
          </label>
          <label>
            Atraso da legenda (ms)
            <input type="number" min={-60000} max={60000} step={100} value={form.subtitleOffsetMs} onChange={(e) => set("subtitleOffsetMs", Number(e.target.value))} />
          </label>
          {veFontes() && <label className="check">
            <input type="checkbox" checked={form.hideP2P} onChange={(e) => set("hideP2P", e.target.checked)} /> Ocultar fontes P2P (torrent)
          </label>}
          <label className="check">
            <input type="checkbox" checked={form.autoplayNextEpisode} onChange={(e) => set("autoplayNextEpisode", e.target.checked)} /> Reproduzir o próximo episódio automaticamente
          </label>
          {veFontes() && <label className="check">
            <input type="checkbox" checked={form.preferTranscode} onChange={(e) => set("preferTranscode", e.target.checked)} /> Preferir transcodificação (ffmpeg) para MKV/HEVC
          </label>}
          <div className="toolbar">
            <button className="btn primary">Salvar</button>
            <button
              type="button"
              className="btn"
              onClick={async () => {
                setForm(await del<Settings>("/api/settings"));
                setToast("Padrões restaurados");
              }}
            >
              Restaurar padrões
            </button>
          </div>
        </form>
      )}

      {me.data && <Account user={me.data} onToast={setToast} onSaved={me.reload} />}
      <Toast message={toast} onDone={() => setToast(null)} />
    </div>
  );
}

function Account({ user, onToast, onSaved }: { user: User; onToast: (m: string) => void; onSaved: () => void }) {
  const [name, setName] = useState(user.name);
  const [email, setEmail] = useState(user.email);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");

  return (
    <>
      <form
        className="card form"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            updateUser(await patch<User>("/api/me", { name, email }));
            onSaved();
            onToast("Perfil atualizado");
          } catch (err) {
            onToast(errorMessage(err));
          }
        }}
      >
        <h2>Conta</h2>
        <p className="muted small">
          Papel: {user.role === "admin" ? "administrador" : "usuário"} · criada em {new Date(user.createdAt).toLocaleDateString("pt-BR")}
        </p>
        <label>
          Nome
          <input value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label>
          E-mail
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <button className="btn primary">Salvar perfil</button>
      </form>

      <form
        className="card form"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            setSession(await put<TokenPair>("/api/me/password", { currentPassword: current, newPassword: next }));
            setCurrent("");
            setNext("");
            onToast("Senha alterada. As outras sessões foram encerradas.");
          } catch (err) {
            onToast(errorMessage(err));
          }
        }}
      >
        <h2>Senha</h2>
        <label>
          Senha atual
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
        </label>
        <label>
          Nova senha (mínimo 8 caracteres)
          <input type="password" value={next} onChange={(e) => setNext(e.target.value)} minLength={8} autoComplete="new-password" required />
        </label>
        <button className="btn primary">Trocar senha</button>
      </form>

      <div className="card form">
        <h2>Sair / excluir conta</h2>
        <div className="toolbar">
          <button className="btn" onClick={() => logout()}>
            Sair
          </button>
          <button
            className="btn danger"
            onClick={async () => {
              const pw = prompt("Digite sua senha para excluir a conta definitivamente:");
              if (!pw) return;
              try {
                await del("/api/me", { password: pw });
                await logout();
              } catch (err) {
                onToast(errorMessage(err));
              }
            }}
          >
            Excluir conta
          </button>
        </div>
      </div>
    </>
  );
}
