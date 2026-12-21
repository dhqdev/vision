/**
 * A grade de gêneros com capa (onboarding e Ajustes). Quem usa guarda a
 * escolha: no onboarding, ao continuar; nos Ajustes, a cada toque.
 */
import type { CSSProperties } from 'react';
import { GENEROS } from './generos';
import { useCapasGeneros } from './capasGeneros';
import './onboarding.css';

export function GradeGeneros({ escolhidos, aoAlternar }: { escolhidos: string[]; aoAlternar: (id: string) => void }) {
  const capas = useCapasGeneros();
  return (
    <div className="onb-generos">
      {GENEROS.map((g, k) => {
        const on = escolhidos.includes(g.id);
        const capa = capas[g.id];
        return (
          <button key={g.id} type="button" aria-pressed={on} data-focusable="true"
            className={`onb-genero ${on ? 'on' : ''} ${capa ? 'com-capa' : ''}`}
            style={{ '--a': g.cor[0], '--b': g.cor[1], '--k': k } as CSSProperties}
            onClick={() => aoAlternar(g.id)}>
            {capa && <img className="onb-genero-capa" src={capa} alt="" draggable={false} referrerPolicy="no-referrer" />}
            <span className="onb-genero-nome">{g.nome}</span>
            <span className="onb-genero-marca" aria-hidden="true"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg></span>
          </button>
        );
      })}
    </div>
  );
}
