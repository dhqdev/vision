/**
 * Épocas do ano: cada data comemorativa ganha o clima dela no app (neve no
 * Natal, confete no Ano-Novo e no Carnaval, balões no Dia das Crianças...;
 * veja temas.ts). O clima começa uns dias antes da data (uma semana, quase
 * sempre; o Natal o mês de dezembro inteiro e a Festa Junina o mês de junho)
 * e fica até o dia. Quando duas se cruzam, vale a que chega primeiro. Fora
 * delas, o app fica sem enfeites.
 *
 * Para ver uma época fora da data: ?epoca=natal (ou ?epoca=padrao).
 */
export type Epoca =
  | 'ano-novo' | 'carnaval' | 'pascoa' | 'maes' | 'namorados'
  | 'junina' | 'pais' | 'criancas' | 'halloween' | 'natal' | 'padrao';

export const EPOCAS: Exclude<Epoca, 'padrao'>[] = [
  'ano-novo', 'carnaval', 'pascoa', 'maes', 'namorados', 'junina', 'pais', 'criancas', 'halloween', 'natal',
];

const DIA = 86_400_000;

/** Quantos dias antes da data o clima aparece. */
const ANTECEDENCIA: Record<Exclude<Epoca, 'padrao'>, number> = {
  'ano-novo': 6,   // do dia 26 de dezembro à virada
  carnaval: 7,
  pascoa: 7,       // a Semana Santa
  maes: 7,
  namorados: 7,
  junina: 23,      // junho inteiro (depois do Dia dos Namorados)
  pais: 7,
  criancas: 7,
  halloween: 7,
  natal: 24,       // dezembro inteiro
};

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher, calendário gregoriano). */
export function pascoa(ano: number): Date {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes, dia);
}

/** n-ésimo domingo do mês (mês de 0 a 11). */
function domingo(ano: number, mes: number, n: number): Date {
  const primeiro = new Date(ano, mes, 1).getDay();
  return new Date(ano, mes, 1 + ((7 - primeiro) % 7) + 7 * (n - 1));
}

/** Dia da data (e até que dia os enfeites ficam) num ano. */
function datas(e: Exclude<Epoca, 'padrao'>, ano: number): { dia: Date; ate: Date } {
  const mais = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  switch (e) {
    case 'ano-novo': { const d = new Date(ano, 0, 1); return { dia: d, ate: d }; }
    case 'carnaval': { const d = mais(pascoa(ano), -47); return { dia: d, ate: mais(d, 1) }; } // até a Quarta de Cinzas
    case 'pascoa': { const d = pascoa(ano); return { dia: d, ate: d }; }
    case 'maes': { const d = domingo(ano, 4, 2); return { dia: d, ate: d }; }
    case 'namorados': { const d = new Date(ano, 5, 12); return { dia: d, ate: d }; }
    case 'junina': return { dia: new Date(ano, 5, 24), ate: new Date(ano, 5, 30) };
    case 'pais': { const d = domingo(ano, 7, 2); return { dia: d, ate: d }; }
    case 'criancas': { const d = new Date(ano, 9, 12); return { dia: d, ate: d }; }
    case 'halloween': { const d = new Date(ano, 9, 31); return { dia: d, ate: d }; }
    case 'natal': { const d = new Date(ano, 11, 25); return { dia: d, ate: d }; }
  }
}

/** A época da data `agora`: a que está nos seus dias de enfeite e chega primeiro. */
export function epocaEm(agora: Date): Epoca {
  const hoje = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate()).getTime();
  let melhor: { e: Epoca; dia: number } | null = null;
  for (const e of EPOCAS) {
    for (const ano of [agora.getFullYear() - 1, agora.getFullYear(), agora.getFullYear() + 1]) {
      const { dia, ate } = datas(e, ano);
      const inicio = dia.getTime() - ANTECEDENCIA[e] * DIA;
      if (hoje < inicio || hoje > ate.getTime()) continue;
      if (!melhor || dia.getTime() < melhor.dia) melhor = { e, dia: dia.getTime() };
    }
  }
  return melhor?.e ?? 'padrao';
}

/** A época de agora, ou a pedida no endereço (?epoca=). */
export function epocaAtual(): Epoca {
  try {
    const pedida = new URLSearchParams(location.search).get('epoca');
    if (pedida && (pedida === 'padrao' || (EPOCAS as string[]).includes(pedida))) return pedida as Epoca;
  } catch { /* sem location */ }
  return epocaEm(new Date());
}

/** Ano que aparece nos enfeites de Ano Novo (em dezembro, o que vem). */
export function anoDoReveillon(agora = new Date()): number {
  return agora.getMonth() === 11 ? agora.getFullYear() + 1 : agora.getFullYear();
}
