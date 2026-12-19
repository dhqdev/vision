/**
 * Verificação em duas etapas do painel (trazida do Ovion): antes de mostrar o painel, confere se
 * a conta já tem o app autenticador ligado e se o código foi digitado neste aparelho. Sem isso, as
 * rotas /api/superadmin/* respondem 403 ("2fa" ou "2fa_setup") e o painel não abre.
 */
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { errorMessage, logout } from "../api";
import { MarcaVision } from "../components/Marca";
import { adminApi, type Estado2fa } from "./api";
import { buildQrSvg } from "./qrCode";

const msg = (e: unknown) => {
  const m = errorMessage(e);
  return m.replace(/ \([a-z0-9_]+\)$/, "");
};

export function TelaDoPortao({ children, largo }: { children: ReactNode; largo?: boolean }) {
  return (
    <div className="adm-portao">
      <div className={`adm-portao-cartao${largo ? " largo" : ""}`}>{children}</div>
    </div>
  );
}

export function CodigosDeRecuperacao({ codigos, aoTerminar, botao = "Já guardei, abrir o painel" }: { codigos: string[]; aoTerminar: () => void; botao?: string }) {
  const [copiado, setCopiado] = useState(false);
  const copiar = () => {
    void navigator.clipboard?.writeText(codigos.join("\n")).then(() => setCopiado(true)).catch(() => undefined);
  };
  return (
    <TelaDoPortao>
      <MarcaVision tamanho={48} />
      <h1>Guarde estes códigos</h1>
      <p className="adm-portao-sub">Se perder o celular, cada código abaixo abre o painel uma vez no lugar do app. Eles não aparecem de novo.</p>
      <ol className="adm-2fa-codigos">
        {codigos.map((c) => (
          <li key={c}>
            <code>{c}</code>
          </li>
        ))}
      </ol>
      <button type="button" className="adm-portao-botao secundario" onClick={copiar}>
        {copiado ? "Copiados" : "Copiar os códigos"}
      </button>
      <button type="button" className="adm-portao-botao" onClick={aoTerminar}>
        {botao}
      </button>
    </TelaDoPortao>
  );
}

function CampoCodigo({ titulo, texto, botao, aoMandar, extra, lembrarDias = 0 }: {
  titulo: string;
  texto: string;
  botao: string;
  aoMandar: (codigo: string, lembrar: boolean) => Promise<void>;
  extra?: ReactNode;
  /** Com o servidor lembrando aparelhos (> 0), mostra a caixinha "não pedir de novo neste aparelho". */
  lembrarDias?: number;
}) {
  const [codigo, setCodigo] = useState("");
  const [lembrar, setLembrar] = useState(true);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    if (ocupado || codigo.trim().length < 6) return;
    setOcupado(true);
    setErro("");
    try {
      await aoMandar(codigo.trim(), lembrarDias > 0 && lembrar);
    } catch (x) {
      setErro(msg(x));
      setCodigo("");
    } finally {
      setOcupado(false);
    }
  };
  return (
    <form className="adm-portao-cartao adm-2fa" onSubmit={enviar}>
      <MarcaVision tamanho={48} />
      <h1>{titulo}</h1>
      <p className="adm-portao-sub">{texto}</p>
      {extra}
      <input className="adm-portao-campo adm-2fa-campo" inputMode="numeric" autoComplete="one-time-code" autoFocus maxLength={20}
        placeholder="123456" aria-label="Código" value={codigo} onChange={(e) => setCodigo(e.target.value)} />
      {lembrarDias > 0 && (
        <label className="adm-check adm-2fa-lembrar">
          <input type="checkbox" checked={lembrar} onChange={(e) => setLembrar(e.target.checked)} />
          Não pedir o código de novo neste aparelho por {lembrarDias} dias
        </label>
      )}
      {erro && <p className="adm-portao-erro" role="alert">{erro}</p>}
      <button className="adm-portao-botao" type="submit" disabled={ocupado || codigo.trim().length < 6}>
        {ocupado ? "Conferindo…" : botao}
      </button>
      <button type="button" className="adm-portao-link" onClick={() => void logout()}>
        Sair
      </button>
    </form>
  );
}

