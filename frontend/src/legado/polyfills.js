/*
 * Polyfills do Vision para navegadores antigos (TVs LG webOS 3–4 e Samsung Tizen 3–4,
 * Chromium 38 a 63). Só entram no pacote "legacy" (vite.config.ts, plugin-legacy), que
 * só esses navegadores baixam: o site moderno não carrega nada disto.
 *
 * Escrito em ES5 de propósito: este arquivo vai para o navegador sem passar pelo Babel.
 * O resto (Object.assign, URL, Array.from...) vem do core-js, numa lista feita à mão
 * (vite/polyfillsTv.ts); o IntersectionObserver vem de observadorLeve.js.
 */
(function () {
  'use strict';
  var w = window;
  var d = document;
  var EP = w.Element && w.Element.prototype;

  function definir(obj, nome, valor) {
    if (!obj || nome in obj) return;
    try {
      Object.defineProperty(obj, nome, { value: valor, configurable: true, writable: true });
    } catch (e) {
      obj[nome] = valor;
    }
  }

  // Listas de bytes (Uint8Array e as outras): até o Chromium 44 elas só têm set() e subarray().
  // O hls.js lê o vídeo com indexOf, fill e slice: sem eles nenhum canal nem filme em HLS abria
  // na TV. Laços simples, que isto roda em cada byte do vídeo.
  var listas = ['Int8Array', 'Uint8Array', 'Uint8ClampedArray', 'Int16Array', 'Uint16Array',
    'Int32Array', 'Uint32Array', 'Float32Array', 'Float64Array'];
  function desde(n, tam, padrao) {
    var v = n === undefined ? padrao : (n | 0);
    return v < 0 ? Math.max(tam + v, 0) : Math.min(v, tam);
  }
  var metodos = {
    indexOf: function (valor, de) {
      for (var i = desde(de, this.length, 0), n = this.length; i < n; i++) if (this[i] === valor) return i;
      return -1;
    },
    lastIndexOf: function (valor, de) {
      var i = de === undefined ? this.length - 1 : (de < 0 ? this.length + de : Math.min(de, this.length - 1));
      for (; i >= 0; i--) if (this[i] === valor) return i;
      return -1;
    },
    includes: function (valor, de) { return this.indexOf(valor, de) !== -1; },
    fill: function (valor, de, ate) {
      for (var i = desde(de, this.length, 0), n = desde(ate, this.length, this.length); i < n; i++) this[i] = valor;
      return this;
    },
    slice: function (de, ate) {
      var i = desde(de, this.length, 0), n = desde(ate, this.length, this.length);
      var copia = new this.constructor(Math.max(0, n - i));
      if (n > i) copia.set(this.subarray(i, n));
      return copia;
    },
    map: function (f, eu) {
      var copia = new this.constructor(this.length);
      for (var i = 0; i < this.length; i++) copia[i] = f.call(eu, this[i], i, this);
      return copia;
    },
    find: function (f, eu) { for (var i = 0; i < this.length; i++) if (f.call(eu, this[i], i, this)) return this[i]; },
    findIndex: function (f, eu) { for (var i = 0; i < this.length; i++) if (f.call(eu, this[i], i, this)) return i; return -1; },
    reverse: function () {
      for (var i = 0, j = this.length - 1; i < j; i++, j--) { var t = this[i]; this[i] = this[j]; this[j] = t; }
      return this;
    },
    copyWithin: function (para, de, ate) {
      var d0 = desde(para, this.length, 0), i = desde(de, this.length, 0), n = desde(ate, this.length, this.length);
      n = Math.min(n, i + this.length - d0);
      if (n > i) this.set(new this.constructor(this.subarray(i, n)), d0);
      return this;
    },
    sort: function (f) { this.set(Array.prototype.slice.call(this).sort(f || function (x, y) { return x - y; })); return this; },
    filter: function (f, eu) { return new this.constructor(Array.prototype.filter.call(this, f, eu)); }
  };
  ['forEach', 'some', 'every', 'reduce', 'reduceRight', 'join'].forEach(function (nome) { metodos[nome] = Array.prototype[nome]; });
  listas.forEach(function (tipo) {
    var T = w[tipo];
    if (!T) return;
    for (var nome in metodos) definir(T.prototype, nome, metodos[nome]);
    definir(T, 'from', function (lista, f, eu) { return new this(f ? Array.prototype.map.call(Array.from(lista), f, eu) : Array.from(lista)); });
    definir(T, 'of', function () { return new this(Array.prototype.slice.call(arguments)); });
  });
  if (w.ArrayBuffer) definir(w.ArrayBuffer.prototype, 'slice', function (de, ate) { return new Uint8Array(this).slice(de, ate).buffer; });

  // KeyboardEvent.key (Chrome 51): o controle remoto da TV manda keyCode. O app (D-pad,
  // player, atalhos) compara e.key: aqui ele nasce do keyCode.
  var TECLAS = {
    8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Control', 18: 'Alt', 19: 'Pause',
    27: 'Escape', 32: ' ', 33: 'PageUp', 34: 'PageDown', 35: 'End', 36: 'Home',
    37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 45: 'Insert', 46: 'Delete',
    112: 'F1', 113: 'F2', 114: 'F3', 115: 'F4', 116: 'F5', 117: 'F6', 118: 'F7', 119: 'F8',
    120: 'F9', 121: 'F10', 122: 'F11', 123: 'F12',
    186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`', 219: '[', 220: '\\', 221: ']', 222: "'",
    // Controle LG e Samsung
    412: 'MediaRewind', 413: 'MediaStop', 415: 'MediaPlay', 417: 'MediaFastForward',
    427: 'ChannelUp', 428: 'ChannelDown', 403: 'ColorF0Red', 404: 'ColorF1Green', 405: 'ColorF2Yellow',
    406: 'ColorF3Blue', 457: 'Info', 461: 'GoBack', 10009: 'GoBack', 10252: 'MediaPlayPause'
  };
  if (w.KeyboardEvent && !('key' in w.KeyboardEvent.prototype)) {
    try {
      Object.defineProperty(w.KeyboardEvent.prototype, 'key', {
        configurable: true,
        get: function () {
          var c = this.keyCode || this.which || 0;
          if (TECLAS[c]) return TECLAS[c];
          if (c >= 48 && c <= 57) return String.fromCharCode(c);
          if (c >= 96 && c <= 105) return String.fromCharCode(c - 48);
          if (c >= 65 && c <= 90) {
            var letra = String.fromCharCode(c);
            return this.shiftKey ? letra : letra.toLowerCase();
          }
          var id = this.keyIdentifier;
          if (id && id.indexOf('U+') !== 0) return id;
          return 'Unidentified';
        }
      });
    } catch (e) { /* segue sem key */ }
  }
  if (w.KeyboardEvent && !('code' in w.KeyboardEvent.prototype)) {
    try {
      Object.defineProperty(w.KeyboardEvent.prototype, 'code', {
        configurable: true,
        get: function () {
          var c = this.keyCode || 0;
          if (c >= 65 && c <= 90) return 'Key' + String.fromCharCode(c);
          if (c >= 48 && c <= 57) return 'Digit' + String.fromCharCode(c);
          return TECLAS[c] || '';
        }
      });
    } catch (e) { /* segue sem code */ }
  }

  // matches / closest (Chrome 41)
  if (EP) {
    definir(EP, 'matches', EP.webkitMatchesSelector || EP.msMatchesSelector);
    definir(EP, 'closest', function (sel) {
      var el = this;
      while (el && el.nodeType === 1) {
        if (el.matches(sel)) return el;
        el = el.parentElement || el.parentNode;
      }
      return null;
    });
    definir(EP, 'toggleAttribute', function (nome, forca) {
      var tem = this.hasAttribute(nome);
      var querer = forca === undefined ? !tem : !!forca;
      if (querer && !tem) this.setAttribute(nome, '');
      if (!querer && tem) this.removeAttribute(nome);
      return querer;
    });
    definir(EP, 'getAttributeNames', function () {
      var nomes = [];
      for (var i = 0; i < this.attributes.length; i++) nomes.push(this.attributes[i].name);
      return nomes;
    });
  }

  // ChildNode / ParentNode (Chrome 54): remove, append, prepend, before, after, replaceWith
  function paraNo(args) {
    var frag = d.createDocumentFragment();
    for (var i = 0; i < args.length; i++) {
      var a = args[i];
      frag.appendChild(a instanceof w.Node ? a : d.createTextNode(String(a)));
    }
    return frag;
  }
  var alvos = [w.Element, w.CharacterData, w.DocumentType];
  for (var i = 0; i < alvos.length; i++) {
    var P = alvos[i] && alvos[i].prototype;
    if (!P) continue;
    definir(P, 'remove', function () { if (this.parentNode) this.parentNode.removeChild(this); });
    definir(P, 'before', function () { if (this.parentNode) this.parentNode.insertBefore(paraNo(arguments), this); });
    definir(P, 'after', function () { if (this.parentNode) this.parentNode.insertBefore(paraNo(arguments), this.nextSibling); });
    definir(P, 'replaceWith', function () { if (this.parentNode) this.parentNode.replaceChild(paraNo(arguments), this); });
  }
  var pais = [w.Element, w.Document, w.DocumentFragment];
  for (var j = 0; j < pais.length; j++) {
    var Q = pais[j] && pais[j].prototype;
    if (!Q) continue;
    definir(Q, 'append', function () { this.appendChild(paraNo(arguments)); });
    definir(Q, 'prepend', function () { this.insertBefore(paraNo(arguments), this.firstChild); });
    definir(Q, 'replaceChildren', function () {
      while (this.firstChild) this.removeChild(this.firstChild);
      this.appendChild(paraNo(arguments));
    });
  }

  // NodeList.forEach (Chrome 51) e iteração de HTMLCollection fica com o core-js.
  if (w.NodeList) definir(w.NodeList.prototype, 'forEach', Array.prototype.forEach);

  // requestIdleCallback (Chrome 47)
  if (!w.requestIdleCallback) {
    w.requestIdleCallback = function (fn) {
      var inicio = Date.now();
      return setTimeout(function () {
        fn({ didTimeout: false, timeRemaining: function () { return Math.max(0, 50 - (Date.now() - inicio)); } });
      }, 1);
    };
    w.cancelIdleCallback = function (id) { clearTimeout(id); };
  }

  // crypto.randomUUID (Chrome 92)
  var cr = w.crypto || w.msCrypto;
  if (cr && cr.getRandomValues && !cr.randomUUID) {
    try {
      cr.randomUUID = function () {
        var b = new Uint8Array(16);
        cr.getRandomValues(b);
        b[6] = (b[6] & 0x0f) | 0x40;
        b[8] = (b[8] & 0x3f) | 0x80;
        var h = [];
        for (var k = 0; k < 16; k++) h.push((b[k] + 0x100).toString(16).slice(1));
        return h.slice(0, 4).join('') + '-' + h.slice(4, 6).join('') + '-' + h.slice(6, 8).join('') + '-' +
          h.slice(8, 10).join('') + '-' + h.slice(10, 16).join('');
      };
    } catch (e) { /* segue sem randomUUID */ }
  }

  // URLSearchParams (Chrome 49) e url.searchParams (Chrome 51), sobre o URL da própria TV. O
  // core-js, para dar isso, troca o URL inteiro por um leitor de endereços escrito em JavaScript
  // (uns 20 ms por endereço numa LG de 2016): abrir um filme, que confere milhares de fontes,
  // travava a tela por minutos.
  if (!w.URLSearchParams) {
    var ler = function (t) {
      t = t.replace(/\+/g, ' ');
      try { return decodeURIComponent(t); } catch (e) { return t; }
    };
    var escrever = function (t) {
      return encodeURIComponent(t).replace(/[!'()~]/g, function (c) {
        return '%' + c.charCodeAt(0).toString(16).toUpperCase();
      }).replace(/%20/g, '+');
    };
    var Params = function (inicio) {
      var p = [];
      this._p = p;
      this._url = null;
      if (inicio === undefined || inicio === null) return;
      if (inicio instanceof Params) {
        inicio._p.forEach(function (x) { p.push([x[0], x[1]]); });
      } else if (typeof inicio === 'object' && typeof inicio.forEach === 'function') {
        inicio.forEach(function (x) { p.push([String(x[0]), String(x[1])]); });
      } else if (typeof inicio === 'object') {
        Object.keys(inicio).forEach(function (k) { p.push([k, String(inicio[k])]); });
      } else {
        String(inicio).replace(/^\?/, '').split('&').forEach(function (x) {
          if (!x) return;
          var i = x.indexOf('=');
          p.push(i < 0 ? [ler(x), ''] : [ler(x.slice(0, i)), ler(x.slice(i + 1))]);
        });
      }
    };
    Params.prototype = {
      constructor: Params,
      _mudou: function () { if (this._url) this._url.search = this.toString(); },
      append: function (k, v) { this._p.push([String(k), String(v)]); this._mudou(); },
      'delete': function (k) { k = String(k); this._p = this._p.filter(function (x) { return x[0] !== k; }); this._mudou(); },
      get: function (k) {
        k = String(k);
        for (var i = 0; i < this._p.length; i++) if (this._p[i][0] === k) return this._p[i][1];
        return null;
      },
      getAll: function (k) {
        k = String(k);
        return this._p.filter(function (x) { return x[0] === k; }).map(function (x) { return x[1]; });
      },
      has: function (k) { return this.get(k) !== null; },
      set: function (k, v) {
        k = String(k);
        var posto = false;
        this._p = this._p.filter(function (x) {
          if (x[0] !== k) return true;
          if (posto) return false;
          posto = true;
          x[1] = String(v);
          return true;
        });
        if (!posto) this._p.push([k, String(v)]);
        this._mudou();
      },
      sort: function () { this._p.sort(function (a, b) { return a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0; }); this._mudou(); },
      forEach: function (f, t) { var eu = this; this._p.slice().forEach(function (x) { f.call(t, x[1], x[0], eu); }); },
      toString: function () { return this._p.map(function (x) { return escrever(x[0]) + '=' + escrever(x[1]); }).join('&'); }
    };
    // Os iteradores são os das listas (o Chromium 38 tem Symbol.iterator nelas).
    var iterador = function (pares) { return pares[w.Symbol && w.Symbol.iterator ? w.Symbol.iterator : 'entries'](); };
    Params.prototype.entries = function () { return iterador(this._p.map(function (x) { return [x[0], x[1]]; })); };
    Params.prototype.keys = function () { return iterador(this._p.map(function (x) { return x[0]; })); };
    Params.prototype.values = function () { return iterador(this._p.map(function (x) { return x[1]; })); };
    if (w.Symbol && w.Symbol.iterator) Params.prototype[w.Symbol.iterator] = Params.prototype.entries;
    try { Object.defineProperty(Params.prototype, 'size', { configurable: true, get: function () { return this._p.length; } }); } catch (e) { /* sem size */ }
    w.URLSearchParams = Params;
    if (w.URL && w.URL.prototype && !('searchParams' in w.URL.prototype)) {
      try {
        Object.defineProperty(w.URL.prototype, 'searchParams', {
          configurable: true,
          get: function () {
            // O mesmo objeto enquanto o endereço for o mesmo (append, set e delete voltam para ele).
            if (!this._params || this._params.toString() !== new Params(this.search).toString()) {
              var p = new Params(this.search);
              p._url = this;
              Object.defineProperty(this, '_params', { configurable: true, writable: true, value: p });
            }
            return this._params;
          }
        });
      } catch (e) { /* segue sem searchParams */ }
    }
  }
  if (w.URL && !w.URL.canParse) {
    w.URL.canParse = function (u, b) { try { return !!(b === undefined ? new w.URL(u) : new w.URL(u, b)); } catch (e) { return false; } };
  }

  // matchMedia(...).addEventListener (Chrome 45 trouxe o EventTarget no MediaQueryList)
  try {
    var mql = w.matchMedia && w.matchMedia('all');
    var MP = mql && Object.getPrototypeOf(mql);
    if (MP && !MP.addEventListener && MP.addListener) {
      MP.addEventListener = function (tipo, fn) { if (tipo === 'change') this.addListener(fn); };
      MP.removeEventListener = function (tipo, fn) { if (tipo === 'change') this.removeListener(fn); };
    }
  } catch (e) { /* segue */ }

  // document.scrollingElement (Chrome 44)
  if (!('scrollingElement' in d)) {
    try {
      Object.defineProperty(d, 'scrollingElement', { get: function () { return d.body || d.documentElement; } });
    } catch (e) { /* segue */ }
  }

  // scrollTo / scrollBy com objeto (Chrome 61) e scrollIntoView({ block }) (Chrome 61).
  // Sem animação: na TV antiga, rolar direto é mais leve. O teste é o scrollBehavior, que
  // chegou junto (Chrome 61): sem ele, nenhum desses aceita objeto.
  if (!('scrollBehavior' in d.documentElement.style)) {
    var rolarJanela = w.scrollTo;
    var posicao = function (el) {
      return el === w ? { x: w.pageXOffset, y: w.pageYOffset } : { x: el.scrollLeft, y: el.scrollTop };
    };
    var destino = function (el, a, b, relativo) {
      var atual = posicao(el);
      var x;
      var y;
      if (a !== null && typeof a === 'object') {
        x = a.left !== undefined ? +a.left : (relativo ? 0 : atual.x);
        y = a.top !== undefined ? +a.top : (relativo ? 0 : atual.y);
      } else {
        x = +a || 0;
        y = +b || 0;
      }
      return relativo ? { x: x + atual.x, y: y + atual.y } : { x: x, y: y };
    };
    var rolar = function (el, p) {
      if (el === w) rolarJanela.call(w, p.x, p.y);
      else { el.scrollLeft = p.x; el.scrollTop = p.y; }
    };
    w.scrollTo = function (a, b) { rolar(w, destino(w, a, b, false)); };
    w.scroll = w.scrollTo;
    w.scrollBy = function (a, b) { rolar(w, destino(w, a, b, true)); };
    if (EP) {
      EP.scrollTo = function (a, b) { rolar(this, destino(this, a, b, false)); };
      EP.scroll = EP.scrollTo;
      EP.scrollBy = function (a, b) { rolar(this, destino(this, a, b, true)); };
      var intoView = EP.scrollIntoView;
      EP.scrollIntoView = function (op) {
        if (op === undefined || typeof op === 'boolean') return intoView.call(this, op === undefined ? true : op);
        var bloco = (op && op.block) || 'start';
        if ((bloco === 'center' || bloco === 'nearest') && this.scrollIntoViewIfNeeded) {
          return this.scrollIntoViewIfNeeded(bloco === 'center');
        }
        return intoView.call(this, bloco !== 'end');
      };
    }
  }

  // video.play() devolve Promise só a partir do Chrome 50; antes, undefined. O app faz
  // `v.play().catch(...)` em vários lugares: sem isto, cada um quebrava com TypeError.
  // Na falha (formato não suportado etc.), a Promise rejeita no evento de erro do elemento.
  if (w.HTMLMediaElement) {
    var tocar = w.HTMLMediaElement.prototype.play;
    w.HTMLMediaElement.prototype.play = function () {
      var el = this;
      var r = tocar.apply(el, arguments);
      if (r && typeof r.then === 'function') return r;
      return new w.Promise(function (ok, falha) {
        if (!el.paused || el.readyState >= 3) { ok(); return; }
        function limpar() {
          el.removeEventListener('playing', foi);
          el.removeEventListener('error', erro);
        }
        function foi() { limpar(); ok(); }
        function erro() { limpar(); falha(el.error || new Error('play falhou')); }
        el.addEventListener('playing', foi);
        el.addEventListener('error', erro);
      });
    };
  }

  // focus({ preventScroll: true }) só existe a partir do Chrome 64. Antes, a opção era ignorada e
  // o foco rolava sozinho cada caixa em volta do elemento, até as de overflow: hidden. No Início
  // da LG isso empurrava a vitrine para fora da tela e deixava a fileira do foco lá embaixo,
  // cortada. Aqui o foco guarda onde cada caixa estava e põe de volta: a rolagem fica com o app.
  var HP = w.HTMLElement && w.HTMLElement.prototype;
  if (HP && HP.focus) {
    var temOpcao = false;
    try {
      d.createElement('div').focus({ get preventScroll() { temOpcao = true; return true; } });
    } catch (e) { /* sem a opção */ }
    if (!temOpcao) {
      var focar = HP.focus;
      HP.focus = function (op) {
        if (!op || !op.preventScroll) return focar.call(this);
        var caixas = [];
        for (var p = this.parentNode; p && p.nodeType === 1; p = p.parentNode) {
          caixas.push(p, p.scrollTop, p.scrollLeft);
        }
        var x = w.pageXOffset, y = w.pageYOffset;
        focar.call(this);
        for (var i = 0; i < caixas.length; i += 3) {
          if (caixas[i].scrollTop !== caixas[i + 1]) caixas[i].scrollTop = caixas[i + 1];
          if (caixas[i].scrollLeft !== caixas[i + 2]) caixas[i].scrollLeft = caixas[i + 2];
        }
        if (w.pageXOffset !== x || w.pageYOffset !== y) w.scrollTo(x, y);
      };
    }
  }

  // matchMedia(...).addEventListener('change') só existe a partir do Chrome 45; antes, só
  // addListener. Sem isto, abrir a engrenagem do player na LG (AjustesDoPlayer) dava erro e
  // a tela de ajustes nem aparecia.
  if (w.matchMedia) {
    var mql = null;
    try { mql = Object.getPrototypeOf(w.matchMedia('all')); } catch (e) { /* sem matchMedia */ }
    if (mql && !mql.addEventListener && mql.addListener) {
      mql.addEventListener = function (tipo, f) { if (tipo === 'change') this.addListener(f); };
      mql.removeEventListener = function (tipo, f) { if (tipo === 'change') this.removeListener(f); };
    }
  }

  // Listas do DOM com o Symbol.iterator do próprio navegador (NodeList só no Chrome 51). O core-js
  // até dá iteração a elas, mas no Chromium 38 ele não confia no Symbol nativo e grava a chave num
  // nome dele: o for...of e o [...lista] do app (Babel) procuram Symbol.iterator e quebravam.
  if (w.Symbol && w.Symbol.iterator && Array.prototype[w.Symbol.iterator]) {
    var listas = ['NodeList', 'HTMLCollection', 'DOMTokenList', 'TextTrackList', 'AudioTrackList',
      'VideoTrackList', 'TextTrackCueList', 'FileList', 'HTMLOptionsCollection', 'HTMLFormControlsCollection'];
    for (var li = 0; li < listas.length; li++) {
      var C = w[listas[li]];
      if (C && C.prototype && !C.prototype[w.Symbol.iterator]) {
        try {
          Object.defineProperty(C.prototype, w.Symbol.iterator, { configurable: true, writable: true, value: Array.prototype[w.Symbol.iterator] });
        } catch (e) { /* lista fechada */ }
      }
    }
  }

  // HTMLElement.inert, dialog etc. ficam sem polyfill: o app só usa onde já testa se existe.
})();
