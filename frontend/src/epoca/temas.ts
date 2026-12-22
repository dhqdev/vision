/**
 * O clima de cada data comemorativa, tudo em pixel: o que cai (ou sobe) na
 * tela e se junta no alto das barras, o varal pendurado embaixo da navegação,
 * o enfeite em cima da marca, a cena do rodapé e a cor do fundo.
 *
 * Desenhos: cada linha é uma fileira de pixels; cada letra, uma cor (o mapa
 * `cores` de cada desenho); ponto é vazio.
 */
import type { Epoca } from './epocas';

export type Clima = Exclude<Epoca, 'padrao'>;

export interface Desenho { arte: string[]; cores: Record<string, string> }

export interface EspecParticula {
  tipo: 'neve' | 'confete' | 'desenho' | 'faisca';
  /** Chance relativa entre as partículas do tema. */
  peso: number;
  cores?: string[];
  desenhos?: Desenho[];
  /** Tamanho do pixel do desenho, em px da tela. */
  celula?: number;
  /** Gira no ar como folha (a altura encolhe e cresce). */
  vira?: boolean;
  /** Sobe em vez de cair (balões, faíscas da fogueira). */
  sobe?: boolean;
  /** Velocidade, em px por segundo. */
  vel?: [number, number];
}

export interface PecaCena { d: Desenho; celula: number; classe?: string }

export interface Tema {
  nome: string;
  descricao: string;
  /** Área da tela (px²) por partícula, e o máximo delas. */
  densidade: number;
  max: number;
  particulas: EspecParticula[];
  /** O que cai se junta no alto das barras e no chão do rodapé. */
  acumula: boolean;
  /** Neve macia (redonda, esfumada, em profundidades) em vez de pixel: só o Natal. */
  neveMacia?: boolean;
  /** Fogos de artifício estourando no alto (cores). */
  fogos?: string[];
  varal: { tipo: 'luzes' | 'bandeirinhas' | 'coracoes'; cores: string[]; fio: string };
  enfeite: Desenho & { largura: number; classe?: string };
  cena: { grupos: [PecaCena[], PecaCena[], PecaCena[]]; chao: [string, string] };
  /** As duas manchas de cor do fundo. */
  fundo: [string, string];
}

/** Troca uma letra por outra cor (variações do mesmo desenho). */
const pintar = (d: Desenho, troca: Record<string, string>): Desenho => ({ arte: d.arte, cores: { ...d.cores, ...troca } });
/** Um desenho por cor: a letra X vira cada uma das cores. */
const emCores = (arte: string[], cores: string[], extra: Record<string, string> = {}): Desenho[] =>
  cores.map((c) => ({ arte, cores: { X: c, ...extra } }));

/* ───────────── partículas ───────────── */

const PETALA = ['XX.', 'XXX', '.XX'];
const CORACAO = ['.X.X.', 'XXXXX', 'XXXXX', '.XXX.', '..X..'];
const FOLHA = ['..XX', '.XXX', 'XXX.', 'X...'];
const ESTRELINHA = ['.X.', 'XXX', '.X.'];
const BALAO = ['.XXX.', 'XXXXX', 'XHXXX', 'XXXXX', '.XXX.', '..X..', '..S..', '...S.', '..S..', '.S...'];

/* ───────────── enfeites da marca ───────────── */

