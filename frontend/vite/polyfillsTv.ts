/**
 * Polyfills do pacote antigo (TVs LG webOS 3–4 e Samsung Tizen 3–4, Chromium 38 a 63).
 *
 * Antes o plugin-legacy escolhia sozinho, pelo que o código usa (`polyfills: true`). Para o
 * Chromium 38 ele punha também os que TROCAM funções que a TV já tem por versões em
 * JavaScript, só para cobrir detalhes da especificação que o app não usa: JSON.parse virava um
 * leitor de JSON escrito em JS, Object.defineProperty passava por um embrulho do Symbol, toda
 * RegExp, todo map/filter/slice/concat de lista e todo replace/split de texto passavam por
 * embrulhos. Medido no Chromium 39 (dez/2026): metade do processador ia nesses embrulhos, e
 * numa LG de 2016 isso é a diferença entre abrir e travar.
 *
 * Agora a lista é esta, escrita à mão: só o que FALTA no Chromium 38 (conferido nele) e o app
 * usa. Ficaram de fora, de propósito, os que trocam o que a TV já tem: es.symbol*,
 * es.json.*, es.regexp.*, es.string.{match,replace,search,split,trim,iterator},
 * es.array.{concat,filter,map,slice,splice,push,unshift,index-of,last-index-of,reduce,sort},
 * es.object.{keys,get-own-property-descriptor,get-prototype-of,to-string}, es.number.constructor,
 * es.promise (o Promise nativo do Chromium 38 basta), es.map, es.set, es.weak-map,
 * es.error.cause, es.date.to-primitive, es.math.hypot.
 *
 * Código novo que usar algo que o Chromium 38 não tem: acrescente o módulo aqui (o nome é o do
 * arquivo em node_modules/core-js/modules) e confira a tela no Chromium 39 (docs: memória do
 * projeto, tv-webos). Regex com grupo nomeado ou flag y/s/u criada em tempo de execução não
 * funciona na TV sem os embrulhos: evite.
 */
const MODULOS = [
  // Listas
  'es.array.at', 'es.array.fill', 'es.array.find', 'es.array.find-index', 'es.array.flat',
  'es.array.flat-map', 'es.array.from', 'es.array.includes', 'es.array.unscopables.flat',
  'es.array.unscopables.flat-map', 'esnext.array.group',
  // Objetos
  'es.object.assign', 'es.object.entries', 'es.object.from-entries',
  'es.object.get-own-property-descriptors', 'es.object.values', 'es.global-this',
  'es.reflect.construct',
  // Promise (só o que falta no nativo)
  'es.promise.finally', 'es.promise.all-settled',
  // Texto
  'es.string.at-alternative', 'es.string.ends-with', 'es.string.from-code-point',
  'es.string.includes', 'es.string.pad-end', 'es.string.pad-start', 'es.string.starts-with',
  'es.string.trim-start',
  // Map, Set e WeakMap: os métodos novos, sobre os nativos
  'es.map.get-or-insert', 'es.map.get-or-insert-computed', 'es.weak-map.get-or-insert',
  'es.weak-map.get-or-insert-computed', 'es.set.difference.v2', 'es.set.intersection.v2',
  'es.set.is-disjoint-from.v2', 'es.set.is-subset-of.v2', 'es.set.is-superset-of.v2',
  'es.set.symmetric-difference.v2', 'es.set.union.v2',
  // Iteradores
  'es.iterator.constructor', 'es.iterator.every', 'es.iterator.filter', 'es.iterator.find',
  'es.iterator.flat-map', 'es.iterator.for-each', 'es.iterator.map', 'es.iterator.reduce',
  'es.iterator.some',
  // DOM. Endereços (web.url*) ficam de fora de propósito: o core-js troca o URL da TV, que é
  // nativo, por um em JavaScript. O que falta (URLSearchParams) está em src/legado/polyfills.js.
  'web.dom-collections.for-each', 'web.dom-collections.iterator',
]

export const polyfillsTv: string[] = MODULOS.map((m) => `core-js/modules/${m}.js`)
