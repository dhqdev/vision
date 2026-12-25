/*
 * Datas e números em português na LG de 2014 e 2015, que não tem o Intl: ela escreveria
 * "December 24, 2026". Só as formas que o app usa. ES5, porque vai para a TV sem passar pelo Babel.
 */
(function () {
  'use strict';
  if (window.Intl) return;
  var MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var DIAS = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
  function dois(n) { return (n < 10 ? '0' : '') + n; }

  function dia(d, o) {
    var partes = [], m = o.month, com = m === 'long' || m === 'short', data = '';
    if (o.weekday) partes.push(o.weekday === 'long' ? DIAS[d.getDay()] : DIAS[d.getDay()].slice(0, 3) + '.');
    if (o.day) data = o.day === '2-digit' ? dois(d.getDate()) : String(d.getDate());
    if (m) data += (data ? (com ? ' de ' : '/') : '') + (m === 'long' ? MESES[d.getMonth()] : m === 'short' ? MESES[d.getMonth()].slice(0, 3) + '.' : dois(d.getMonth() + 1));
    if (o.year) data += (data ? (com ? ' de ' : '/') : '') + d.getFullYear();
    if (data) partes.push(data);
    return partes.join(', ');
  }
  function hora(d, o) {
    return [o.hour && dois(d.getHours()), o.minute && dois(d.getMinutes()), o.second && dois(d.getSeconds())].filter(Boolean).join(':');
  }
  var DATA = { day: '2-digit', month: '2-digit', year: 'numeric' }, HORA = { hour: '2-digit', minute: '2-digit', second: '2-digit' };
  function tem(o, campos) { return campos.some(function (c) { return o && o[c]; }); }
  function quando(d, o, data, hora_) {
    if (isNaN(d)) return 'Invalid Date';
    var comData = tem(o, ['weekday', 'day', 'month', 'year']), comHora = tem(o, ['hour', 'minute', 'second']);
    if (!comData && !comHora) { comData = data; comHora = hora_; o = { day: data && DATA.day, month: data && DATA.month, year: data && DATA.year, hour: hora_ && HORA.hour, minute: hora_ && HORA.minute, second: hora_ && HORA.second }; }
    return [comData && dia(d, o), comHora && hora(d, o)].filter(Boolean).join(', ');
  }
  Date.prototype.toLocaleDateString = function (l, o) { return quando(this, o, true, false); };
  Date.prototype.toLocaleTimeString = function (l, o) { return quando(this, o, false, true); };
  Date.prototype.toLocaleString = function (l, o) { return quando(this, o, true, true); };

  var MOEDAS = { BRL: 'R$', USD: 'US$', EUR: '€' };
  function numero(n, o) {
    o = o || {};
    if (!isFinite(n)) return String(n);
    var escala = '', v = Math.abs(n), dinheiro = o.style === 'currency', max = o.maximumFractionDigits, min = o.minimumFractionDigits || 0;
    if (o.notation === 'compact') {
      [[1e12, ' tri'], [1e9, ' bi'], [1e6, ' mi'], [1e3, ' mil']].some(function (e) { if (v < e[0]) return false; v /= e[0]; escala = e[1]; return true; });
      if (max === undefined) max = v < 10 ? 1 : 0;
    } else if (dinheiro && max === undefined) max = min = 2;
    if (max === undefined) max = 3;
    var p = v.toFixed(max).split('.'), casas = p[1] || '';
    while (casas.length > min && casas.charAt(casas.length - 1) === '0') casas = casas.slice(0, -1);
    return (n < 0 ? '-' : '') + (dinheiro ? (MOEDAS[o.currency] || o.currency) + '\u00a0' : '') + p[0].replace(/\B(?=(\d{3})+$)/g, '.') + (casas ? ',' + casas : '') + escala;
  }
  Number.prototype.toLocaleString = function (l, o) { return numero(+this, o); };
  function Numeros(l, o) { this.o = o; }
  Numeros.prototype.format = function (n) { return numero(+n, this.o); };
  function Datas(l, o) { this.o = o; }
  Datas.prototype.format = function (d) { return quando(d === undefined ? new Date() : new Date(+d), this.o, true, false); };
  Datas.prototype.resolvedOptions = function () { return { locale: 'pt-BR', timeZone: 'America/Sao_Paulo' }; };
  window.Intl = { NumberFormat: Numeros, DateTimeFormat: Datas };
})();

/* "coração".normalize("NFD"): a letra e o acento separados, como a busca usa para ignorar o acento. */
if (!String.prototype.normalize) {
  (function () {
    'use strict';
    var LETRAS = { '\u0300': 'aàeèiìoòuùAÀEÈIÌOÒUÙ', '\u0301': 'aáeéiíoóuúyýAÁEÉIÍOÓUÚYÝ', '\u0302': 'aâeêiîoôuûAÂEÊIÎOÔUÛ', '\u0303': 'aãoõnñAÃOÕNÑ', '\u0308': 'aäeëiïoöuüyÿAÄEËIÏOÖUÜ', '\u030a': 'aåAÅ', '\u0327': 'cçCÇ', '\u030c': 'sšzžcčrřeěSŠZŽCČRŘEĚ' };
    var separa = {}, junta = {};
    Object.keys(LETRAS).forEach(function (acento) {
      for (var i = 0; i < LETRAS[acento].length; i += 2) {
        separa[LETRAS[acento].charAt(i + 1)] = LETRAS[acento].charAt(i) + acento;
        junta[LETRAS[acento].charAt(i) + acento] = LETRAS[acento].charAt(i + 1);
      }
    });
    String.prototype.normalize = function (forma) {
      var texto = String(this);
      if (forma === 'NFD' || forma === 'NFKD') return texto.replace(/[\u00c0-\u017f]/g, function (l) { return separa[l] || l; });
      return texto.replace(/[A-Za-z][\u0300-\u036f]/g, function (l) { return junta[l] || l; });
    };
  })();
}