const GORRO: Desenho = {
  arte: [
    '..........WW..', '.........WWWW.', '......RRRWWWW.', '.....RRRRRWW..', '....RRRRRRRD..', '...RRRRRRRRD..',
    '..RRRRRRRRRRD.', '..RRRRRRRRRRD.', '.WWWWWWWWWWWWW', 'WWWWWWWWWWWWWW', '.SSSSSSSSSSSS.',
  ],
  cores: { R: '#e23b3b', D: '#a51f2a', W: '#ffffff', S: '#d6dee8' },
};
const CHAPEU_FESTA: Desenho = {
  arte: ['....WW....', '...WWWW...', '....YY....', '...YPPY...', '...YYYY...', '..YYPPYY..', '..YYYYYY..', '.YYYPPYYY.', '.YYYYYYYY.', 'PPPPPPPPPP'],
  cores: { W: '#ffffff', Y: '#f6c453', P: '#a855f7' },
};
const COCAR: Desenho = {
  arte: ['..G...Y...P..', '.GGG.YYY.PPP.', '.GGG.YYY.PPP.', '.GGG.YYY.PPP.', '..G...Y...P..', '..G...Y...P..', 'KKKKKKKKKKKKK', 'KBKKKBKKKBKKK'],
  cores: { G: '#22c55e', Y: '#facc15', P: '#ec4899', K: '#f6c453', B: '#3b82f6' },
};
const ORELHAS: Desenho = {
  arte: ['.WW....WW.', 'WPPW..WPPW', 'WPPW..WPPW', 'WPPW..WPPW', 'WPPW..WPPW', '.WPW..WPW.', '.WWW..WWW.', '..WWWWWW..'],
  cores: { W: '#ffffff', P: '#f9a8d4' },
};
const FLOR: Desenho = {
  arte: ['..PP.PP..', '.PPPPPPP.', 'PPPYYYPPP', '.PPYYYPP.', 'PPPYYYPPP', '.PPPPPPP.', '..PP.PP..'],
  cores: { P: '#f472b6', Y: '#facc15' },
};
const CORACAO_GRANDE: Desenho = {
  arte: ['.RR...RR.', 'RLRR.RRRR', 'RLRRRRRRR', 'RRRRRRRRR', '.RRRRRRR.', '..RRRRR..', '...RRR...', '....R....'],
  cores: { R: '#ef3b5d', L: '#ffb3c1' },
};
const CHAPEU_PALHA: Desenho = {
  arte: ['.....YYYYYY.....', '....YYDYYDYY....', '....YYYYYYYY....', '....RRRRRRRR....', '..YYYYYYYYYYYY..', 'YYDYYYYDYYYYDYYY', '.YYYYYYYYYYYYYY.'],
  cores: { Y: '#e8c26a', D: '#b8913f', R: '#e23b3b' },
};
const BONE: Desenho = {
  arte: ['....BBBBB.....', '...BBBBBBB....', '..BBBWWBBBB...', '..BBBBBBBBB...', '..BBBBBBBBB...', '..DDDDDDDDDDDD', '..........DDDD'],
  cores: { B: '#3b82f6', D: '#1e40af', W: '#ffffff' },
};
const BONE_HELICE: Desenho = {
  arte: ['RRRR.K.YYYY', '....KKK....', '.....K.....', '...RRYYB...', '..RRRYYBB..', '.RRRRYYBBB.', '.GGGGGGGGGG'],
  cores: { R: '#ef4444', Y: '#facc15', B: '#3b82f6', G: '#22c55e', K: '#1f2937' },
};
const CHAPEU_BRUXA: Desenho = {
  arte: [
    '.........KK...', '........KKK...', '.......KKKK...', '......KKKK....', '.....KKKKK....', '.....KKKKK....',
    '....KKKKKKK...', '....OOOOOOO...', '....KKKKKKK...', 'KKKKKKKKKKKKKK', '.KKKKKKKKKKKK.',
  ],
  cores: { K: '#3b2350', O: '#ff8a1f' },
};

/* ───────────── cenas do rodapé ───────────── */

