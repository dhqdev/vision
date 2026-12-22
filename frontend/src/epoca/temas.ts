/**
 * O clima de cada data comemorativa: o que cai (ou sobe) na tela e se junta no
 * alto das barras (figuras.ts), o varal pendurado embaixo da navegação e o
 * enfeite em cima da marca (enfeites.tsx), a cena de pixel do rodapé e a cor
 * do fundo.
 *
 * Desenhos do rodapé: cada linha é uma fileira de pixels; cada letra, uma cor (o mapa
 * `cores` de cada desenho); ponto é vazio.
 */
import type { Epoca } from './epocas';
import type { Figura } from './figuras';

export type Clima = Exclude<Epoca, 'padrao'>;

export interface Desenho { arte: string[]; cores: Record<string, string> }

export type TipoVaral =
  | 'luzes' | 'bandeirinhas' | 'bandeirolas' | 'losangos' | 'panos' | 'coracoes' | 'flores' | 'estrelas' | 'ovos' | 'penas'
  | 'baloes' | 'gravatas' | 'sorrisos' | 'lapis' | 'aboboras';

export interface EspecParticula {
  tipo: 'neve' | 'confete' | 'figura' | 'faisca';
  /** Chance relativa entre as partículas do tema. */
  peso: number;
  cores?: string[];
  figura?: Figura;
  /** Largura, em px da tela. */
  tam?: [number, number];
  /** Gira no ar como folha (achata e volta). */
  vira?: boolean;
  /** Roda no próprio eixo (radianos por segundo). */
  gira?: number;
  /** Bate as asas (borboleta, morcego): voa de lado, ondulando. */
  voa?: boolean;
  /** Sobe em vez de cair (balões, faíscas da fogueira). */
  sobe?: boolean;
  /** Velocidade, em px por segundo. */
  vel?: [number, number];
}

export interface PecaCena { d: Desenho; celula: number; classe?: string }

export interface Tema {
  nome: string;
  descricao: string;
  /** A frase do rodapé. */
  saudacao: string;
  /** Área da tela (px²) por partícula, e o máximo delas. */
  densidade: number;
  max: number;
  particulas: EspecParticula[];
  /** O que cai se junta no alto das barras e no chão do rodapé. */
  acumula: boolean;
  /** Neve macia (redonda, esfumada, em profundidades): só o Natal. */
  neveMacia?: boolean;
  /** Fogos de artifício estourando no alto (cores). */
  fogos?: string[];
  varal: { tipo: TipoVaral; cores: string[]; fio: string };
  cena: { grupos: [PecaCena[], PecaCena[], PecaCena[]]; chao: [string, string] };
  /** As duas manchas de cor do fundo. */
  fundo: [string, string];
}

/** Troca uma letra por outra cor (variações do mesmo desenho). */
const pintar = (d: Desenho, troca: Record<string, string>): Desenho => ({ arte: d.arte, cores: { ...d.cores, ...troca } });
/* ───────────── cenas do rodapé ───────────── */

const CORACAO_GRANDE: Desenho = {
  arte: ['.RR...RR.', 'RLRR.RRRR', 'RLRRRRRRR', 'RRRRRRRRR', '.RRRRRRR.', '..RRRRR..', '...RRR...', '....R....'],
  cores: { R: '#ef3b5d', L: '#ffb3c1' },
};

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


/* Reis */
const COROA: Desenho = {
  arte: ['Y....Y....Y', 'YY..YYY..YY', 'YYY.YYY.YYY', 'YYYYYYYYYYY', 'YRYYBYYGYYY', 'YYYYYYYYYYY', 'DDDDDDDDDDD'],
  cores: { Y: '#f6c453', D: '#b8860b', R: '#e11d48', B: '#3b82f6', G: '#22c55e' },
};
const CAMELO: Desenho = {
  arte: [
    '..........TT..', '..........TKT.', '....TT....TTTT', '...TTTT...TT..', '..TTTTTT.TTT..', '.TTRRRRTTTT...', '.TTRYYRTTTT...', 'DTTRRRRTTT....',
    'D.TTTTTTTT....', '..TT..DTT.....', '..T...D.T.....', '..T...D.T.....', '..TT..DDTT....',
  ],
  cores: { T: '#d6a566', D: '#a97b42', K: '#1f2937', R: '#b91c3c', Y: '#f6c453' },
};
const ESTRELA_GUIA: Desenho = {
  arte: ['.......W.......', '.......Y.......', '......YYY......', '..W...YYY...W..', '...YYYYYYYYY...', '....YYYWYYY....', '...YYYYYYYYY...', '..W...YYY...W..', '.....YYYYY.....', '....YY.Y.YY....', '...Y...Y...Y...', '.......W.......'],
  cores: { Y: '#ffe08a', W: '#ffffff' },
};
const PRESENTE_REIS = pintar(PRESENTE, { R: '#7c3aed', D: '#4c1d95' });

/* Mulher, Primavera */
const MIMOSA: Desenho = {
  arte: ['..Y.Y.Y..', '.YYYYYYY.', 'YYYLYYYYY', '.YYYYYLYY', 'YYLYYYYY.', '.YYYGYYY.', '..G.G.G..', '...GGG...', '.GG.G.GG.', '....G....', '....G....'],
  cores: { Y: '#facc15', L: '#fff3a0', G: '#2f9e5b' },
};
const VIOLETA: Desenho = {
  arte: ['.PP.PP.', 'PPPPPPP', 'PPYYYPP', '.PYYYP.', 'PPPPPPP', '.PP.PP.', '...G...', 'GG.G...', '.GGG.GG', '...GGG.', '...G...'],
  cores: { P: '#a855f7', Y: '#facc15', G: '#2f9e5b' },
};
const BORBOLETA: Desenho = {
  arte: ['OO.K.K.OO', 'OOO.K.OOO', 'OWOOKOOWO', 'OOOOKOOOO', '.OOOKOOO.', '..PPKPP..', '.PPPKPPP.', '.PP...PP.'],
  cores: { O: '#fb923c', W: '#ffffff', K: '#2b1a22', P: '#ec4899' },
};
const ARVORE: Desenho = {
  arte: [
    '....FFFFF....', '..FFFLFFFFF..', '.FFLFFFFFLFF.', 'FFFFFFFLFFFFF', 'FFLFFFFFFFFFF', 'FFFFFLFFFFLFF', '.FFFFFFFFFFF.', '..FFFTFTFFF..', '.....TTT.....', '......T......',
    '......T......', '......T......', '.....TTT.....',
  ],
  cores: { F: '#f472b6', L: '#fbcfe8', T: '#7a4a2a' },
};
const IPE = pintar(ARVORE, { F: '#facc15', L: '#fff3a0' });
const ARVORE_VERDE = pintar(ARVORE, { F: '#2f9e5b', L: '#6fd08f' });
const JOANINHA: Desenho = { arte: ['..KKK..', '.RRKRR.', 'RKRKRKR', 'RRRKRRR', 'RKRKRKR', '.RRKRR.'], cores: { R: '#ef4444', K: '#1f2937' } };

