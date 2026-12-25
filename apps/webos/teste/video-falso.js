/*
 * Um <video> de mentira, para o motor das LG de 2014 e 2015 nos testes: o PhantomJS não toca vídeo,
 * e sem isso o player nem abre. Este "toca" pelo relógio, e dá para conferir os controles e os
 * painéis. Como nas TVs dessa época, play() não devolve uma promessa, e quem dá uma ao app é o
 * site (legado/polyfills.js): por isso ele passa pelo protótipo, como num navegador de verdade.
 */
(function () {
  'use strict';
  var criar = document.createElement, TOTAL = 150;
  if (!window.HTMLMediaElement) window.HTMLMediaElement = function () {};
  window.HTMLMediaElement.prototype.play = function () { this.tocarDeMentira(); };
  document.createElement = function (nome) {
    var e = criar.apply(document, arguments);
    if (String(nome).toLowerCase() === 'video') equipar(e);
    return e;
  };
  function equipar(v) {
    var fonte = '', base = 0, desde = 0, parado = true, pronto = false, vez = 0;
    function avisar(nome) { var e = document.createEvent('Event'); e.initEvent(nome, false, false); v.dispatchEvent(e); }
    function agora() { return parado || !pronto ? base : Math.min(TOTAL, base + (new Date().getTime() - desde) / 1000); }
    function ler(nome, f, escrever) { Object.defineProperty(v, nome, { configurable: true, get: f, set: escrever || function () {} }); }
    function trecho(ate) { return { length: pronto ? 1 : 0, start: function () { return 0; }, end: ate }; }
    function abrir(url) {
      var minha = ++vez, a = document.createElement('a');
      a.href = url;
      fonte = url ? a.href : '';
      base = 0;
      pronto = false;
      if (!url) return;
      setTimeout(function () {
        if (minha !== vez) return;
        avisar('loadstart');
        pronto = true;
        desde = new Date().getTime();
        ['durationchange', 'loadedmetadata', 'loadeddata', 'canplay', 'canplaythrough'].forEach(avisar);
        if (!parado) avisar('playing');
      }, 250);
    }
    ler('src', function () { return fonte; }, function (x) { abrir(x); });
    ler('currentSrc', function () { return fonte; });
    ler('currentTime', agora, function (x) {
      base = Math.max(0, Math.min(TOTAL, Number(x) || 0));
      desde = new Date().getTime();
      setTimeout(function () { ['seeking', 'timeupdate', 'seeked'].forEach(avisar); }, 40);
    });
    ler('duration', function () { return pronto ? TOTAL : NaN; });
    ler('paused', function () { return parado; });
    ler('ended', function () { return agora() >= TOTAL; });
    ler('readyState', function () { return pronto ? 4 : 0; });
    ler('networkState', function () { return fonte ? (pronto ? 1 : 2) : 0; });
    ler('error', function () { return null; });
    ler('videoWidth', function () { return pronto ? 1280 : 0; });
    ler('videoHeight', function () { return pronto ? 720 : 0; });
    ler('buffered', function () { return trecho(function () { return Math.min(TOTAL, agora() + 30); }); });
    ler('seekable', function () { return trecho(function () { return TOTAL; }); });
    ler('played', function () { return trecho(agora); });
    ler('textTracks', function () { return []; });
    v.volume = v.playbackRate = v.defaultPlaybackRate = 1;
    v.muted = false;
    v.canPlayType = function (t) { return /mp4|webm/.test(t) ? 'maybe' : ''; };
    v.load = function () { if (fonte) abrir(fonte); };
    v.play = function () { return window.HTMLMediaElement.prototype.play.apply(v, arguments); };
    v.tocarDeMentira = function () {
      if (!parado) return;
      parado = false;
      desde = new Date().getTime();
      avisar('play');
      if (pronto) avisar('playing');
    };
    v.pause = function () {
      if (parado) return;
      base = agora();
      parado = true;
      avisar('pause');
    };
    var por = v.setAttribute, tirar = v.removeAttribute;
    v.setAttribute = function (nome, valor) { por.call(v, nome, valor); if (nome === 'src') abrir(valor); };
    v.removeAttribute = function (nome) { tirar.call(v, nome); if (nome === 'src') abrir(''); };
    setInterval(function () { if (!parado && pronto) { avisar('timeupdate'); avisar('progress'); } }, 250);
  }
})();
