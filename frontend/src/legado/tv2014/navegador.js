/*
 * O navegador da LG de 2014 e 2015: nomes que ele só conhece com o prefixo -webkit-, eventos que
 * não se criam com `new` e as folhas de estilo com prefixo, que o build deixa prontas ao lado das
 * outras (vite/tv2014.ts). ES5, porque vai para a TV sem passar pelo Babel.
 */
import { comPrefixo, transicao } from './prefixo.js';

(function () {
  'use strict';
  var w = window, d = document, estilo = d.documentElement.style;

  w.MutationObserver = w.MutationObserver || w.WebKitMutationObserver;
  w.URL = w.URL || w.webkitURL;
  w.requestAnimationFrame = w.requestAnimationFrame || w.webkitRequestAnimationFrame || function (f) { return setTimeout(function () { f(+new Date()); }, 16); };
  w.cancelAnimationFrame = w.cancelAnimationFrame || w.webkitCancelAnimationFrame || clearTimeout;
  if (!w.performance) w.performance = {};
  if (!w.performance.now) { var comeco = +new Date(); w.performance.now = w.performance.webkitNow || function () { return +new Date() - comeco; }; }

  /* `el.style.transform = …` (é como o React escreve o estilo de cada elemento). */
  ['flex', 'flexGrow', 'flexShrink', 'flexBasis', 'flexDirection', 'flexWrap', 'justifyContent', 'alignItems', 'alignSelf', 'alignContent', 'order',
    'transform', 'transformOrigin', 'transformStyle', 'perspective', 'backfaceVisibility', 'transition', 'transitionProperty', 'transitionDuration', 'transitionDelay',
    'transitionTimingFunction', 'animation', 'animationName', 'animationDuration', 'animationDelay', 'animationPlayState', 'filter', 'userSelect'].forEach(function (nome) {
    var com = 'webkit' + nome.charAt(0).toUpperCase() + nome.slice(1);
    if (nome in estilo || !(com in estilo)) return;
    Object.defineProperty(w.CSSStyleDeclaration.prototype, nome, {
      configurable: true,
      get: function () { return this[com]; },
      set: function (v) { this[com] = nome.indexOf('transition') === 0 ? transicao(String(v)) : v; }
    });
  });

  /* new Event(…), new CustomEvent(…), new KeyboardEvent(…). */
  ['Event', 'CustomEvent', 'KeyboardEvent', 'MouseEvent'].forEach(function (nome) {
    var antigo = w[nome];
    try { new antigo('x'); return; } catch (e) { /* só com createEvent */ }
    function Novo(tipo, o) {
      var e;
      o = o || {};
      if (nome === 'CustomEvent') { e = d.createEvent('CustomEvent'); e.initCustomEvent(tipo, !!o.bubbles, !!o.cancelable, o.detail === undefined ? null : o.detail); return e; }
      e = d.createEvent('Event');
      e.initEvent(tipo, !!o.bubbles, !!o.cancelable);
      return e;
    }
    Novo.prototype = antigo ? antigo.prototype : w.Event.prototype;
    w[nome] = Novo;
  });

  /* As folhas de estilo: a de um arquivo tem a sua cópia com prefixo; a que a tela escreve muda aqui. */
  function trocar(no) {
    if (no.tagName === 'STYLE') {
      var antes = no.textContent, depois = comPrefixo(antes);
      if (depois !== antes) no.textContent = depois;
    } else if (no.tagName === 'LINK' && no.getAttribute('rel') === 'stylesheet' && /\/assets\/[^?]*\.css$/.test(no.href) && !/\.tv2014\.css$/.test(no.href)) {
      no.href = no.href.replace(/\.css$/, '.tv2014.css');
    }
  }
  new w.MutationObserver(function (mudancas) {
    mudancas.forEach(function (m) { for (var i = 0; i < m.addedNodes.length; i++) trocar(m.addedNodes[i]); });
  }).observe(d.documentElement, { childList: true, subtree: true });

  /*
   * Sem object-fit, a imagem deforma para encher a caixa. O que a folha pediu vem na letra e no recuo
   * dela (prefixo.js). "contain": a imagem ganha uma margem por dentro. "cover": ela cresce, e a caixa
   * em volta corta o que sobra; a margem negativa faz ela ocupar o mesmo lugar de antes.
   */
  function encaixe(i) {
    var g = getComputedStyle(i), como = /cover|contain/.exec(g.fontFamily), l = i.offsetWidth, a = i.offsetHeight, razao = i.naturalWidth / i.naturalHeight;
    if (!como || !l || !a || !razao || Math.abs(l / a / razao - 1) < 0.02) return null;
    var larga = l / a > razao; // a caixa é mais larga do que a imagem
    if (como[0] === 'contain') return { boxSizing: 'border-box', padding: larga ? '0 ' + (l - a * razao) / 2 + 'px' : (a - l / razao) / 2 + 'px 0' };
    var nl = larga ? l : a * razao, na = larga ? l / razao : a, alto = parseFloat(g.textIndent) / 100 || 0.5;
    function margem(lado, sobra) { return parseFloat(g['margin' + lado]) - sobra + 'px'; }
    return { width: nl + 'px', height: na + 'px', maxWidth: 'none', maxHeight: 'none',
      margin: [margem('Top', (na - a) * alto), margem('Right', (nl - l) / 2), margem('Bottom', (na - a) * (1 - alto)), margem('Left', (nl - l) / 2)].join(' ') };
  }
  var chegaram = [];
  if (!('objectFit' in estilo)) d.addEventListener('load', function (e) {
    if (e.target.tagName !== 'IMG' || chegaram.push(e.target) > 1) return;
    w.requestAnimationFrame(function () {
      var imagens = chegaram, p;
      chegaram = [];
      imagens.forEach(function (i) { for (p in i.encaixe) i.style[p] = ''; }); // a mesma <img>, com outra imagem
      // Primeiro mede todas, depois muda todas: a TV só refaz as contas da tela uma vez.
      imagens.map(encaixe).forEach(function (muda, n) {
        imagens[n].encaixe = muda;
        for (p in muda) imagens[n].style[p] = muda[p];
      });
    });
  }, true);

  /* O botão deste navegador é um flex que não passa o alinhamento para o que tem dentro (o meio, vite/tv2014.ts). */
  var jeito = d.createElement('style');
  jeito.textContent = 'button > * { -webkit-align-self: center; } button > svg { -webkit-flex: none; } .tv-teclado button { display: block !important; } .dlg-botao { display: inline-block !important; }';
  d.documentElement.firstChild.appendChild(jeito);

  /* O teclado e o mouse existem, mas isto não: sem a conta, a TV parece ter toque. */
  if (!w.matchMedia) w.matchMedia = function (q) { return { matches: false, media: q, addListener: function () {}, removeListener: function () {} }; };
})();
