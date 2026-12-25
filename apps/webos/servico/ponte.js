/*
 * A ponte do Vision nas TVs LG antigas.
 *
 * Até o webOS 4 (TVs de 2014 a 2019) a LG não conhece as autoridades de certificado de hoje:
 * o app da TV recusa o site do Vision e as capas dos filmes, e a LG já disse que não vai
 * atualizar. O Node que vem na TV aceita a lista que a gente der. Então este servidor atende
 * em http://127.0.0.1, só para a própria TV, e busca tudo na internet pelo HTTPS, conferindo
 * cada certificado contra a lista atual (raizes.pem). Nada passa sem essa conferência.
 *
 * JavaScript de 2014 de propósito: a TV roda o Node 0.10 (webOS 1 e 2) ou 0.12 (webOS 3 e 4).
 */
'use strict';
var http = require('http'), https = require('https'), url = require('url'), net = require('net'), zlib = require('zlib');

/** Só valem entre dois computadores vizinhos: não atravessam a ponte. */
var DO_TRECHO = ['connection', 'keep-alive', 'proxy-connection', 'proxy-authenticate', 'proxy-authorization', 'te', 'trailer', 'transfer-encoding', 'upgrade'];
/** Fixa, para a TV guardar o login: ele fica preso ao endereço com a porta. As outras são reserva. */
var PORTAS = [17917, 27917, 37917];
var ESPERA_LIGAR = 20000;

/** As autoridades, uma por uma (o Node antigo não lê várias no mesmo texto). */
function separar(pem) {
  return String(pem).match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) || [];
}

/** O que houve, em uma palavra que a tela sabe explicar. */
function causaDe(erro) {
  var c = String((erro && (erro.code || erro.message)) || erro);
  // O certificado do site está sempre em dia: se ainda "não vale", é o relógio da TV que ficou para trás.
  if (/NOT_YET_VALID|not yet valid/i.test(c)) return 'data';
  if (/CERT|SELF_SIGNED|ISSUER|SSL|TLS|altnames|EPROTO|unable to/i.test(c)) return 'certificado';
  if (/ENOTFOUND|EAI_|ENETUNREACH|ENETDOWN|EADDRNOTAVAIL|ENODATA/i.test(c)) return 'internet';
  return 'fora';
}

function Ponte(op) {
  this.site = url.parse(String(op.site).replace(/\/+$/, ''));
  this.origem = this.site.protocol + '//' + this.site.host;
  this.versao = op.versao || '';
  this.portas = op.portas || PORTAS;
  this.raizes = separar(op.raizes || '');
  this.contar = op.contar || function () {};
  this.porta = 0;
  this.ultimo = 0; // o último pedido da TV
  this.abertos = 0;
  var comum = { keepAlive: true, maxSockets: 12, maxFreeSockets: 6, ca: this.raizes, rejectUnauthorized: true };
  this.agentes = { 'https:': new https.Agent(comum), 'http:': new http.Agent({ keepAlive: true, maxSockets: 12, maxFreeSockets: 6 }) };
}

/** Atende na primeira porta livre. Chamar de novo devolve a mesma. */
Ponte.prototype.ligar = function (pronto) {
  var eu = this;
  if (eu.porta) { pronto(null, eu.porta); return; }
  if (eu.ligando) { eu.ligando.push(pronto); return; }
  eu.ligando = [pronto];
  var fim = function (erro) {
    var l = eu.ligando;
    eu.ligando = null;
    l.forEach(function (f) { f(erro, eu.porta); });
  };
  var tentar = function (i) {
    var s = http.createServer(function (req, res) { eu.atender(req, res); });
    var falhou = function (e) { if (i + 1 < eu.portas.length) tentar(i + 1); else fim(e); };
    s.once('error', falhou);
    s.listen(eu.portas[i], '127.0.0.1', function () {
      s.removeListener('error', falhou);
      s.on('error', function (e) { eu.contar('servidor: ' + e.message); });
      s.on('clientError', function (e, c) { if (c && c.destroy) c.destroy(); });
      // Um filme fica horas na mesma conexão.
      s.timeout = 0;
      s.keepAliveTimeout = 65000;
      s.requestTimeout = 0;
      eu.servidor = s;
      eu.porta = s.address().port;
      fim(null);
    });
  };
  tentar(0);
};

Ponte.prototype.desligar = function () {
  if (this.servidor) try { this.servidor.close(); } catch (e) { /* já fechado */ }
  this.servidor = null;
  this.porta = 0;
};