const PINHEIRO: Desenho = {
  arte: [
    '.....Y.....', '....YGY....', '....GGG....', '...GGDGG...', '....GRG....', '...GGGGG...', '..GGDGGBG..', '...GGGGG...',
    '..GYGGGDG..', '.GGGGDGGRG.', '..GGGGGGG..', '.GDGGBGGGG.', 'GGGGGGGDGGG', '.....T.....', '.....T.....',
  ],
  cores: { G: '#2f9e5b', D: '#23784a', Y: '#ffd24d', R: '#e23b3b', B: '#4da3ff', T: '#7a4a2a' },
};
const BONECO: Desenho = {
  arte: ['...KKK...', '...KKK...', '..KKKKK..', '..WWWWW..', '.WWKWKWW.', '.WWWOOWW.', '..WWWWW..', '.RRRRRRR.', 'WWWWRWWWW', 'WWWWKWWWW', 'WWWWWWWWW', 'SWWWKWWWS', '.SSSSSSS.'],
  cores: { K: '#1b1b22', W: '#ffffff', O: '#ff8a3d', R: '#e23b3b', S: '#d6dee8' },
};
const PRESENTE: Desenho = {
  arte: ['..Y..Y..', '...YY...', 'RRRYRRRR', 'RRRYRRRR', 'YYYYYYYY', 'RRRYRRRR', 'DRRYRRRD'],
  cores: { Y: '#ffd24d', R: '#e23b3b', D: '#a51f2a' },
};
const PRESENTE_2 = pintar(PRESENTE, { R: '#b46be8', D: '#7e3fb3' });

const GARRAFA: Desenho = {
  arte: ['..YY..', '..YY..', '..YY..', '..GG..', '.GGGG.', '.GGGG.', 'GGGGGG', 'GWWWWG', 'GWYYWG', 'GWWWWG', 'GGGGGG', 'GGGGGG', 'GGGGGG', '.GGGG.'],
  cores: { Y: '#f6c453', G: '#1f5d3a', W: '#fff4cf' },
};
const TACA: Desenho = {
  arte: ['S.....S', 'SYYYYYS', 'SYWYYYS', 'SYYYWYS', '.SYYYS.', '..SSS..', '...S...', '...S...', '...S...', '..SSS..', '.SSSSS.'],
  cores: { S: '#d9dde3', Y: '#f6c453', W: '#fff9e0' },
};

const MASCARA: Desenho = {
  arte: ['G...........G', 'PPPPP...PPPPP', 'PP..PPPPP..PP', 'PPPPPPPPPPPPP', '.PPPP...PPPP.', '..PP.....PP..'],
  cores: { G: '#f6c453', P: '#a855f7' },
};
const MASCARA_2 = pintar(MASCARA, { P: '#22c55e', G: '#ec4899' });
const PANDEIRO: Desenho = {
  arte: ['..YYYYY..', '.YWWWWWY.', 'SYWWWWWYS', 'YWWWWWWWY', 'YWWWWWWWY', 'YWWWWWWWY', 'SYWWWWWYS', '.YWWWWWY.', '..YYYYY..'],
  cores: { Y: '#d97706', W: '#fde68a', S: '#e5e7eb' },
};

const COELHO: Desenho = {
  arte: ['.W...W...', '.WP..WP..', '.WP..WP..', '.WW..WW..', '..WWWW...', '.WWWWWW..', '.WKWWKW..', '.WWWPWWW.', '..WWWWW..', '.WWWWWWW.', 'WWWWWWWWW', 'WWWWWWWWW', '.WW...WW.'],
  cores: { W: '#ffffff', P: '#f9a8d4', K: '#1f2937' },
};
const OVO: Desenho = { arte: ['.XX.', 'XXXX', 'YYYY', 'XXXX', 'XYXY', '.XX.'], cores: { X: '#93c5fd', Y: '#fef08a' } };
const OVO_2 = pintar(OVO, { X: '#f9a8d4', Y: '#ffffff' });
const OVO_3 = pintar(OVO, { X: '#86efac', Y: '#c4b5fd' });

const TULIPA: Desenho = {
  arte: ['R.R.R', 'RRRRR', 'RRRRR', '.RRR.', '..G..', 'G.G..', 'GGG.G', '..GGG', '..G..', '..G..'],
  cores: { R: '#f472b6', G: '#22a35a' },
};
const TULIPA_2 = pintar(TULIPA, { R: '#facc15' });
const TULIPA_3 = pintar(TULIPA, { R: '#ef4444' });

