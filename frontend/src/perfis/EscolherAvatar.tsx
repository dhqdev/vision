/**
 * A escolha de avatar: abas com as categorias (Heróis, Turma, Aventura, Bichos,
 * Monstrinhos, Robôs, Espaço) e a grade só da aba aberta, para a TV antiga não
 * carregar os 150 desenhos de uma vez.
 */
import { useState, type CSSProperties } from 'react';
import { CATEGORIAS_AVATAR, avatarUrl } from './perfis';
import './EscolherAvatar.css';

function abaDe(avatar: string): number {
  for (let i = 0; i < CATEGORIAS_AVATAR.length; i++) {
    const lista = CATEGORIAS_AVATAR[i].avatares;
    for (let j = 0; j < lista.length; j++) if (lista[j].id === avatar) return i;
  }
  return 0;
}

export function EscolherAvatar({ valor, aoEscolher, classeGrade, comAtraso = false }: {
  valor: string;
  aoEscolher: (id: string) => void;
  /** A classe da grade de cada tela (perfis-avatares, onb-avatares). */
  classeGrade: string;
  /** Passa o índice de cada avatar em --k, para a entrada em cascata do onboarding. */
  comAtraso?: boolean;
}) {
  const [aba, setAba] = useState(() => abaDe(valor));
  const categoria = CATEGORIAS_AVATAR[aba];
  return (
    <div className="av-escolha">
      <div className="av-abas" role="tablist" aria-label="Tipos de avatar">
        {CATEGORIAS_AVATAR.map((c, i) => (
          <button key={c.id} type="button" role="tab" aria-selected={i === aba} data-focusable="true"
            className={`av-aba${i === aba ? ' on' : ''}`} onClick={() => setAba(i)}>
            {c.nome}<span>{c.avatares.length}</span>
          </button>
        ))}
      </div>
      <div key={categoria.id} className={classeGrade} role="radiogroup" aria-label={`Avatar: ${categoria.nome}`}>
        {categoria.avatares.map((a, k) => (
          <button key={a.id} type="button" role="radio" aria-checked={a.id === valor} aria-label={a.nome} title={a.nome}
            className={a.id === valor ? 'on' : ''} data-focusable="true"
            style={comAtraso ? ({ '--k': k } as CSSProperties) : undefined}
            onClick={() => aoEscolher(a.id)}>
            <img src={avatarUrl(a.id)} alt="" width={64} height={64} draggable={false} />
          </button>
        ))}
      </div>
    </div>
  );
}
