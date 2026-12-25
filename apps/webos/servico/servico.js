/*
 * O serviço do app do Vision na LG: liga a ponte (ponte.js) quando o app pede e desliga
 * depois que ele fecha. A TV põe este arquivo para rodar no primeiro pedido do app.
 * JavaScript de 2014 de propósito (ver ponte.js).
 */
'use strict';
var fs = require('fs'), path = require('path');
var Servico = require('webos-service');
var Ponte = require('./ponte').Ponte;

var conf = JSON.parse(fs.readFileSync(path.join(__dirname, 'config.json'), 'utf8'));
var registro = [], comecou = Date.now();
function contar(texto) {
  registro.push(new Date().toISOString().slice(11, 19) + ' ' + texto);
  if (registro.length > 60) registro.shift();
}
// Um erro solto não pode derrubar o filme que está passando.
process.on('uncaughtException', function (e) { contar('erro: ' + ((e && e.stack) || e)); });

var servico = new Servico('com.tekvosoft.vision.service');
var ponte = new Ponte({ site: conf.site, versao: conf.versao, portas: conf.portas, raizes: fs.readFileSync(path.join(__dirname, 'raizes.pem'), 'utf8'), contar: contar });

/* ───── Ficar de pé enquanto o app estiver aberto ───── */

// A TV encerra o serviço 5 segundos depois do último pedido, a não ser que haja uma "atividade".
var PARADO = conf.parado || 10 * 60 * 1000, OLHAR = conf.olhar || 30000;
var ouvintes = {}, atividade = null, criando = false, saindo = null;

function alguemUsa() {
  for (var k in ouvintes) if (ouvintes[k]) return true;
  return ponte.abertos > 0 || Date.now() - Math.max(ponte.ultimo, comecou) < PARADO;
}
function segurar() {
  if (saindo) { clearTimeout(saindo); saindo = null; }
  if (atividade || criando) return;
  criando = true;
  servico.activityManager.create('vision', function (a) { criando = false; atividade = a; });
}
function soltar() {
  ponte.desligar();
  if (atividade) { servico.activityManager.complete(atividade, function () {}); atividade = null; }
  if (!saindo) saindo = setTimeout(function () { process.exit(0); }, 20000);
}
var olhou = Date.now();
setInterval(function () {
  var agora = Date.now();
  // Um salto no relógio: a TV estava dormindo. O app também estava, e vai voltar a pedir.
  if (agora - olhou > OLHAR * 3) ponte.ultimo = agora;
  olhou = agora;
  if (ponte.porta && !alguemUsa()) soltar();
}, OLHAR);

/* ───── O que o app (e o instalador) pede ───── */

function ligar(pronto) {
  segurar();
  ponte.ligar(function (e, porta) {
    if (e) contar('não liguei: ' + (e.code || e.message));
    pronto(e, porta);
  });
}
var pedido = servico.register('ligar');
pedido.on('request', function (m) {
  if (m.isSubscription) ouvintes[m.uniqueToken] = m;
  ligar(function (e, porta) {
    if (e) m.respond({ returnValue: false, errorCode: 1, errorText: String(e.code || e.message) });
    else m.respond({ returnValue: true, subscribed: !!m.isSubscription, porta: porta, versao: conf.versao, node: process.version });
  });
});
// O app fechou. A ponte espera um pouco: quem volta logo abre na hora.
pedido.on('cancel', function (m) { delete ouvintes[m.uniqueToken]; });

servico.register('conferir', function (m) {
  segurar();
  ponte.conferir(function (r) {
    if (!r.ok) contar('conferir: ' + r.causa + ' ' + r.detalhe);
    m.respond({ returnValue: true, ok: r.ok, causa: r.causa, detalhe: r.detalhe, ms: r.ms, site: conf.site, hora: new Date().toISOString() });
  });
});

servico.register('renovar', function (m) {
  var ficha = (m.payload && m.payload.ficha) || '';
  // A TV guarda a ficha aqui; nem toda versão deixa um app ler.
  try { ficha = String(fs.readFileSync('/var/luna/preferences/devmode_enabled', 'utf8')).trim() || ficha; } catch (e) { /* fica a que o app tem */ }
  ponte.renovar(ficha, function (r) {
    contar('modo desenvolvedor: ' + (r.ok ? 'renovado' : r.detalhe));
    m.respond({ returnValue: true, ok: r.ok, detalhe: r.detalhe });
  });
});

servico.register('estado', function (m) {
  m.respond({ returnValue: true, versao: conf.versao, node: process.version, porta: ponte.porta, abertos: ponte.abertos, segundos: Math.round((Date.now() - comecou) / 1000), registro: registro });
});

// Já liga ao nascer: em TV que atrasa o primeiro pedido, o app acha a ponte pela porta.
ligar(function () {});
