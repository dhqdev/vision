/** Pede o PIN de 4 números do perfil (entrar, sair do Kids, editar, gerenciar). Conferido no servidor. */
import { useEffect, useRef, useState } from 'react';
import { conferirPin, type Perfil } from './perfis';
import { pecasDaTv } from '../tv/pecas';

export function PedirCodigo({ perfil, motivo, aoConfirmar, aoCancelar }: {
  perfil: Perfil;
  motivo: string;
  aoConfirmar: () => void;
  aoCancelar: () => void;
}) {
  const [codigo, setCodigo] = useState('');
  const [erro, setErro] = useState(false);
  const [conferindo, setConferindo] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  useEffect(() => { campo.current?.focus(); }, []);

  const enviar = async (valor = codigo) => {
    if (valor.length !== 4 || conferindo) return;
    setConferindo(true);
    const ok = await conferirPin(perfil.id, valor);
    setConferindo(false);
    if (ok) { aoConfirmar(); return; }
    setErro(true);
    setCodigo('');
    campo.current?.focus();
  };

  const mudar = (v: string) => {
    setCodigo(v);
    setErro(false);
    if (v.length === 4) void enviar(v);
  };

  const PinTv = pecasDaTv.Pin;
  if (PinTv) return <PinTv titulo={`PIN do perfil ${perfil.name}`} motivo={motivo} codigo={codigo} erro={erro} conferindo={conferindo} aoMudar={mudar} aoCancelar={aoCancelar} />;
  return (
    <div className="perfis-caixa perfis-codigo">
      <h1 id="perfis-titulo">PIN do perfil {perfil.name}</h1>
      <p className="perfis-sub">{motivo}</p>
      <input
        ref={campo}
        className="perfis-codigo-campo"
        type="password"
        inputMode="numeric"
        pattern="[0-9]*"
        autoComplete="off"
        maxLength={4}
        placeholder="••••"
        value={codigo}
        disabled={conferindo}
        onChange={(e) => mudar(e.target.value.replace(/\D/g, '').slice(0, 4))}
        onKeyDown={(e) => { if (e.key === 'Enter') void enviar(); }}
      />
      <p className="perfis-aviso" role="alert">{erro ? 'PIN errado. Tente de novo.' : ''}</p>
      <div className="perfis-acoes">
        <button type="button" className="perfis-botao principal" disabled={codigo.length !== 4 || conferindo} onClick={() => void enviar()}>Confirmar</button>
        <button type="button" className="perfis-botao" onClick={aoCancelar}>Cancelar</button>
      </div>
    </div>
  );
}