/** O QR code e a chave para o app autenticador. */
export function QrDoAutenticador({ uri, segredo }: { uri: string; segredo: string }) {
  return (
    <div className="adm-2fa-qr">
      <div className="adm-2fa-qr-img" dangerouslySetInnerHTML={{ __html: buildQrSvg(uri, 200) }} />
      <p className="adm-fraco">
        Sem câmera? Digite esta chave no app: <code className="adm-2fa-segredo">{segredo.replace(/(.{4})/g, "$1 ").trim()}</code>
      </p>
    </div>
  );
}

export function Ativar({ aoAtivar, lembrarDias, obrigatorio }: { aoAtivar: (e: Estado2fa) => void; lembrarDias?: number; obrigatorio?: boolean }) {
  const [qr, setQr] = useState<{ secret: string; uri: string } | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    adminApi.iniciar2fa().then(setQr).catch((e) => setErro(msg(e)));
  }, []);
  if (erro && !qr) {
    return (
      <TelaDoPortao>
        <MarcaVision tamanho={48} />
        <h1>Não deu certo</h1>
        <p className="adm-portao-sub">{erro}</p>
      </TelaDoPortao>
    );
  }
  const extra = qr ? <QrDoAutenticador uri={qr.uri} segredo={qr.secret} /> : <p className="adm-fraco">Gerando o QR code…</p>;
  return (
    <div className="adm-portao">
      <CampoCodigo
        titulo="Ative a verificação em duas etapas"
        texto={`${obrigatorio ? "O painel pede um código do celular além da senha. " : ""}Abra um app autenticador (Google Authenticator, Microsoft Authenticator, Authy ou 1Password), leia o QR code e digite os 6 números que aparecem.`}
        botao="Ativar"
        extra={extra}
        lembrarDias={lembrarDias}
        aoMandar={async (c, lembrar) => aoAtivar(await adminApi.ativar2fa(c, lembrar))}
      />
    </div>
  );
}

/** Mostra o painel só depois da verificação em duas etapas deste aparelho. */
export function PortaoDoisFatores({ children }: { children: (estado: Estado2fa, mudar: (e: Estado2fa) => void) => ReactNode }) {
  const [estado, setEstado] = useState<Estado2fa | null | undefined>(undefined);
  const [codigos, setCodigos] = useState<string[] | null>(null);
  const [erro, setErro] = useState("");
  useEffect(() => {
    adminApi
      .estado2fa()
      .then(setEstado)
      .catch((e) => {
        setErro(msg(e));
        setEstado(null);
      });
  }, []);

  if (codigos) return <CodigosDeRecuperacao codigos={codigos} aoTerminar={() => setCodigos(null)} />;
  if (estado === undefined) return <div className="adm-portao" aria-busy="true" />;
  if (estado === null) {
    return (
      <TelaDoPortao>
        <MarcaVision tamanho={48} />
        <h1>Não deu certo</h1>
        <p className="adm-portao-sub">{erro}</p>
        <button type="button" className="adm-portao-botao" onClick={() => location.reload()}>
          Tentar de novo
        </button>
      </TelaDoPortao>
    );
  }
  if (!estado.active && estado.required) {
    return (
      <Ativar obrigatorio lembrarDias={estado.rememberDays} aoAtivar={(e) => {
        setEstado(e);
        if (e.recoveryCodes?.length) setCodigos(e.recoveryCodes);
      }} />
    );
  }
  if (estado.active && !estado.verified) {
    return (
      <div className="adm-portao">
        <CampoCodigo
          titulo="Código do app autenticador"
          texto={estado.rememberDays
            ? "Digite os 6 números do app autenticador. Sem o celular, use um código de recuperação."
            : `Digite os 6 números do app autenticador. Vale por ${estado.passHours} horas neste aparelho. Sem o celular, use um código de recuperação.`}
          botao="Entrar no painel"
          lembrarDias={estado.rememberDays}
          aoMandar={async (c, lembrar) => setEstado(await adminApi.verificar2fa(c, lembrar))}
        />
      </div>
    );
  }
  return <>{children(estado, setEstado)}</>;
}