const ROSA: Desenho = {
  arte: ['.RRDR..', 'RDRRDR.', 'RRDDRR.', '.RRRR..', '...G...', '.GGG...', '..GG.GG', '...GGG.', '...G...', '...G...'],
  cores: { R: '#ef3b5d', D: '#a3132f', G: '#22a35a' },
};
const CARTINHA: Desenho = {
  arte: ['WWWWWWWWW', 'WSWWWWWSW', 'WWSWWWSWW', 'WWWSRSWWW', 'WWWWRWWWW', 'WWWWWWWWW'],
  cores: { W: '#fff1f2', S: '#fecdd3', R: '#ef3b5d' },
};
const CORACAO_CENA = pintar(CORACAO_GRANDE, { R: '#f472b6', L: '#fbcfe8' });

const FOGUEIRA: Desenho = {
  arte: ['.....Y.....', '....YOY....', '...YOROY...', '..YORRROY..', '..YORRROY..', '...YORRY...', '..TTYOYTT..', '.TT.TTT.TT.', 'TTTTTTTTTTT'],
  cores: { Y: '#ffd24d', O: '#ff8a1f', R: '#ef4444', T: '#7a4a2a' },
};
const MILHO: Desenho = {
  arte: ['.YY..', 'YYYY.', 'YYYY.', 'YYYYG', 'YYYYG', 'GYYGG', 'GGYG.', '.GG..'],
  cores: { Y: '#facc15', G: '#65a30d' },
};

const CANECA: Desenho = {
  arte: ['.S..S...', 'S..S....', 'WWWWWW..', 'WBBBBWWW', 'WBBBBW.W', 'WBBBBWWW', 'WWWWWW..', '.WWWW...'],
  cores: { S: '#cbd5e1', W: '#f8fafc', B: '#3b82f6' },
};
const GRAVATA: Desenho = {
  arte: ['.DDD.', '.BBB.', '..B..', '.BBB.', '.BDB.', 'BBBDB', 'BBDBB', 'BDBBB', '.BBB.', '..B..'],
  cores: { B: '#3b82f6', D: '#1e3a8a' },
};
const TROFEU: Desenho = {
  arte: ['YYYYYYYYY', 'Y.YYYYY.Y', 'Y.YYYYY.Y', '.YYYYYYY.', '..YYYYY..', '...YYY...', '....Y....', '...DDD...', '..YYYYY..'],
  cores: { Y: '#f6c453', D: '#b8860b' },
};

const PIPA: Desenho = {
  arte: ['....R....', '...RRY...', '..RRRYY..', '.RRRRYYY.', 'BBBBGGGGG', '.BBBGGGG.', '..BBGGG..', '...BGG...', '....G....', '.....K...', '....K....', '.....K...'],
  cores: { R: '#ef4444', Y: '#facc15', B: '#3b82f6', G: '#22c55e', K: '#e5e7eb' },
};
const BOLA: Desenho = {
  arte: ['..WWWW..', '.RRWWRR.', 'RRRWWRRR', 'WWWWWWWW', 'WWWWWWWW', 'RRRWWRRR', '.RRWWRR.', '..WWWW..'],
  cores: { W: '#ffffff', R: '#ef4444' },
};
const URSO: Desenho = {
  arte: ['TT.....TT', 'TTTTTTTTT', '.TKTTTKT.', '.TTLLLTT.', '.TTLKLTT.', '..TTTTT..', '.TTTTTTT.', 'TTTLLLTTT', 'TTTLLLTTT', '.TT...TT.'],
  cores: { T: '#a0703f', L: '#e0b98a', K: '#1f2937' },
};