/** Texto em bytes, no Node de 2013 e no de hoje. */
function bytes(texto, jeito) {
  return Buffer.from && (typeof Uint8Array === 'undefined' || Buffer.from !== Uint8Array.from) ? Buffer.from(texto, jeito || 'utf8') : new Buffer(texto, jeito || 'utf8');
}
function responder(res, codigo, corpo, tipo) {
  var b = bytes(corpo);
  res.writeHead(codigo, { 'Content-Type': tipo || 'application/json; charset=utf-8', 'Content-Length': b.length, 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' });
  res.end(b);
}
/** O mesmo formato de erro da API do Vision, para as telas saberem mostrar. */
function erroDe(res, codigo, causa) {
  responder(res, codigo, JSON.stringify({ error: { code: 'ponte_' + causa, message: MENSAGENS[causa] || MENSAGENS.fora } }));
}
var MENSAGENS = {
  internet: 'A TV está sem internet. Confira o Wi-Fi dela.',
  data: 'A data da TV está errada. Acerte o dia e a hora nas configurações dela.',
  certificado: 'A TV não conseguiu confirmar a segurança do site.',
  fora: 'O Vision não respondeu. Tente de novo em instantes.'
};

Ponte.prototype.atender = function (req, res) {
  var eu = this, casa = String(req.headers.host || '');
  eu.ultimo = Date.now();
  // Só quem pediu 127.0.0.1: um site aberto na TV não chega aqui trocando o DNS dele.
  if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(casa)) { responder(res, 403, '{}'); return; }
  if (req.url.indexOf('/_ponte/') === 0) { eu.daPonte(req, res); return; }
  var h = eu.levar(req.headers);
  // A página ganha uma marca no caminho (ver marcar): precisa vir inteira, e não "não mudou".
  if (/text\/html/.test(String(req.headers.accept)) || req.url === '/' || req.url.indexOf('/index.html') === 0) {
    delete h['if-none-match'];
    delete h['if-modified-since'];
  }
  // É por esta marca que o Vision sabe que é o app da LG (Monitoramento: "Vision na TV LG").
  h['user-agent'] = (h['user-agent'] || 'Mozilla/5.0 (Web0S; Linux/SmartTV)') + ' VisionTV-LG/' + eu.versao;
  if (h.origin === 'http://' + casa) h.origin = eu.origem;
  if (h.referer) h.referer = h.referer.replace('http://' + casa, eu.origem);
  eu.buscar({ de: req, para: res, url: eu.origem + req.url, cabecalhos: h, daqui: 'http://' + casa, site: true });
};

/** Os cabeçalhos do pedido, sem os que só valem até aqui. */
Ponte.prototype.levar = function (h) {
  var novo = {};
  for (var k in h) if (DO_TRECHO.indexOf(k) < 0 && k !== 'host') novo[k] = h[k];
  if (novo['accept-encoding']) novo['accept-encoding'] = /gzip/.test(novo['accept-encoding']) ? 'gzip' : 'identity';
  return novo;
};

/** O que é da própria ponte: "estou aqui" e as imagens de fora (capas), que a TV também recusaria. */
Ponte.prototype.daPonte = function (req, res) {
  var p = url.parse(req.url, true);
  if (p.pathname === '/_ponte/estado') { responder(res, 200, JSON.stringify({ ponte: 1, versao: this.versao, site: this.origem })); return; }
  if (p.pathname === '/_ponte/ok.gif') { res.writeHead(200, { 'Content-Type': 'image/gif', 'Content-Length': PONTO.length, 'Cache-Control': 'no-store' }); res.end(PONTO); return; }
  var alvo = String(p.query.u || '');
  if (p.pathname !== '/_ponte/imagem' || (req.method !== 'GET' && req.method !== 'HEAD') || !/^https?:\/\/[^\/]/.test(alvo)) { responder(res, 404, '{}'); return; }
  var h = { accept: 'image/*', 'user-agent': req.headers['user-agent'] || 'Vision' };
  ['if-none-match', 'if-modified-since'].forEach(function (k) { if (req.headers[k]) h[k] = req.headers[k]; });
  this.buscar({ de: req, para: res, url: alvo, cabecalhos: h, soImagem: true, saltos: 3 });
};
var PONTO = bytes('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/** Busca na internet e vai passando para a TV, sem guardar nada: um filme inteiro cabe na memória dela. */
Ponte.prototype.buscar = function (t) {
  var eu = this, req = t.de, res = t.para, alvo = url.parse(t.url), seguro = alvo.protocol === 'https:';
  var op = {
    method: req.method, hostname: alvo.hostname, host: alvo.hostname, port: alvo.port || (seguro ? 443 : 80), path: alvo.path || '/',
    headers: t.cabecalhos, agent: t.nova ? false : eu.agentes[alvo.protocol]
  };
  op.headers.host = alvo.host;
  if (seguro) { op.ca = eu.raizes; op.rejectUnauthorized = true; op.servername = alvo.hostname; }
  var acabou = false, relogio = null, comCorpo = req.method !== 'GET' && req.method !== 'HEAD';
  var pedido = (seguro ? https : http).request(op);
  if (!t.contado) { t.contado = true; eu.abertos++; }
  function fechar() {
    if (acabou) return;
    acabou = true;
    clearTimeout(relogio);
    res.removeListener('close', sumiu);
    eu.abertos--;
    eu.ultimo = Date.now();
  }
  // A pessoa saiu do filme: para de baixar na hora.
  function sumiu() { fechar(); pedido.abort(); }
  function falhou(e) {
    if (acabou) return;
    // A conexão guardada tinha acabado de cair do outro lado: vale uma nova.
    if (!t.nova && !comCorpo && !res.headersSent && /ECONNRESET|EPIPE|hang up/.test(e.code + ' ' + e.message)) {
      clearTimeout(relogio);
      acabou = true;
      res.removeListener('close', sumiu);
      t.nova = true;
      eu.buscar(t);
      return;
    }
    fechar();
    eu.contar(req.method + ' ' + alvo.hostname + ': ' + (e.code || e.message));
    if (res.headersSent) { if (req.socket) req.socket.destroy(); } // pela metade: a TV percebe e pede de novo
    else erroDe(res, e.demorou ? 504 : 502, causaDe(e));
  }
  res.on('close', sumiu);
  pedido.on('error', falhou);
  relogio = setTimeout(function () {
    var e = new Error('ETIMEDOUT');
    e.demorou = true;
    falhou(e);
    pedido.abort();
  }, ESPERA_LIGAR);
  // Ligou: daqui em diante quem manda no tempo é o site (abrir um filme pode demorar).
  pedido.on('socket', function (s) {
    if (s.prontaDoVision) { clearTimeout(relogio); return; }
    s.once(seguro ? 'secureConnect' : 'connect', function () { s.prontaDoVision = true; clearTimeout(relogio); });
  });
  pedido.on('response', function (r) {
    clearTimeout(relogio);
    if (acabou) { r.resume(); return; }
    if (t.saltos && /^30[12378]$/.test(String(r.statusCode)) && r.headers.location) {
      r.resume();
      acabou = true;
      res.removeListener('close', sumiu);
      t.saltos--;
      t.url = url.resolve(t.url, r.headers.location);
      if (!/^https?:/.test(t.url)) { eu.abertos--; responder(res, 502, '{}'); return; }
      eu.buscar(t);
      return;
    }
    if (t.soImagem && r.statusCode === 200 && !/^(image\/|application\/octet-stream|binary\/)/.test(String(r.headers['content-type'] || 'image/'))) {
      r.resume();
      fechar();
      responder(res, 415, '{}');
      return;
    }
    r.on('error', falhou);
    r.on('aborted', function () { falhou(new Error('ECONNRESET')); });
    r.on('end', fechar);
    var h = eu.trazer(r.headers, t);
    if (t.site && req.method === 'GET' && r.statusCode === 200 && /^text\/html/.test(String(h['content-type']))) { eu.marcar(r, res, h, falhou); return; }
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  if (comCorpo) req.pipe(pedido); else pedido.end();
};

/** Os cabeçalhos da resposta, com os endereços do site trocados pelos da ponte. */
Ponte.prototype.trazer = function (h, t) {
  var novo = {};
  for (var k in h) if (DO_TRECHO.indexOf(k) < 0) novo[k] = h[k];
  delete novo['strict-transport-security'];
  delete novo['x-frame-options'];
  if (t.site) {
    if (novo.location) novo.location = novo.location.replace(this.origem, t.daqui);
    if (novo['set-cookie']) novo['set-cookie'] = [].concat(novo['set-cookie']).map(function (c) { return c.replace(/;\s*(secure|domain=[^;]*)/gi, ''); });
  }
  return novo;
};

/**
 * Escreve na página que ela veio pela ponte: o Vision usa isso para as capas e para o endereço do
 * QR code. E deixa nela uma resposta para a porta de entrada do app, que pergunta se a tela está viva.
 */
Ponte.prototype.marcar = function (r, res, h, falhou) {
  var pedacos = [], fonte = r, eu = this, e = String(h['content-encoding'] || '');
  if (e === 'gzip') { fonte = r.pipe(zlib.createGunzip()); fonte.on('error', falhou); }
  else if (e && e !== 'identity') { res.writeHead(200, h); r.pipe(res); return; }
  fonte.on('data', function (b) { pedacos.push(b); });
  fonte.on('end', function () {
    var marca = '<script>window.VISION_PONTE=' + JSON.stringify({ site: eu.origem, versao: eu.versao }).replace(/</g, '\\u003c') +
      ";addEventListener('message',function(e){if(e.data&&e.data.vision==='oi')e.source.postMessage({vision:'estou'},'*')})</script>";
    var b = bytes(Buffer.concat(pedacos).toString('utf8').replace(/<head[^>]*>/i, function (x) { return x + marca; }));
    ['content-encoding', 'etag', 'last-modified', 'accept-ranges'].forEach(function (k) { delete h[k]; });
    h['content-length'] = b.length;
    h['cache-control'] = 'no-cache';
    res.writeHead(200, h);
    res.end(b);
  });
};

/** A TV chega no Vision por aqui? Diz por que não, com o que dá para fazer. */
Ponte.prototype.conferir = function (pronto) {
  var eu = this, feito = false, comecou = Date.now(), seguro = eu.site.protocol === 'https:';
  function fim(r) {
    if (feito) return;
    feito = true;
    clearTimeout(relogio);
    r.ms = Date.now() - comecou;
    if (r.ok || r.causa !== 'fora') { pronto(r); return; }
    // O site não respondeu: é ele ou é a internet da TV?
    temInternet(function (sim) { if (!sim) r.causa = 'internet'; pronto(r); });
  }
  var op = { method: 'GET', hostname: eu.site.hostname, host: eu.site.hostname, port: eu.site.port || (seguro ? 443 : 80), path: '/healthz', headers: { host: eu.site.host }, agent: false };
  if (seguro) { op.ca = eu.raizes; op.rejectUnauthorized = true; op.servername = eu.site.hostname; }
  var p = (seguro ? https : http).request(op);
  var relogio = setTimeout(function () { fim({ ok: false, causa: 'fora', detalhe: 'ETIMEDOUT' }); p.abort(); }, 12000);
  p.on('response', function (r) {
    r.resume();
    if (r.statusCode < 500) fim({ ok: true, causa: '', detalhe: '' });
    else fim({ ok: false, causa: 'fora', detalhe: 'HTTP ' + r.statusCode });
  });
  p.on('error', function (e) { fim({ ok: false, causa: causaDe(e), detalhe: String(e.code || e.message) }); });
  p.end();
};

function temInternet(pronto) {
  var c = net.connect({ host: '1.1.1.1', port: 443 }), feito = false;
  function fim(sim) { if (feito) return; feito = true; clearTimeout(t); c.destroy(); pronto(sim); }
  var t = setTimeout(function () { fim(false); }, 5000);
  c.on('connect', function () { fim(true); });
  c.on('error', function () { fim(false); });
}

/** Renova o modo desenvolvedor da TV (o botão "Extend" da LG): sem isso ela apaga o app em alguns dias. */
Ponte.prototype.renovar = function (ficha, pronto) {
  if (!/^[A-Za-z0-9_.\-]{8,256}$/.test(String(ficha))) { pronto({ ok: false, detalhe: 'sem ficha' }); return; }
  var feito = false;
  function fim(r) { if (feito) return; feito = true; clearTimeout(t); pronto(r); }
  var p = https.request({ method: 'GET', hostname: 'developer.lge.com', host: 'developer.lge.com', port: 443, path: '/secure/ResetDevModeSession.dev?sessionToken=' + ficha, headers: { host: 'developer.lge.com' }, ca: this.raizes, rejectUnauthorized: true, servername: 'developer.lge.com', agent: false });
  var t = setTimeout(function () { fim({ ok: false, detalhe: 'ETIMEDOUT' }); p.abort(); }, 15000);
  p.on('response', function (r) {
    var s = '';
    r.setEncoding('utf8');
    r.on('data', function (d) { if (s.length < 4000) s += d; });
    r.on('end', function () { fim({ ok: r.statusCode === 200 && /success/i.test(s), detalhe: 'HTTP ' + r.statusCode }); });
  });
  p.on('error', function (e) { fim({ ok: false, detalhe: String(e.code || e.message) }); });
  p.end();
};

module.exports = { Ponte: Ponte, causaDe: causaDe, separar: separar };