/* Povos indígenas */
const OCA: Desenho = {
  arte: ['.......T.......', '.....TTTTT.....', '....TTDTTTT....', '...TTTTTDTTT...', '..TTDTTTTTTTT..', '.TTTTTTKTTTDTT.', '.TDTTTKKKTTTTT.', 'TTTTTTKKKTTTTTT', 'TTTDTTKKKTTDTTT', 'TTTTTTKKKTTTTTT'],
  cores: { T: '#c99a55', D: '#9a6f35', K: '#2a1a10' },
};
const ARARA: Desenho = {
  arte: ['...RRR..', '..RRWWR.', '..RRWKKK', '..RRRRK.', '.RRRRR..', '.RYYRR..', '.RYYGR..', '.RGGBR..', '..BBBR..', '..BBR...', '.TTTTTT.', '..RB....', '..RB....', '..R.....'],
  cores: { R: '#dc2626', W: '#ffffff', K: '#1f2937', Y: '#facc15', G: '#22c55e', B: '#2563eb', T: '#7a4a2a' },
};
const CESTO: Desenho = {
  arte: ['.OO.RR.O.', 'OOORRROOO', 'TTTTTTTTT', 'TKTKTKTKT', 'KTKTKTKTK', 'TKTKTKTKT', '.TTTTTTT.'],
  cores: { O: '#fb923c', R: '#dc2626', T: '#c99a55', K: '#6b3d1a' },
};

/* Tiradentes, República */
const BANDEIRA_MG: Desenho = {
  arte: ['YWWWWWWWWWWW', 'KWWWWWRWWWWW', 'KWWWWRRRWWWW', 'KWWWRRWRRWWW', 'KWWRRWWWRRWW', 'KWRRRRRRRRRW', 'KWWWWWWWWWWW', 'K...........', 'K...........', 'K...........', 'K...........'],
  cores: { Y: '#f6c453', K: '#8a5a32', W: '#f8fafc', R: '#d11f2f' },
};
const IGREJA: Desenho = {
  arte: [
    '..Y.........Y..', '..R.........R..', '.RRR...Y...RRR.', '.WWW...Y...WWW.', '.WKW..WWW..WKW.', '.WWW.WWWWW.WWW.', 'TWWWTWWKWWTWWWT', '.WWWWWKKKWWWWW.', '.WKWWWWKWWWWKW.', '.WKWWWWWWWWWKW.',
    '.WWWWTTTTTWWWW.', '.WWWWTDDDTWWWW.', '.WKWWTDDDTWWKW.', '.WKWWTDDDTWWKW.', 'TTTTTTDDDTTTTTT',
  ],
  cores: { W: '#f5efe2', Y: '#f6c453', R: '#b4533a', K: '#3a4a66', T: '#c9a56b', D: '#5b3a22' },
};
const BANDEIRA_BR: Desenho = {
  arte: ['YGGGGGGGGGGGGG', 'KGGGGGAAGGGGGG', 'KGGGAABBAAGGGG', 'KGAAABWBBAAAGG', 'KGAAABBWWAAAGG', 'KGGGAABBAAGGGG', 'KGGGGGAAGGGGGG', 'KGGGGGGGGGGGGG', 'K.............', 'K.............', 'K.............', 'K.............'],
  cores: { Y: '#f6c453', K: '#cbd5e1', G: '#0f9d4a', A: '#ffd91c', B: '#123f9c', W: '#ffffff' },
};
const PALACIO: Desenho = {
  arte: ['.......B.......', '......BBB......', '.....BBBBB.....', '....WWWWWWW....', '...WWWWWWWWW...', 'SSSSSSSSSSSSSSS', '.WKWWKWWWKWWKW.', '.WKWWKWWWKWWKW.', '.WWWWWWWWWWWWW.', '.WKWWKDDDKWWKW.', '.WKWWKDDDKWWKW.', 'SSSSSSDDDSSSSSS'],
  cores: { B: '#3f7fd6', W: '#f1ead9', S: '#c9b58c', K: '#34507d', D: '#5b3a22' },
};

/* Trabalho */
const CAPACETE: Desenho = {
  arte: ['....YYLY....', '..YYYLLYYY..', '.YWYYLLYYYY.', '.YYYYLLYYYY.', 'YYYYYLLYYYYY', 'DDDDDDDDDDDD', '.DDDDDDDDDD.'],
  cores: { Y: '#fbbf24', L: '#fde68a', D: '#d97706', W: '#fff7d6' },
};
const CONE: Desenho = {
  arte: ['....O....', '...OOO...', '...OOO...', '..WWWWW..', '..OOOOO..', '.OOOOOOO.', '.WWWWWWW.', '.OOOOOOO.', 'DDDDDDDDD'],
  cores: { O: '#f97316', W: '#ffffff', D: '#c2410c' },
};
const GUINDASTE: Desenho = {
  arte: [
    '..Y...............', '.YYY..............', 'YYYYYYYYYYYYYYYYYY', 'Y.Y.Y.Y.Y.Y.Y.Y.YY', 'KKYYY..........K..', 'KKYKY..........K..', '..Y.Y..........K..', '..YYY..........K..', '..Y.Y........OOOOO', '..YYY........ODODO',
    '..Y.Y........OOOOO', '..YYY.............', '..Y.Y.............', '..YYY.............', 'KKKKKKK...........',
  ],
  cores: { Y: '#fbbf24', K: '#64748b', O: '#c2683a', D: '#8f4522' },
};
const MARTELO: Desenho = { arte: ['.SSSSSS.', 'SSSSSSSS', '.SS..SS.', '...TT...', '...TT...', '...TT...', '...TT...', '...RR...', '...RR...', '...RR...'], cores: { S: '#94a3b8', T: '#c99a55', R: '#dc2626' } };

