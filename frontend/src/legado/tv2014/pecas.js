/*
 * LG de 2014 e 2015 (webOS 1 e 2): o navegador delas é o WebKit de antes do Chrome, sem Map,
 * Set, Symbol nem Promise. Este arquivo (vite/tv2014.ts) dá o que falta antes de o resto
 * começar. Só essas TVs baixam: o index.html pergunta primeiro.
 *
 * Primeiro a linguagem, com o core-js; depois o navegador (navegador.js) e a língua (idioma.js).
 */
import 'core-js/modules/es.symbol.js';
import 'core-js/modules/es.symbol.description.js';
import 'core-js/modules/es.symbol.async-iterator.js';
import 'core-js/modules/es.symbol.has-instance.js';
import 'core-js/modules/es.symbol.iterator.js';
import 'core-js/modules/es.symbol.to-primitive.js';
import 'core-js/modules/es.symbol.to-string-tag.js';
import 'core-js/modules/es.symbol.unscopables.js';
import 'core-js/modules/es.object.to-string.js';
import 'core-js/modules/es.object.set-prototype-of.js';
import 'core-js/modules/es.object.get-prototype-of.js';
import 'core-js/modules/es.object.is.js';
import 'core-js/modules/es.function.name.js';
import 'core-js/modules/es.array.iterator.js';
import 'core-js/modules/es.array.of.js';
import 'core-js/modules/es.array-buffer.is-view.js';
import 'core-js/modules/es.string.iterator.js';
import 'core-js/modules/es.string.repeat.js';
import 'core-js/modules/es.string.code-point-at.js';
import 'core-js/modules/es.string.raw.js';
import 'core-js/modules/es.number.epsilon.js';
import 'core-js/modules/es.number.is-finite.js';
import 'core-js/modules/es.number.is-integer.js';
import 'core-js/modules/es.number.is-nan.js';
import 'core-js/modules/es.number.is-safe-integer.js';
import 'core-js/modules/es.number.max-safe-integer.js';
import 'core-js/modules/es.number.min-safe-integer.js';
import 'core-js/modules/es.number.parse-float.js';
import 'core-js/modules/es.number.parse-int.js';
import 'core-js/modules/es.math.trunc.js';
import 'core-js/modules/es.math.sign.js';
import 'core-js/modules/es.math.log2.js';
import 'core-js/modules/es.math.log10.js';
import 'core-js/modules/es.math.hypot.js';
import 'core-js/modules/es.math.clz32.js';
import 'core-js/modules/es.math.imul.js';
import 'core-js/modules/es.math.fround.js';
import 'core-js/modules/es.map.js';
import 'core-js/modules/es.set.js';
import 'core-js/modules/es.weak-map.js';
import 'core-js/modules/es.weak-set.js';
import 'core-js/modules/es.promise.js';
import './navegador.js';
import './idioma.js';