const ABOBORA: Desenho = {
  arte: ['.....G.....', '....GG.....', '..OODODOO..', '.OOOOOOOOO.', 'OOYOOOOOYOO', 'OOOOODOOOOO', 'OOYOYOYOYOO', '.OOYYYYYOO.', '..OOOOOOO..'],
  cores: { G: '#65a30d', O: '#f97316', D: '#c2410c', Y: '#fde047' },
};
const LAPIDE: Desenho = {
  arte: ['..SSSSS..', '.SSSSSSS.', 'SSSSDSSSS', 'SSSDDDSSS', 'SSSSDSSSS', 'SSSSSSSSS', 'SSSSSSSSS', 'SSSSSSSSS', 'DDDDDDDDD'],
  cores: { S: '#9ca3af', D: '#6b7280' },
};
const FANTASMA: Desenho = {
  arte: ['..WWWWW..', '.WWWWWWW.', 'WWKWWWKWW', 'WWKWWWKWW', 'WWWWWWWWW', 'WWWWKWWWW', 'WWWWWWWWW', 'WWWWWWWWW', 'WW.WWW.WW', 'W...W...W'],
  cores: { W: '#f5f5f5', K: '#1f2937' },
};

const p = (d: Desenho, celula: number, classe?: string): PecaCena => ({ d, celula, classe });
const GRAMA: [string, string] = ['#3fae5c', '#2a8a45'];

