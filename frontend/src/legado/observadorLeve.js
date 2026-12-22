/*
 * IntersectionObserver para as TVs antigas (o Chromium 38 não tem; ele chegou no 51).
 * Só entra no pacote "legacy" (vite.config.ts). ES5, porque vai para a TV sem passar pelo Babel.
 *
 * Por que não o pacote 'intersection-observer': nele cada observador liga o seu próprio
 * MutationObserver do documento inteiro, seus ouvintes de scroll e seu timer. O Início da TV
 * tem centenas de capas (duas por capa, em ImagemLazy.tsx), então cada clique do controle,
 * que só troca uma classe, acordava centenas de observadores, cada um relendo o estilo de
 * todos os pais da sua capa: a TV gastava mais tempo nisso do que desenhando a tela.
 *
 * Aqui há um conjunto só de ouvintes e uma conferência só para todos os observadores, e a
 * caixa e o estilo de cada pai são lidos uma vez por conferência. As contas são as mesmas do
 * pacote: a caixa do alvo, cortada pelos pais que não deixam o conteúdo vazar (overflow), e
 * pela raiz (a janela, ou o elemento `root`) aumentada pelo rootMargin.
 */
(function () {
  'use strict';
  var w = window;
  var d = document;
  if (w.IntersectionObserver) return;

  var ESPERA = 100;
  var ativos = [];
  var agendado = 0;
  var passo = 0;
  var vigia = null;
  var ouvindo = false;

  function agora() {
    return w.performance && w.performance.now ? w.performance.now() : +new Date();
  }

  function agendar() {
    if (!agendado) agendado = setTimeout(conferirTodos, ESPERA);
  }

  function ligar() {
    if (ouvindo) return;
    ouvindo = true;
    w.addEventListener('resize', agendar, true);
    d.addEventListener('scroll', agendar, true);
    if (w.MutationObserver) {
      vigia = new w.MutationObserver(agendar);
      vigia.observe(d, { attributes: true, childList: true, characterData: true, subtree: true });
    }
  }

  function desligar() {
    if (!ouvindo) return;
    ouvindo = false;
    w.removeEventListener('resize', agendar, true);
    d.removeEventListener('scroll', agendar, true);
    if (vigia) vigia.disconnect();
    vigia = null;
    if (agendado) clearTimeout(agendado);
    agendado = 0;
  }

  function caixa(el) {
    var r = el.getBoundingClientRect();
    return { top: r.top, right: r.right, bottom: r.bottom, left: r.left, width: r.width, height: r.height };
  }

  function vazia() {
    return { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0 };
  }

  function cruzar(a, b) {
    var top = Math.max(a.top, b.top);
    var bottom = Math.min(a.bottom, b.bottom);
    var left = Math.max(a.left, b.left);
    var right = Math.min(a.right, b.right);
    var largura = right - left;
    var altura = bottom - top;
    if (largura < 0 || altura < 0) return null;
    return { top: top, bottom: bottom, left: left, right: right, width: largura, height: altura };
  }

  /** A caixa que corta o conteúdo deste pai, ou null se ele deixa vazar. Lida uma vez por conferência. */
  function corteDo(pai) {
    if (pai._ovPasso !== passo) {
      pai._ovPasso = passo;
      var e = w.getComputedStyle(pai);
      pai._ovCorte = e && (e.overflowX !== 'visible' || e.overflowY !== 'visible') ? caixa(pai) : null;
    }
    return pai._ovCorte;
  }

  function lerMargem(texto) {
    var partes = String(texto || '0px').split(/\s+/).map(function (p) {
      var m = /^(-?\d*\.?\d+)(px|%)?$/.exec(p);
      if (!m) throw new Error('rootMargin deve ser em px ou %');
      return { valor: parseFloat(m[1]), unidade: m[2] || 'px' };
    });
    partes[1] = partes[1] || partes[0];
    partes[2] = partes[2] || partes[0];
    partes[3] = partes[3] || partes[1];
    return partes;
  }

  function Entrada(dados) {
    this.time = dados.time;
    this.target = dados.target;
    this.rootBounds = dados.rootBounds;
    this.boundingClientRect = dados.boundingClientRect;
    this.intersectionRect = dados.intersectionRect || vazia();
    this.isIntersecting = !!dados.intersectionRect;
    var alvo = dados.boundingClientRect;
    var area = alvo.width * alvo.height;
    var dentro = this.intersectionRect.width * this.intersectionRect.height;
    this.intersectionRatio = area ? Number((dentro / area).toFixed(4)) : (this.isIntersecting ? 1 : 0);
  }

  function IntersectionObserver(callback, opcoes) {
    if (typeof callback !== 'function') throw new TypeError('callback deve ser uma função');
    opcoes = opcoes || {};
    if (opcoes.root && opcoes.root.nodeType !== 1 && opcoes.root.nodeType !== 9) {
      throw new TypeError('root deve ser um elemento');
    }
    var limiares = opcoes.threshold == null ? [0] : [].concat(opcoes.threshold);
    this._callback = callback;
    this._margem = lerMargem(opcoes.rootMargin);
    this._alvos = [];
    this._fila = [];
    this._ativo = false;
    this.root = opcoes.root || null;
    this.rootMargin = this._margem.map(function (m) { return m.valor + m.unidade; }).join(' ');
    this.thresholds = limiares.sort(function (a, b) { return a - b; });
  }

  IntersectionObserver.prototype.observe = function (alvo) {
    if (!alvo || alvo.nodeType !== 1) throw new TypeError('o alvo deve ser um elemento');
    for (var i = 0; i < this._alvos.length; i++) if (this._alvos[i].el === alvo) return;
    this._alvos.push({ el: alvo, entrada: null });
    if (!this._ativo) {
      this._ativo = true;
      ativos.push(this);
    }
    ligar();
    agendar();
  };

  IntersectionObserver.prototype.unobserve = function (alvo) {
    this._alvos = this._alvos.filter(function (a) { return a.el !== alvo; });
    if (!this._alvos.length) this._sair();
  };

  IntersectionObserver.prototype.disconnect = function () {
    this._alvos = [];
    this._sair();
  };

  IntersectionObserver.prototype.takeRecords = function () {
    var fila = this._fila;
    this._fila = [];
    return fila;
  };

  IntersectionObserver.prototype._sair = function () {
    if (!this._ativo) return;
    this._ativo = false;
    ativos.splice(ativos.indexOf(this), 1);
    if (!ativos.length) desligar();
  };

  IntersectionObserver.prototype._raiz = function () {
    var r;
    if (this.root && this.root.nodeType === 1) {
      r = caixa(this.root);
    } else {
      // Como o pacote: <html>/<body> e não a janela, por causa das barras de rolagem.
      var html = d.documentElement;
      var body = d.body;
      var largura = html.clientWidth || (body && body.clientWidth) || 0;
      var altura = html.clientHeight || (body && body.clientHeight) || 0;
      r = { top: 0, left: 0, right: largura, bottom: altura, width: largura, height: altura };
    }
    var m = this._margem.map(function (x, i) {
      return x.unidade === 'px' ? x.valor : x.valor * (i % 2 ? r.width : r.height) / 100;
    });
    var nova = { top: r.top - m[0], right: r.right + m[1], bottom: r.bottom + m[2], left: r.left - m[3] };
    nova.width = nova.right - nova.left;
    nova.height = nova.bottom - nova.top;
    return nova;
  };

  IntersectionObserver.prototype._cruzouLimiar = function (antes, depois) {
    var a = antes && antes.isIntersecting ? antes.intersectionRatio || 0 : -1;
    var b = depois.isIntersecting ? depois.intersectionRatio || 0 : -1;
    if (a === b) return false;
    for (var i = 0; i < this.thresholds.length; i++) {
      var t = this.thresholds[i];
      if (t === a || t === b || (t < a) !== (t < b)) return true;
    }
    return false;
  };

  /** O pedaço do alvo que aparece na raiz (null: não aparece). */
  IntersectionObserver.prototype._cruzamento = function (alvo, caixaAlvo, raiz) {
    // Sem caixas: display none (nele ou num pai) ou fora da página.
    if (!alvo.getClientRects().length) return null;
    var dentro = caixaAlvo;
    var raizEl = this.root && this.root.nodeType === 1 ? this.root : null;
    if (raizEl && !raizEl.contains(alvo)) return null;
    var html = d.documentElement;
    for (var pai = alvo.parentNode; pai && pai !== raizEl && pai.nodeType === 1; pai = pai.parentNode) {
      if (pai === d.body || pai === html) continue;
      var corte = corteDo(pai);
      if (corte) {
        dentro = cruzar(corte, dentro);
        if (!dentro) return null;
      }
    }
    return cruzar(raiz, dentro);
  };

  IntersectionObserver.prototype._conferir = function () {
    var raiz = this._raiz();
    var tempo = agora();
    for (var i = 0; i < this._alvos.length; i++) {
      var item = this._alvos[i];
      var caixaAlvo = caixa(item.el);
      var nova = new Entrada({
        time: tempo,
        target: item.el,
        boundingClientRect: caixaAlvo,
        rootBounds: raiz,
        intersectionRect: d.documentElement.contains(item.el) ? this._cruzamento(item.el, caixaAlvo, raiz) : null,
      });
      var antiga = item.entrada;
      item.entrada = nova;
      if (!antiga || this._cruzouLimiar(antiga, nova)) this._fila.push(nova);
    }
    if (this._fila.length) {
      try {
        this._callback(this.takeRecords(), this);
      } catch (erro) {
        // Um observador com erro não impede os outros de receberem as suas entradas.
        setTimeout(function () { throw erro; }, 0);
      }
    }
  };

  function conferirTodos() {
    agendado = 0;
    passo++;
    // Cópia: um callback pode desligar o seu observador (ou outros) no meio.
    var lista = ativos.slice();
    for (var i = 0; i < lista.length; i++) {
      if (lista[i]._ativo) lista[i]._conferir();
    }
  }

  w.IntersectionObserver = IntersectionObserver;
  w.IntersectionObserverEntry = Entrada;
})();
