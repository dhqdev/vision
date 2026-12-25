/*
 * CSS com os nomes antigos (-webkit-) para a LG de 2014 e 2015, que não conhece flex, transform e
 * transition sem prefixo, nem object-fit de jeito nenhum. Usado no build, para as folhas grandes
 * (vite/tv2014.ts), e na TV, para as que as telas escrevem numa <style> (navegador.js). ES5: vai
 * para a TV.
 */
var PROPS = ['flex', 'flex-grow', 'flex-shrink', 'flex-basis', 'flex-direction', 'flex-wrap', 'flex-flow', 'justify-content', 'align-items', 'align-self',
  'align-content', 'order', 'transform', 'transform-origin', 'transform-style', 'perspective', 'perspective-origin', 'backface-visibility', 'transition',
  'transition-property', 'transition-duration', 'transition-delay', 'transition-timing-function', 'filter', 'user-select'].join('|');
var DECLARACAO = new RegExp('([;{])\\s*(' + PROPS + ')\\s*:([^;}]*)', 'g');
var ALTURA = { top: '0.1%', center: '50%', bottom: '100%' }; // zero é o recuo de quem não pediu nada

/** O valor de um transition também tem nome de propriedade. */
export function transicao(valor) {
  return valor.replace(/(^|[\s,])(transform|filter|flex)/g, '$1-webkit-$2');
}

/**
 * O object-fit e o object-position da imagem, copiados para onde o navegador.js consegue ler
 * (encaixar): a letra e o recuo do texto, que numa imagem não mudam nada. Da posição, só a altura.
 */
function encaixe(declaracao, _antes, qual, valor) {
  var alto = valor.trim().split(/\s+/)[1] || 'center';
  return declaracao + (qual === 'fit' ? ";font-family:'" + valor.trim() + "'" : ';text-indent:' + (ALTURA[alto] || alto));
}

export function comPrefixo(css) {
  return css
    .replace(/([;{])\s*object-(fit|position)\s*:([^;}]*)/g, encaixe)
    .replace(/([;{])\s*display\s*:\s*(inline-)?flex/g, '$1display:-webkit-$2flex')
    .replace(DECLARACAO, function (_t, antes, prop, valor) {
      return antes + '-webkit-' + prop + ':' + (prop.indexOf('transition') === 0 ? transicao(valor) : valor);
    });
}
