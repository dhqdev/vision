/** Ícones de linha (24×24) usados no app inteiro. */
const tr = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const IconeInicio = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M3 11 12 3l9 8" /><path d="M5 10v10h14V10" /></svg>;
export const IconeInicioCheio = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z" /></svg>;
export const IconeFilmes = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4" /></svg>;
export const IconeBusca = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
export const IconeLista = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></svg>;
export const IconeTv = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="2.5" y="4.5" width="19" height="12.5" rx="2.4" /><path d="M8 20.5h8" /></svg>;
export const IconeQr = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="3.5" y="3.5" width="6.500" height="6.500" rx="1.600" /><rect x="14" y="3.500" width="6.500" height="6.500" rx="1.600" /><rect x="3.500" y="14" width="6.500" height="6.500" rx="1.600" /><path d="M14 14h3v3m3.500-3v.1M14 20.500h.1m3.400 0h3V17" /></svg>;
export const IconeAddons = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M9 3h6v4a2 2 0 1 0 4 0h2v6h-2a2 2 0 1 0 0 4h2v4h-6v-2a2 2 0 1 0-4 0v2H3v-6h2a2 2 0 1 0 0-4H3V7h6z" /></svg>;
export const IconeAjustes = () => (
  <svg viewBox="0 0 24 24" {...tr} aria-hidden="true">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
  </svg>
);
export const IconePlay = ({ tamanho = 22 }: { tamanho?: number }) => (
  <svg viewBox="0 0 24 24" width={tamanho} height={tamanho} fill="currentColor" aria-hidden="true"><path d="M7 4.5v15a1 1 0 0 0 1.5.86l12.2-7.5a1 1 0 0 0 0-1.72L8.5 3.64A1 1 0 0 0 7 4.5Z" /></svg>
);
export const IconeMais = ({ tamanho = 22 }: { tamanho?: number }) => (
  <svg viewBox="0 0 24 24" width={tamanho} height={tamanho} fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
);
export const IconeOk = ({ tamanho = 22 }: { tamanho?: number }) => (
  <svg viewBox="0 0 24 24" width={tamanho} height={tamanho} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5 10 17 19 7" /></svg>
);
export const IconeInfo = ({ tamanho = 22 }: { tamanho?: number }) => (
  <svg viewBox="0 0 24 24" width={tamanho} height={tamanho} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9.5" /><path d="M12 11v6M12 7.5v.01" /></svg>
);
export const IconeSeta = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6.5 9.5 5.5 5.5 5.5-5.5" /></svg>;
export const IconeSair = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></svg>;
export const IconePerfis = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><circle cx="9" cy="8" r="3.4" /><path d="M2.8 19.5c.6-3.4 3-5.3 6.2-5.3s5.6 1.9 6.2 5.3" /><path d="M16 4.9a3.2 3.2 0 0 1 0 6.2M17.6 14.4c2 .6 3.3 2.3 3.7 5.1" /></svg>;
export const IconeEscudo = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.4 8.5 8 9 4.6-.5 8-4 8-9V6z" /></svg>;
export const IconeCodigo = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5" /></svg>;
export const IconeMensagens = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3 21l1.5-5.4A8.5 8.5 0 1 1 21 12Z" /></svg>;
/** Séries: os episódios empilhados (a TV ao vivo é a TV com antena). */
export const IconeSeries = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="3" y="8" width="18" height="13" rx="2.5" /><path d="M6.5 4.8h11M9 2h6" /><path d="m10.4 11.6 4.2 2.9-4.2 2.9z" /></svg>;
export const IconeAoVivo = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2" /><path d="m7 2 5 5 5-5" /><circle cx="17.5" cy="11.5" r="1" fill="currentColor" stroke="none" /></svg>;