/* Amigo */
const CACHORRO: Desenho = {
  arte: ['.DD....DD.', 'DDTTTTTTDD', 'DDTKTTKTDD', 'DDTTTTTTDD', '..TTKKTT..', '..TTRRTT..', '..RRRRRR..', '.TTTYTTTT.', '.TTTTTTTT.', '.TWWWWTTTT', '.TWWWWTT.T', '.TT.TT.TT.'],
  cores: { T: '#d99a55', D: '#9a5f2c', K: '#1f2937', R: '#ef4444', Y: '#facc15', W: '#f6e3c8' },
};
const GATO: Desenho = {
  arte: ['G......G..', 'GG....GG..', 'GGGGGGGG..', 'GEGGGGEG..', 'GGGPPGGG..', '.GGWWGG...', '.BBBBBB...', '.GGYGGGG.G', '.GGGGGGGGG', '.GWWGGGGG.', '.GWWGGGG..', '.GG.GG.GG.'],
  cores: { G: '#8b93a7', E: '#86efac', P: '#f9a8d4', W: '#eef2f7', B: '#3b82f6', Y: '#facc15' },
};
const FALA: Desenho = { arte: ['.WWWWWWW.', 'WWWWWWWWW', 'WWRWWWRWW', 'WRRRWRRRW', 'WRRRRRRRW', 'WWRRRRRWW', 'WWWRRRWWW', 'WWWWRWWWW', '.WWWWWWW.', '..WW.....', '..W......'], cores: { W: '#f8fafc', R: '#ef4444' } };

/* Folclore */
const BOI: Desenho = {
  arte: [
    'W.....W.........', 'WW...WW..RYRYRYR', '.KKKKK.KKKKKKKKK', '.KWKWK.KRKKYKKBK', '.KKKKKKKKYKKRKKK', '.KPPPKKKKKKBKKYK', '..KKKKKKRKKKKKKK', '...KKKKKKKYKKRKK', '...RYBRYBRYBRYBR', '...YBRYBRYBRYBRY', '....K.K....K.K..', '....K.K....K.K..',
  ],
  cores: { K: '#2b2233', W: '#fff7ed', P: '#f9a8d4', R: '#ef4444', Y: '#facc15', B: '#3b82f6' },
};
const REDEMOINHO: Desenho = {
  arte: ['....RRR....', '...RRRRR...', '.SSSSSSSSS.', '..SSS...SS.', '.SS.SSSS...', '..SSSSS.S..', '...S..SS...', '...SSSS....', '....S.S....', '.....SS....', '.....S.....'],
  cores: { S: '#cbbfa6', R: '#dc2626' },
};
const VITORIA_REGIA: Desenho = {
  arte: ['.....PP.....', '...PPLLPP...', '..PPLYYLPP..', '...PPLLPP...', '.GGGGGGGGGG.', 'GGLGGGGGGLGG', '.DDDDDDDDDD.'],
  cores: { P: '#f472b6', L: '#fce7f3', Y: '#facc15', G: '#2f9e5b', D: '#1c6b3a' },
};

/* Professores */
const LOUSA: Desenho = {
  arte: ['TTTTTTTTTTTTTTT', 'TGGGGGGGGGGGGGT', 'TGWGGWWGGWWGGGT', 'TWGWGWGWGWGGGGT', 'TWWWGWWGGWGGGGT', 'TWGWGWWGGWWGYGT', 'TGGGGGGGGGGGGGT', 'TGWWWWWWWWGGGGT', 'TGGGGGGGGGGGGGT', 'TTTTTTTTTTTTTTT', '..T.........T..', '.TT.........TT.'],
  cores: { T: '#a9743c', G: '#1f5d45', W: '#e7f3ec', Y: '#facc15' },
};
const LIVROS: Desenho = {
  arte: ['...RRR.....', '..RRWRR....', '..RRRRR....', '...RRR.....', 'BBBBBBBBB..', 'BWWWWWWWB..', '.GGGGGGGGGG', '.GWWWWWWWWG', 'OOOOOOOOOO.', 'OWWWWWWWWO.'],
  cores: { R: '#e23b3b', W: '#fff7ed', B: '#3b82f6', G: '#22a35a', O: '#f59e0b' },
};
const GLOBO: Desenho = {
  arte: ['...BBBB..K', '..BGGBBB.K', '.BGGGBBGBK', '.BBGGBGGBK', '.BBBGBGGBK', '.BGBBBBBBK', '..BGGBBBK.', '...BBBBK..', '....KK....', '..TTTTTT..'],
  cores: { B: '#3b9be8', G: '#3fbf6b', K: '#c99a55', T: '#8a5a32' },
};

