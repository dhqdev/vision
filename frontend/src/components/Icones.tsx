/** Ícones de linha (24×24) usados no app inteiro. */
const tr = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round", strokeLinejoin: "round" } as const;

export const IconeInicio = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M3 11 12 3l9 8" /><path d="M5 10v10h14V10" /></svg>;
export const IconeInicioCheio = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M3 10.5 12 3l9 7.5V21a1 1 0 0 1-1 1h-5v-7h-6v7H4a1 1 0 0 1-1-1z" /></svg>;
export const IconeFilmes = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M7 3v18M17 3v18M3 8h4M3 16h4M17 8h4M17 16h4" /></svg>;
export const IconeBusca = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>;
export const IconeLista = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z" /></svg>;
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
export const IconeFechar = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>;
export const IconeVoltar = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6" /></svg>;
export const IconeSeta = () => <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m6.5 9.5 5.5 5.5 5.5-5.5" /></svg>;
export const IconeCompartilhar = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" /><path d="M12 3v13M7 8l5-5 5 5" /></svg>;
export const IconeOlho = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>;
export const IconeSair = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><path d="m16 17 5-5-5-5M21 12H9" /></svg>;
export const IconeEscudo = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M12 3 4 6v6c0 5 3.4 8.5 8 9 4.6-.5 8-4 8-9V6z" /></svg>;
export const IconeCodigo = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="m8 7-5 5 5 5M16 7l5 5-5 5" /></svg>;
export const IconeMensagens = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M21 12a8.5 8.5 0 0 1-12.4 7.6L3 21l1.5-5.4A8.5 8.5 0 1 1 21 12Z" /></svg>;
export const IconeSeries = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="2" y="5" width="20" height="14" rx="2" /><path d="M8 22h8M12 19v3" /><path d="m10 9.5 4.5 2.5-4.5 2.5z" /></svg>;
export const IconeAoVivo = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="2" y="7" width="20" height="14" rx="2" /><path d="m7 2 5 5 5-5" /><circle cx="17.5" cy="11.5" r="1" fill="currentColor" stroke="none" /></svg>;
export const IconeRadio = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><rect x="2" y="8" width="20" height="13" rx="2" /><path d="M6 8 17 3" /><circle cx="16" cy="14.5" r="3" /><path d="M6 13h4M6 17h4" /></svg>;
export const IconeAnime = () => <svg viewBox="0 0 24 24" {...tr} aria-hidden="true"><path d="M12 3.5 14.6 9l5.9.6-4.4 4 1.3 5.9L12 16.5l-5.4 3 1.3-5.9-4.4-4L9.4 9z" /></svg>;
