/*
 * Polyfills de pacotes para navegadores antigos (pacote "legacy", ver vite.config.ts).
 * Os imports são resolvidos pelo build; o resto do arquivo é ES5, porque vai para o
 * navegador sem passar pelo Babel.
 */
// Só pacotes em ESM ou script solto: um pacote CommonJS faria o build embrulhar o código num
// ajudante escrito com `=>`, que o Chromium 38 não lê (por isso o scroll fica em polyfills.js).
import 'whatwg-fetch';
import 'abortcontroller-polyfill/dist/polyfill-patch-fetch';
import ResizeObserverPolyfill from 'resize-observer-polyfill';

if (!window.ResizeObserver) window.ResizeObserver = ResizeObserverPolyfill;