/* Consciência Negra */
const BAOBA: Desenho = {
  arte: [
    '..GG.GGG..GGG..', '.GGGGGLGGGGGGG.', 'GGLGGGGGGGLGGGG', '.GG.GGTGTGG.GG.', '...T.TT.TT.T...', '....TTTTTTT....', '.....TTDTT.....', '.....TTDTT.....', '....TTTTDTT....', '....TDTTTTT....', '....TTTTDTT....', '....TTDTTTT....', '...TTTTTTTTT...',
  ],
  cores: { G: '#3b8f4a', L: '#7cc67f', T: '#8a5a3a', D: '#6b4028' },
};
const ATABAQUE: Desenho = {
  arte: ['.WWWWWW.', 'WWWWWWWW', 'RRRRRRRR', 'TYTTYTTY', 'TTYYTYYT', '.TGTTGT.', '.TGGGGT.', '.TTTTTT.', '..TYYT..', '..TTTT..', '.KKKKKK.'],
  cores: { W: '#fdf2d8', R: '#d62828', T: '#8a4b22', Y: '#f6c02c', G: '#1f9d55', K: '#4a2712' },
};
const BERIMBAU: Desenho = {
  arte: ['.....T....', '...TT.S...', '..T...S...', '.T....S...', '.T....S...', 'T.....S...', 'T.....S...', 'T.....S...', 'TOOO..S...', 'OOOOO.S...', 'OOOOO.S.RR', 'TOOO..S.YY', '.T....S...', '..TT..S...', '....TTS...'],
  cores: { T: '#8a4b22', S: '#d9dde3', O: '#c98a3c', R: '#d62828', Y: '#f6c02c' },
};

const p = (d: Desenho, celula: number, classe?: string): PecaCena => ({ d, celula, classe });
const GRAMA: [string, string] = ['#3fae5c', '#2a8a45'];

const BALOES_FESTA = ['#ef4444', '#facc15', '#3b82f6', '#22c55e', '#ec4899', '#a855f7'];
const COLORIDAS = ['#22c55e', '#facc15', '#ec4899', '#3b82f6', '#f97316', '#a855f7'];

