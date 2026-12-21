/**
 * Onboarding: marcado ao criar a conta (Login, cadastro) e desmarcado no fim.
 * Fica no aparelho, por conta. Conta nova criada pela administração (sem passar
 * pelo cadastro daqui) também ganha o onboarding nos primeiros dias.
 */
import type { User } from '../types';

const CHAVE = 'vision.onboarding';
const FEITO = 'vision.onboarding.feito.';
export const EVENTO_ONBOARDING = 'vision-onboarding-mudou';
const SEMANA = 7 * 86_400_000;

interface Pendente { email: string; nome: string; em: number }

function ler(): Pendente | null {
  try {
    const v = JSON.parse(localStorage.getItem(CHAVE) || 'null');
    return v && typeof v.email === 'string' ? v : null;
  } catch { return null; }
}

function feito(id: string): boolean {
  try { return localStorage.getItem(FEITO + id) === '1'; } catch { return true; }
}

/** Quem acabou de criar a conta aqui: o onboarding abre logo depois. */
export function marcarOnboarding(email: string, nome: string): void {
  try { localStorage.setItem(CHAVE, JSON.stringify({ email: email.trim().toLowerCase(), nome: nome.trim(), em: Date.now() })); } catch { /* sem armazenamento */ }
  window.dispatchEvent(new Event(EVENTO_ONBOARDING));
}

export function concluirOnboarding(u: User | null): void {
  try {
    localStorage.removeItem(CHAVE);
    if (u) localStorage.setItem(FEITO + u.id, '1');
  } catch { /* sem armazenamento */ }
  window.dispatchEvent(new Event(EVENTO_ONBOARDING));
}

/** O onboarding desta conta, se ainda falta (null = nada pendente). */
export function onboardingDe(u: User | null): { nome: string } | null {
  if (!u || feito(u.id)) return null;
  const p = ler();
  if (p && p.email === u.email.toLowerCase() && Date.now() - p.em < SEMANA) return { nome: p.nome || u.name };
  // Conta criada há poucos dias (pela administração, ou em outro aparelho).
  const criada = Date.parse(u.createdAt);
  if (criada && Date.now() - criada < SEMANA) return { nome: u.name };
  return null;
}
