/** Que aparelho é este (TV, celular): ajusta o fundo da escolha de perfil e os efeitos de época. */

/** Smart TV (Tizen, webOS, Android TV, Fire TV...): sem reflexo no chão e volume mais baixo. */
export function ehTv(): boolean {
  const ua = navigator.userAgent;
  return /SMART-TV|SmartTV|Tizen|Web0S|webOS|NetCast|BRAVIA|HbbTV|AFT[A-Z]|Android TV|GoogleTV|CrKey/i.test(ua);
}