export const TEMAS: Record<Clima, Tema> = {
  'ano-novo': {
    nome: 'Ano-Novo', saudacao: 'Feliz Ano-Novo!',
    descricao: 'Confete e serpentina dourados, estrelas e fogos de artifício na virada',
    densidade: 20000, max: 76,
    particulas: [
      { tipo: 'confete', peso: 6, cores: ['#f6c453', '#ffe08a', '#d9dde3', '#f4a7b9', '#fff4cf'] },
      { tipo: 'figura', figura: 'serpentina', peso: 1, cores: ['#f6c453', '#c4b5fd', '#f4a7b9'], tam: [16, 24], gira: 0.7, vel: [26, 40] },
      { tipo: 'figura', figura: 'brilho', peso: 2, cores: ['#ffe08a', '#e9d5ff'], tam: [8, 16], vel: [14, 26] },
    ],
    acumula: true,
    fogos: ['#f6c453', '#fff4cf', '#d9dde3', '#f4a7b9', '#c4b5fd'],
    varal: { tipo: 'luzes', cores: ['#f6c453', '#fff4cf', '#c4b5fd'], fio: '#4a3b1a' },
    cena: { grupos: [[p(TACA, 5), p(GARRAFA, 5)], [p(TACA, 4, 'atras'), p(TACA, 4, 'atras')], [p(GARRAFA, 5), p(TACA, 5)]], chao: ['#3a2f55', '#2a2240'] },
    fundo: ['rgba(234, 179, 8, 0.22)', 'rgba(168, 85, 247, 0.2)'],
  },
  reis: {
    nome: 'Dia de Reis', saudacao: 'Feliz Dia de Reis!',
    descricao: 'Céu estrelado com a estrela-guia, varal de estrelas e uma coroa na marca',
    densidade: 24000, max: 60,
    particulas: [
      { tipo: 'figura', figura: 'brilho', peso: 4, cores: ['#ffe08a', '#fff4cf', '#bfdbfe'], tam: [7, 17], vel: [9, 20] },
      { tipo: 'figura', figura: 'estrela', peso: 1, cores: ['#f6c453', '#fde68a'], tam: [9, 14], gira: 0.5, vel: [14, 24] },
    ],
    acumula: false,
    varal: { tipo: 'estrelas', cores: ['#f6c453', '#fff0b3', '#8b5cf6'], fio: '#5b4a86' },
    cena: { grupos: [[p(CAMELO, 5), p(PRESENTE_REIS, 4)], [p(ESTRELA_GUIA, 4, 'flutua')], [p(PRESENTE, 4, 'atras'), p(CAMELO, 4, 'atras'), p(COROA, 5)]], chao: ['#b98d52', '#8a6434'] },
    fundo: ['rgba(109, 40, 217, 0.24)', 'rgba(234, 179, 8, 0.16)'],
  },
  carnaval: {
    nome: 'Carnaval', saudacao: 'Bom Carnaval!',
    descricao: 'Confete e serpentina coloridos, bandeirolas e tiara de plumas',
    densidade: 13500, max: 96,
    particulas: [
      { tipo: 'confete', peso: 7, cores: COLORIDAS },
      { tipo: 'figura', figura: 'serpentina', peso: 2, cores: COLORIDAS, tam: [18, 28], gira: 0.8, vel: [26, 42] },
      { tipo: 'figura', figura: 'pena', peso: 1, cores: ['#ec4899', '#22c55e', '#a855f7'], tam: [15, 22], vira: true, gira: 0.4, vel: [16, 26] },
    ],
    acumula: true,
    varal: { tipo: 'bandeirolas', cores: COLORIDAS, fio: '#9ca3af' },
    cena: { grupos: [[p(MASCARA, 4), p(PANDEIRO, 4)], [p(MASCARA_2, 5)], [p(PANDEIRO, 4), p(MASCARA, 4)]], chao: ['#3a3a48', '#2a2a35'] },
    fundo: ['rgba(236, 72, 153, 0.24)', 'rgba(34, 197, 94, 0.18)'],
  },
  mulher: {
    nome: 'Dia da Mulher', saudacao: 'Feliz Dia da Mulher!',
    descricao: 'Pétalas lilases, borboletas, varal de flores e uma violeta na marca',
    densidade: 19000, max: 72,
    particulas: [
      { tipo: 'figura', figura: 'petala', peso: 6, cores: ['#d8b4fe', '#c084fc', '#a855f7', '#fde68a'], tam: [9, 15], vira: true, gira: 0.6, vel: [16, 30] },
      { tipo: 'figura', figura: 'flor', peso: 1, cores: ['#c084fc', '#e9d5ff'], tam: [13, 18], gira: 0.5, vel: [18, 28] },
      { tipo: 'figura', figura: 'borboleta', peso: 1, cores: ['#a855f7', '#d946ef'], tam: [15, 21], voa: true, vel: [9, 16] },
    ],
    acumula: true,
    varal: { tipo: 'flores', cores: ['#c084fc', '#e9d5ff', '#facc15'], fio: '#5b3b7a' },
    cena: { grupos: [[p(VIOLETA, 5), p(MIMOSA, 5)], [p(BORBOLETA, 4, 'voa')], [p(MIMOSA, 4, 'atras'), p(VIOLETA, 5), p(MIMOSA, 5)]], chao: GRAMA },
    fundo: ['rgba(147, 51, 234, 0.25)', 'rgba(250, 204, 21, 0.12)'],
  },
  pascoa: {
    nome: 'Páscoa', saudacao: 'Feliz Páscoa!',
    descricao: 'Pétalas em tons claros, varal de ovos pintados e orelhas de coelho',
    densidade: 20000, max: 70,
    particulas: [
      { tipo: 'figura', figura: 'petala', peso: 5, cores: ['#fbcfe8', '#bae6fd', '#fef08a', '#bbf7d0', '#ddd6fe'], tam: [9, 14], vira: true, gira: 0.6, vel: [16, 30] },
      { tipo: 'figura', figura: 'flor', peso: 1, cores: ['#fbcfe8', '#ffffff', '#bae6fd'], tam: [12, 17], gira: 0.5, vel: [16, 26] },
      { tipo: 'figura', figura: 'borboleta', peso: 0.7, cores: ['#7dd3fc', '#f9a8d4'], tam: [14, 19], voa: true, vel: [9, 16] },
    ],
    acumula: true,
    varal: { tipo: 'ovos', cores: ['#f49ac1', '#6cc5f0', '#f7d154', '#7fd99a', '#b39bf0'], fio: '#cbd5e1' },
    cena: { grupos: [[p(OVO, 4), p(OVO_2, 4), p(COELHO, 5)], [p(OVO_3, 4), p(OVO, 3, 'atras')], [p(COELHO, 4, 'atras'), p(OVO_2, 4), p(OVO_3, 5)]], chao: GRAMA },
    fundo: ['rgba(244, 114, 182, 0.2)', 'rgba(56, 189, 248, 0.19)'],
  },
  indigenas: {
    nome: 'Dia dos Povos Indígenas', saudacao: 'Viva os povos indígenas!',
    descricao: 'Penas de arara e folhas da mata caindo, varal de penas e grafismo na marca',
    densidade: 21000, max: 64,
    particulas: [
      { tipo: 'figura', figura: 'pena', peso: 3, cores: ['#dc2626', '#2563eb', '#f2b01e', '#16a34a'], tam: [15, 23], vira: true, gira: 0.35, vel: [14, 24] },
      { tipo: 'figura', figura: 'folha', peso: 3, cores: ['#2f9e5b', '#1f7a45', '#7cb342'], tam: [11, 18], vira: true, gira: 0.5, vel: [16, 28] },
    ],
    acumula: true,
    varal: { tipo: 'penas', cores: ['#dc2626', '#2563eb', '#f2b01e', '#16a34a'], fio: '#7a4a2a' },
    cena: { grupos: [[p(ARVORE_VERDE, 5, 'atras'), p(OCA, 5)], [p(ARARA, 4)], [p(CESTO, 4), p(OCA, 4, 'atras'), p(ARVORE_VERDE, 6)]], chao: ['#7c4f2a', '#5c381b'] },
    fundo: ['rgba(22, 163, 74, 0.21)', 'rgba(220, 38, 38, 0.15)'],
  },
  tiradentes: {
    nome: 'Tiradentes', saudacao: 'Libertas quæ sera tamen',
    descricao: 'As cores da Inconfidência: bandeirolas, a bandeira com o triângulo e Ouro Preto no rodapé',
    densidade: 21000, max: 66,
    particulas: [
      { tipo: 'confete', peso: 4, cores: ['#d11f2f', '#ffffff', '#16a34a', '#f3d9a0'] },
      { tipo: 'figura', figura: 'estrela', peso: 1, cores: ['#ffffff', '#f6c453'], tam: [8, 13], gira: 0.6, vel: [18, 30] },
    ],
    acumula: true,
    varal: { tipo: 'bandeirolas', cores: ['#d11f2f', '#f8fafc', '#16a34a'], fio: '#b8a88a' },
    cena: { grupos: [[p(IGREJA, 5)], [p(BANDEIRA_MG, 5)], [p(ARVORE_VERDE, 4, 'atras'), p(IGREJA, 4)]], chao: ['#6f7a58', '#525c3e'] },
    fundo: ['rgba(220, 38, 38, 0.19)', 'rgba(22, 163, 74, 0.15)'],
  },
  trabalho: {
    nome: 'Dia do Trabalho', saudacao: 'Feliz Dia do Trabalho!',
    descricao: 'Engrenagens girando, faíscas de solda, bandeirolas de obra e um capacete na marca',
    densidade: 25000, max: 56,
    particulas: [
      { tipo: 'figura', figura: 'engrenagem', peso: 3, cores: ['#94a3b8', '#cbd5e1', '#fbbf24', '#64748b'], tam: [12, 22], gira: 1.3, vel: [16, 30] },
      { tipo: 'faisca', peso: 2, cores: ['#ffd24d', '#ff9f1a', '#fff4cf'], sobe: true, vel: [22, 46] },
    ],
    acumula: false,
    varal: { tipo: 'bandeirolas', cores: ['#fbbf24', '#64748b'], fio: '#94a3b8' },
    cena: { grupos: [[p(CONE, 4), p(CAPACETE, 5)], [p(GUINDASTE, 4)], [p(MARTELO, 4), p(CONE, 4, 'atras'), p(CAPACETE, 5)]], chao: ['#64748b', '#475569'] },
    fundo: ['rgba(245, 158, 11, 0.21)', 'rgba(100, 116, 139, 0.24)'],
  },
  maes: {
    nome: 'Dia das Mães', saudacao: 'Feliz Dia das Mães!',
    descricao: 'Pétalas e corações caindo, varal de flores e uma rosa na marca',
    densidade: 18000, max: 78,
    particulas: [
      { tipo: 'figura', figura: 'petala', peso: 5, cores: ['#f9a8d4', '#f472b6', '#fda4af', '#fbcfe8'], tam: [9, 16], vira: true, gira: 0.6, vel: [16, 30] },
      { tipo: 'figura', figura: 'coracao', peso: 2, cores: ['#f472b6', '#fb7185', '#e11d63'], tam: [10, 17], vel: [18, 30] },
    ],
    acumula: true,
    varal: { tipo: 'flores', cores: ['#f9a8d4', '#f43f7e', '#fda4af'], fio: '#9d4b6e' },
    cena: { grupos: [[p(TULIPA, 5), p(TULIPA_2, 4), p(TULIPA_3, 5)], [p(CORACAO_CENA, 4, 'flutua')], [p(TULIPA_3, 4, 'atras'), p(TULIPA, 5), p(TULIPA_2, 5)]], chao: GRAMA },
    fundo: ['rgba(236, 72, 153, 0.24)', 'rgba(251, 113, 133, 0.16)'],
  },
  namorados: {
    nome: 'Dia dos Namorados', saudacao: 'Feliz Dia dos Namorados!',
    descricao: 'Chuva de corações, varal de corações e um coração batendo na marca',
    densidade: 16500, max: 84,
    particulas: [
      { tipo: 'figura', figura: 'coracao', peso: 5, cores: ['#ef3b5d', '#f472b6', '#fb7185', '#be123c'], tam: [8, 21], vel: [16, 36] },
      { tipo: 'figura', figura: 'petala', peso: 2, cores: ['#e11d48', '#9f1239'], tam: [10, 15], vira: true, gira: 0.6, vel: [16, 28] },
    ],
    acumula: true,
    varal: { tipo: 'coracoes', cores: ['#ef3b5d', '#f472b6', '#fb7185'], fio: '#7f1d3a' },
    cena: { grupos: [[p(ROSA, 5), p(CARTINHA, 4)], [p(CORACAO_GRANDE, 4, 'flutua'), p(CORACAO_CENA, 3, 'flutua')], [p(CARTINHA, 4), p(ROSA, 5)]], chao: ['#4a1d2e', '#331420'] },
    fundo: ['rgba(225, 29, 72, 0.26)', 'rgba(236, 72, 153, 0.18)'],
  },
  junina: {
    nome: 'Festa Junina', saudacao: 'Viva São João!',
    descricao: 'Bandeirinhas, faíscas da fogueira, fogos e chapéu de palha',
    densidade: 23000, max: 62,
    particulas: [
      { tipo: 'faisca', peso: 5, cores: ['#ffb020', '#ff6a00', '#ffd24d'], sobe: true, vel: [22, 44] },
      { tipo: 'figura', figura: 'bandeirinha', peso: 2, cores: ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899'], tam: [11, 16], vira: true, gira: 0.5, vel: [18, 32] },
    ],
    acumula: false,
    fogos: ['#ffd24d', '#ff6a00', '#22c55e', '#3b82f6', '#ec4899'],
    varal: { tipo: 'bandeirinhas', cores: ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899', '#f97316'], fio: '#a3a3a3' },
    cena: { grupos: [[p(MILHO, 5), p(MILHO, 4, 'atras')], [p(FOGUEIRA, 6, 'fogo')], [p(MILHO, 4, 'atras'), p(MILHO, 5)]], chao: ['#8a5a32', '#6b4423'] },
    fundo: ['rgba(249, 115, 22, 0.25)', 'rgba(234, 179, 8, 0.17)'],
  },
  amigo: {
    nome: 'Dia do Amigo', saudacao: 'Feliz Dia do Amigo!',
    descricao: 'Sorrisos, corações e confete, com um abraço na marca',
    densidade: 20000, max: 68,
    particulas: [
      { tipo: 'figura', figura: 'sorriso', peso: 3, cores: ['#fbc02d', '#ffd54f'], tam: [12, 20], gira: 0.5, vel: [18, 32] },
      { tipo: 'figura', figura: 'coracao', peso: 2, cores: ['#38a9f0', '#f472b6', '#ef4444'], tam: [9, 15], vel: [16, 28] },
      { tipo: 'confete', peso: 3, cores: ['#fbc02d', '#38a9f0', '#f472b6', '#4ade80'] },
    ],
    acumula: true,
    varal: { tipo: 'sorrisos', cores: ['#fbc02d', '#f472b6', '#ffd54f', '#38a9f0'], fio: '#94a3b8' },
    cena: { grupos: [[p(CACHORRO, 5), p(GATO, 5)], [p(FALA, 4, 'flutua')], [p(GATO, 4, 'atras'), p(CACHORRO, 5)]], chao: GRAMA },
    fundo: ['rgba(251, 192, 45, 0.2)', 'rgba(56, 169, 240, 0.21)'],
  },
  pais: {
    nome: 'Dia dos Pais', saudacao: 'Feliz Dia dos Pais!',
    descricao: 'Estrelas azuis e douradas, gravatas no varal e um boné na marca',
    densidade: 20000, max: 70,
    particulas: [
      { tipo: 'figura', figura: 'estrela', peso: 4, cores: ['#60a5fa', '#3b82f6', '#f6c453', '#e5e7eb'], tam: [8, 17], gira: 0.6, vel: [16, 32] },
      { tipo: 'figura', figura: 'brilho', peso: 1, cores: ['#bfdbfe', '#ffe08a'], tam: [8, 14], vel: [12, 22] },
    ],
    acumula: true,
    varal: { tipo: 'gravatas', cores: ['#3b82f6', '#f6c453', '#1e40af', '#e2574c'], fio: '#8aa6cc' },
    cena: { grupos: [[p(CANECA, 5), p(GRAVATA, 4)], [p(TROFEU, 5)], [p(GRAVATA, 4, 'atras'), p(CANECA, 5)]], chao: ['#334155', '#1e293b'] },
    fundo: ['rgba(59, 130, 246, 0.25)', 'rgba(234, 179, 8, 0.15)'],
  },
  folclore: {
    nome: 'Dia do Folclore', saudacao: 'Viva o folclore brasileiro!',
    descricao: 'Folhas no redemoinho do Saci, o boi-bumbá, bandeirinhas e o gorro vermelho na marca',
    densidade: 19000, max: 70,
    particulas: [
      { tipo: 'figura', figura: 'folha', peso: 4, cores: ['#3f9d4f', '#8bb84a', '#c98a2c'], tam: [11, 18], vira: true, gira: 1.2, vel: [18, 34] },
      { tipo: 'figura', figura: 'folha-seca', peso: 2, cores: ['#c2410c', '#d99a2b'], tam: [12, 18], vira: true, gira: 1.2, vel: [18, 34] },
      { tipo: 'figura', figura: 'brilho', peso: 1, cores: ['#fde047', '#bef264'], tam: [7, 13], vel: [10, 18] },
    ],
    acumula: true,
    varal: { tipo: 'bandeirinhas', cores: ['#dc2626', '#facc15', '#16a34a', '#2563eb'], fio: '#8a6a45' },
    cena: { grupos: [[p(BOI, 5)], [p(REDEMOINHO, 5, 'voa')], [p(VITORIA_REGIA, 5), p(BOI, 4)]], chao: GRAMA },
    fundo: ['rgba(220, 38, 38, 0.2)', 'rgba(22, 163, 74, 0.2)'],
  },
  independencia: {
    nome: 'Independência do Brasil', saudacao: 'Feliz 7 de Setembro!',
    descricao: 'Verde e amarelo: flores de ipê, fogos, bandeirolas e a bandeira na marca',
    densidade: 18000, max: 76,
    particulas: [
      { tipo: 'confete', peso: 5, cores: ['#0f9d4a', '#ffd91c', '#22c55e', '#1d4ed8', '#ffffff'] },
      { tipo: 'figura', figura: 'ipe', peso: 2, cores: ['#ffd91c', '#facc15'], tam: [12, 19], vira: true, gira: 0.8, vel: [18, 30] },
      { tipo: 'figura', figura: 'estrela', peso: 1, cores: ['#ffffff', '#ffd91c'], tam: [8, 13], gira: 0.6, vel: [18, 30] },
    ],
    acumula: true,
    fogos: ['#22c55e', '#ffd91c', '#60a5fa', '#ffffff'],
    varal: { tipo: 'losangos', cores: ['#ffd91c', '#0f9d4a', '#1d4ed8'], fio: '#7f9a86' },
    cena: { grupos: [[p(IPE, 6), p(BANDEIRA_BR, 4)], [p(BANDEIRA_BR, 5)], [p(BANDEIRA_BR, 4, 'atras'), p(IPE, 5), p(IPE, 6)]], chao: GRAMA },
    fundo: ['rgba(16, 163, 74, 0.26)', 'rgba(250, 204, 21, 0.18)'],
  },
  primavera: {
    nome: 'Primavera e Dia da Árvore', saudacao: 'Bem-vinda, primavera!',
    descricao: 'Flores de ipê, borboletas voando e árvores floridas no rodapé',
    densidade: 17500, max: 76,
    particulas: [
      { tipo: 'figura', figura: 'ipe', peso: 3, cores: ['#f9a8d4', '#facc15', '#e879f9'], tam: [11, 18], vira: true, gira: 0.7, vel: [16, 28] },
      { tipo: 'figura', figura: 'petala', peso: 4, cores: ['#fbcfe8', '#fde68a', '#f9a8d4'], tam: [8, 13], vira: true, gira: 0.6, vel: [16, 28] },
      { tipo: 'figura', figura: 'borboleta', peso: 1.4, cores: ['#fb923c', '#38bdf8', '#f472b6'], tam: [15, 22], voa: true, vel: [8, 16] },
    ],
    acumula: true,
    varal: { tipo: 'flores', cores: ['#f472b6', '#fb923c', '#e879f9', '#ffffff'], fio: '#3f7d4f' },
    cena: { grupos: [[p(ARVORE, 6), p(TULIPA_2, 4)], [p(BORBOLETA, 4, 'voa'), p(JOANINHA, 3)], [p(TULIPA, 4), p(IPE, 5), p(ARVORE, 6)]], chao: GRAMA },
    fundo: ['rgba(236, 72, 153, 0.2)', 'rgba(74, 222, 128, 0.18)'],
  },
  criancas: {
    nome: 'Dia das Crianças', saudacao: 'Feliz Dia das Crianças!',
    descricao: 'Balões subindo, confete, varal de balões e boné de hélice girando',
    densidade: 16000, max: 80,
    particulas: [
      { tipo: 'figura', figura: 'balao', peso: 2, cores: BALOES_FESTA, tam: [20, 32], sobe: true, vel: [20, 36] },
      { tipo: 'confete', peso: 4, cores: ['#ef4444', '#facc15', '#3b82f6', '#22c55e', '#ec4899'] },
      { tipo: 'figura', figura: 'estrela', peso: 1, cores: ['#facc15', '#ec4899', '#3b82f6'], tam: [9, 14], gira: 0.8, vel: [20, 34] },
    ],
    acumula: true,
    varal: { tipo: 'baloes', cores: ['#ef4444', '#f97316', '#facc15', '#22c55e', '#3b82f6', '#a855f7'], fio: '#cbd5e1' },
    cena: { grupos: [[p(BOLA, 4), p(URSO, 5)], [p(PIPA, 4, 'voa')], [p(URSO, 4, 'atras'), p(BOLA, 5)]], chao: GRAMA },
    fundo: ['rgba(250, 204, 21, 0.2)', 'rgba(59, 130, 246, 0.23)'],
  },
  professor: {
    nome: 'Dia dos Professores', saudacao: 'Obrigado, professores!',
    descricao: 'Letras e contas de giz, varal de lápis e maçãs e o capelo na marca',
    densidade: 21000, max: 62,
    particulas: [
      { tipo: 'figura', figura: 'letras', peso: 4, cores: ['#f8fafc', '#fde68a', '#bae6fd', '#fbcfe8'], tam: [15, 22], gira: 0.25, vel: [16, 28] },
      { tipo: 'figura', figura: 'estrela', peso: 1, cores: ['#facc15'], tam: [9, 14], gira: 0.6, vel: [18, 28] },
    ],
    acumula: false,
    varal: { tipo: 'lapis', cores: ['#facc15', '#ef4444', '#3b82f6', '#22c55e'], fio: '#c99a55' },
    cena: { grupos: [[p(LIVROS, 5), p(GLOBO, 4)], [p(LOUSA, 5)], [p(GLOBO, 4, 'atras'), p(LIVROS, 5)]], chao: ['#9a6a3a', '#7a5029'] },
    fundo: ['rgba(31, 122, 84, 0.27)', 'rgba(245, 158, 11, 0.16)'],
  },
  halloween: {
    nome: 'Halloween', saudacao: 'Feliz Halloween!',
    descricao: 'Folhas secas, morcegos voando, varal de abóboras acesas e chapéu de bruxa',
    densidade: 17000, max: 78,
    particulas: [
      { tipo: 'figura', figura: 'folha-seca', peso: 5, cores: ['#f97316', '#c2410c', '#a16207', '#dc2626'], tam: [12, 19], vira: true, gira: 0.8, vel: [18, 34] },
      { tipo: 'figura', figura: 'morcego', peso: 1.3, cores: ['#6d4aa3', '#4c2f7a'], tam: [18, 30], voa: true, vel: [8, 16] },
    ],
    acumula: true,
    varal: { tipo: 'aboboras', cores: ['#ff8a1f', '#f97316'], fio: '#4a3b57' },
    cena: { grupos: [[p(ABOBORA, 5, 'brilha'), p(LAPIDE, 4, 'atras')], [p(FANTASMA, 4, 'flutua')], [p(LAPIDE, 4, 'atras'), p(ABOBORA, 4, 'brilha'), p(ABOBORA, 6, 'brilha')]], chao: ['#2b1d3a', '#1c1328'] },
    fundo: ['rgba(249, 115, 22, 0.24)', 'rgba(126, 34, 206, 0.26)'],
  },
  republica: {
    nome: 'Proclamação da República', saudacao: 'Viva a República!',
    descricao: 'Estrelas do céu da bandeira, varal de estrelas e louros dourados na marca',
    densidade: 20000, max: 68,
    particulas: [
      { tipo: 'figura', figura: 'estrela', peso: 4, cores: ['#ffffff', '#93c5fd', '#ffd91c'], tam: [8, 16], gira: 0.5, vel: [14, 28] },
      { tipo: 'confete', peso: 2, cores: ['#1d4ed8', '#0f9d4a', '#ffd91c'] },
      { tipo: 'figura', figura: 'brilho', peso: 1, cores: ['#bfdbfe'], tam: [8, 15], vel: [10, 20] },
    ],
    acumula: true,
    varal: { tipo: 'estrelas', cores: ['#ffffff', '#ffd91c', '#60a5fa', '#34c36e'], fio: '#5877b8' },
    cena: { grupos: [[p(BANDEIRA_BR, 4), p(ARVORE_VERDE, 4, 'atras')], [p(PALACIO, 5)], [p(ARVORE_VERDE, 5), p(BANDEIRA_BR, 5)]], chao: ['#7c8a5a', '#5c6a3e'] },
    fundo: ['rgba(29, 78, 216, 0.28)', 'rgba(16, 163, 74, 0.17)'],
  },
  consciencia: {
    nome: 'Consciência Negra', saudacao: 'Viva Zumbi e Dandara!',
    descricao: 'Cores e estampas da África, atabaque e berimbau, e o pente garfo na marca',
    densidade: 20000, max: 66,
    particulas: [
      { tipo: 'confete', peso: 4, cores: ['#d62828', '#f6c02c', '#1f9d55', '#f3e2c0'] },
      { tipo: 'figura', figura: 'folha', peso: 2, cores: ['#1f9d55', '#5fae4f', '#c98a2c'], tam: [11, 17], vira: true, gira: 0.5, vel: [16, 28] },
      { tipo: 'figura', figura: 'brilho', peso: 1, cores: ['#f6c02c'], tam: [8, 15], vel: [10, 20] },
    ],
    acumula: true,
    varal: { tipo: 'panos', cores: ['#d62828', '#f6c02c', '#1f9d55', '#e07a1f'], fio: '#8a5a32' },
    cena: { grupos: [[p(BAOBA, 6), p(ATABAQUE, 4)], [p(BERIMBAU, 4), p(ATABAQUE, 5)], [p(ATABAQUE, 4, 'atras'), p(BAOBA, 6)]], chao: ['#a5622e', '#7d4419'] },
    fundo: ['rgba(214, 40, 40, 0.22)', 'rgba(31, 157, 85, 0.2)'],
  },
  natal: {
    nome: 'Natal', saudacao: 'Feliz Natal!',
    descricao: 'Neve caindo e juntando nas barras, luzinhas e gorro de Natal',
    densidade: 13000, max: 100,
    particulas: [{ tipo: 'neve', peso: 1 }],
    acumula: true,
    neveMacia: true,
    varal: { tipo: 'luzes', cores: ['#ff3b4e', '#2fe07f', '#ffc93d', '#4aa8ff', '#c46bff'], fio: '#17311f' },
    cena: { grupos: [[p(PINHEIRO, 5), p(PRESENTE, 4), p(PINHEIRO, 4, 'atras')], [p(BONECO, 5), p(PRESENTE_2, 4)], [p(PRESENTE, 4, 'atras'), p(PINHEIRO, 4, 'atras'), p(PINHEIRO, 6)]], chao: ['#f2f6fb', '#d6dee8'] },
    fundo: ['rgba(220, 38, 38, 0.24)', 'rgba(22, 163, 74, 0.21)'],
  },
};