export const TEMAS: Record<Clima, Tema> = {
  natal: {
    nome: 'Natal',
    descricao: 'Neve caindo e juntando nas barras, luzinhas e gorro de Natal',
    densidade: 13000, max: 100,
    particulas: [{ tipo: 'neve', peso: 1 }],
    acumula: true,
    neveMacia: true,
    varal: { tipo: 'luzes', cores: ['#ff3b4e', '#2fe07f', '#ffc93d', '#4aa8ff', '#c46bff'], fio: '#17311f' },
    enfeite: { ...GORRO, largura: 23 },
    cena: { grupos: [[p(PINHEIRO, 5), p(PRESENTE, 4), p(PINHEIRO, 4, 'atras')], [p(BONECO, 5), p(PRESENTE_2, 4)], [p(PRESENTE, 4, 'atras'), p(PINHEIRO, 4, 'atras'), p(PINHEIRO, 6)]], chao: ['#f2f6fb', '#d6dee8'] },
    fundo: ['rgba(220, 38, 38, 0.17)', 'rgba(22, 163, 74, 0.15)'],
  },
  'ano-novo': {
    nome: 'Ano-Novo',
    descricao: 'Confete dourado e fogos de artifício na virada',
    densidade: 22000, max: 70,
    particulas: [{ tipo: 'confete', peso: 1, cores: ['#f6c453', '#ffe08a', '#d9dde3', '#f4a7b9', '#fff4cf'] }],
    acumula: true,
    fogos: ['#f6c453', '#fff4cf', '#d9dde3', '#f4a7b9', '#c4b5fd'],
    varal: { tipo: 'luzes', cores: ['#f6c453', '#fff4cf'], fio: '#4a3b1a' },
    enfeite: { ...CHAPEU_FESTA, largura: 18 },
    cena: { grupos: [[p(TACA, 5), p(GARRAFA, 5)], [p(TACA, 4, 'atras'), p(TACA, 4, 'atras')], [p(GARRAFA, 5), p(TACA, 5)]], chao: ['#3a2f55', '#2a2240'] },
    fundo: ['rgba(234, 179, 8, 0.15)', 'rgba(168, 85, 247, 0.13)'],
  },
  carnaval: {
    nome: 'Carnaval',
    descricao: 'Confete colorido, bandeirinhas e cocar de penas',
    densidade: 15000, max: 90,
    particulas: [{ tipo: 'confete', peso: 1, cores: ['#22c55e', '#facc15', '#ec4899', '#3b82f6', '#f97316', '#a855f7'] }],
    acumula: true,
    varal: { tipo: 'bandeirinhas', cores: ['#22c55e', '#facc15', '#ec4899', '#3b82f6', '#f97316', '#a855f7'], fio: '#9ca3af' },
    enfeite: { ...COCAR, largura: 24, classe: 'em-pe' },
    cena: { grupos: [[p(MASCARA, 4), p(PANDEIRO, 4)], [p(MASCARA_2, 5)], [p(PANDEIRO, 4), p(MASCARA, 4)]], chao: ['#3a3a48', '#2a2a35'] },
    fundo: ['rgba(236, 72, 153, 0.16)', 'rgba(34, 197, 94, 0.13)'],
  },
  pascoa: {
    nome: 'Páscoa',
    descricao: 'Pétalas coloridas caindo, bandeirinhas e orelhas de coelho',
    densidade: 20000, max: 70,
    particulas: [{ tipo: 'desenho', peso: 1, desenhos: emCores(PETALA, ['#fbcfe8', '#bae6fd', '#fef08a', '#bbf7d0', '#ddd6fe']), celula: 2, vira: true, vel: [16, 30] }],
    acumula: true,
    varal: { tipo: 'bandeirinhas', cores: ['#fbcfe8', '#bae6fd', '#fef08a', '#bbf7d0', '#ddd6fe'], fio: '#cbd5e1' },
    enfeite: { ...ORELHAS, largura: 18, classe: 'em-pe' },
    cena: { grupos: [[p(OVO, 4), p(OVO_2, 4), p(COELHO, 5)], [p(OVO_3, 4), p(OVO, 3, 'atras')], [p(COELHO, 4, 'atras'), p(OVO_2, 4), p(OVO_3, 5)]], chao: GRAMA },
    fundo: ['rgba(244, 114, 182, 0.13)', 'rgba(56, 189, 248, 0.13)'],
  },
  maes: {
    nome: 'Dia das Mães',
    descricao: 'Pétalas e corações caindo, varal de corações e uma flor na marca',
    densidade: 18000, max: 80,
    particulas: [
      { tipo: 'desenho', peso: 3, desenhos: emCores(PETALA, ['#f9a8d4', '#f472b6', '#fda4af', '#fbcfe8']), celula: 2, vira: true, vel: [16, 30] },
      { tipo: 'desenho', peso: 1, desenhos: emCores(CORACAO, ['#f472b6', '#fb7185']), celula: 2, vel: [18, 30] },
    ],
    acumula: true,
    varal: { tipo: 'coracoes', cores: ['#f9a8d4', '#f472b6', '#fda4af'], fio: '#9d4b6e' },
    enfeite: { ...FLOR, largura: 17, classe: 'flor' },
    cena: { grupos: [[p(TULIPA, 5), p(TULIPA_2, 4), p(TULIPA_3, 5)], [p(CORACAO_CENA, 4)], [p(TULIPA_3, 4, 'atras'), p(TULIPA, 5), p(TULIPA_2, 5)]], chao: GRAMA },
    fundo: ['rgba(236, 72, 153, 0.16)', 'rgba(251, 113, 133, 0.1)'],
  },
  namorados: {
    nome: 'Dia dos Namorados',
    descricao: 'Chuva de corações, varal de corações e um coração na marca',
    densidade: 17000, max: 85,
    particulas: [{ tipo: 'desenho', peso: 1, desenhos: emCores(CORACAO, ['#ef3b5d', '#f472b6', '#fb7185', '#ffffff']), celula: 2, vel: [18, 34] }],
    acumula: true,
    varal: { tipo: 'coracoes', cores: ['#ef3b5d', '#f472b6'], fio: '#7f1d3a' },
    enfeite: { ...CORACAO_GRANDE, largura: 16, classe: 'pulsa' },
    cena: { grupos: [[p(ROSA, 5), p(CARTINHA, 4)], [p(CORACAO_GRANDE, 4), p(CORACAO_CENA, 3, 'atras')], [p(CARTINHA, 4), p(ROSA, 5)]], chao: ['#4a1d2e', '#331420'] },
    fundo: ['rgba(225, 29, 72, 0.18)', 'rgba(236, 72, 153, 0.12)'],
  },
  junina: {
    nome: 'Festa Junina',
    descricao: 'Bandeirinhas, faíscas da fogueira, fogos e chapéu de palha',
    densidade: 26000, max: 55,
    particulas: [{ tipo: 'faisca', peso: 1, cores: ['#ffb020', '#ff6a00', '#ffd24d'], sobe: true, vel: [22, 44] }],
    acumula: false,
    fogos: ['#ffd24d', '#ff6a00', '#22c55e', '#3b82f6', '#ec4899'],
    varal: { tipo: 'bandeirinhas', cores: ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899', '#f97316'], fio: '#a3a3a3' },
    enfeite: { ...CHAPEU_PALHA, largura: 26, classe: 'largo' },
    cena: { grupos: [[p(MILHO, 5), p(MILHO, 4, 'atras')], [p(FOGUEIRA, 6, 'fogo')], [p(MILHO, 4, 'atras'), p(MILHO, 5)]], chao: ['#8a5a32', '#6b4423'] },
    fundo: ['rgba(249, 115, 22, 0.17)', 'rgba(234, 179, 8, 0.12)'],
  },
  pais: {
    nome: 'Dia dos Pais',
    descricao: 'Estrelinhas azuis e douradas, luzinhas e um boné na marca',
    densidade: 20000, max: 70,
    particulas: [{ tipo: 'desenho', peso: 1, desenhos: emCores(ESTRELINHA, ['#93c5fd', '#60a5fa', '#f6c453', '#e5e7eb']), celula: 2, vel: [16, 30] }],
    acumula: true,
    varal: { tipo: 'luzes', cores: ['#60a5fa', '#f6c453', '#e5e7eb'], fio: '#1e3a5f' },
    enfeite: { ...BONE, largura: 20 },
    cena: { grupos: [[p(CANECA, 5), p(GRAVATA, 4)], [p(TROFEU, 5)], [p(GRAVATA, 4, 'atras'), p(CANECA, 5)]], chao: ['#334155', '#1e293b'] },
    fundo: ['rgba(59, 130, 246, 0.16)', 'rgba(234, 179, 8, 0.1)'],
  },
  criancas: {
    nome: 'Dia das Crianças',
    descricao: 'Balões subindo, confete, bandeirinhas e boné de hélice',
    densidade: 16000, max: 80,
    particulas: [
      { tipo: 'desenho', peso: 1, desenhos: emCores(BALAO, ['#ef4444', '#facc15', '#3b82f6', '#22c55e', '#ec4899', '#a855f7'], { H: 'rgba(255,255,255,0.75)', S: '#cbd5e1' }), celula: 3, sobe: true, vel: [20, 34] },
      { tipo: 'confete', peso: 3, cores: ['#ef4444', '#facc15', '#3b82f6', '#22c55e', '#ec4899'] },
    ],
    acumula: true,
    varal: { tipo: 'bandeirinhas', cores: ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'], fio: '#cbd5e1' },
    enfeite: { ...BONE_HELICE, largura: 18, classe: 'helice' },
    cena: { grupos: [[p(BOLA, 4), p(URSO, 5)], [p(PIPA, 4, 'voa')], [p(URSO, 4, 'atras'), p(BOLA, 5)]], chao: GRAMA },
    fundo: ['rgba(250, 204, 21, 0.13)', 'rgba(59, 130, 246, 0.14)'],
  },
  halloween: {
    nome: 'Halloween',
    descricao: 'Folhas secas caindo e juntando, abóboras e chapéu de bruxa',
    densidade: 17000, max: 80,
    particulas: [{ tipo: 'desenho', peso: 1, desenhos: emCores(FOLHA, ['#f97316', '#c2410c', '#a16207', '#ef4444', '#7c2d12']), celula: 2, vira: true, vel: [18, 34] }],
    acumula: true,
    varal: { tipo: 'luzes', cores: ['#ff8a1f', '#a855f7', '#84cc16'], fio: '#1f1a24' },
    enfeite: { ...CHAPEU_BRUXA, largura: 22 },
    cena: { grupos: [[p(ABOBORA, 5, 'brilha'), p(LAPIDE, 4, 'atras')], [p(FANTASMA, 4, 'flutua')], [p(LAPIDE, 4, 'atras'), p(ABOBORA, 4, 'brilha'), p(ABOBORA, 6, 'brilha')]], chao: ['#2b1d3a', '#1c1328'] },
    fundo: ['rgba(249, 115, 22, 0.16)', 'rgba(126, 34, 206, 0.17)'],
  },
};
