/*
 * O módulo "webos-service" da TV, de mentira (só nos testes): o barramento da LG vira uma
 * conexão com o teste (tv.mjs). Faz também a parte que mais engana quem programa para a LG:
 * o processo é encerrado 5 segundos depois da última atividade.
 */
'use strict';
var net = require('net'), util = require('util'), EventEmitter = require('events').EventEmitter;
function Metodo() { EventEmitter.call(this); }
util.inherits(Metodo, EventEmitter);

function Servico(id) {
  var eu = this, n = 0, resto = '', pedidos = {};
  eu.id = id;
  eu.metodos = {};
  eu.abertas = {};
  eu.activityManager = {
    create: function (nome, f) { var a = { activityId: ++n }; eu.abertas['a' + n] = 1; eu.ver(); setTimeout(function () { f(a); }, 5); },
    complete: function (a, f) { delete eu.abertas['a' + a.activityId]; eu.ver(); if (f) setTimeout(function () { f(a); }, 5); }
  };
  eu.ver();
  var c = eu.conexao = net.connect(Number(process.env.VISION_BARRAMENTO), '127.0.0.1');
  c.setEncoding('utf8');
  c.on('connect', function () { c.write(JSON.stringify({ ola: id }) + '\n'); });
  c.on('close', function () { process.exit(3); });
  c.on('data', function (d) {
    resto += d;
    var linhas = resto.split('\n');
    resto = linhas.pop();
    linhas.forEach(function (l) {
      var p = JSON.parse(l), m, msg;
      if (p.cancela) {
        msg = pedidos[p.id];
        delete pedidos[p.id];
        delete eu.abertas['p' + p.id];
        eu.ver();
        if (msg) eu.metodos[msg.metodo].emit('cancel', msg);
        return;
      }
      m = eu.metodos[p.metodo];
      msg = {
        metodo: p.metodo, payload: p.dados || {}, isSubscription: !!(p.dados && p.dados.subscribe), uniqueToken: 'app.' + p.id,
        respond: function (r) {
          c.write(JSON.stringify({ id: p.id, r: r }) + '\n');
          if (!msg.isSubscription) { delete eu.abertas['p' + p.id]; eu.ver(); }
        }
      };
      if (!m) { msg.isSubscription = false; msg.respond({ returnValue: false, errorCode: -1, errorText: 'Unknown method "' + p.metodo + '" for category "/"' }); return; }
      eu.abertas['p' + p.id] = 1;
      eu.ver();
      if (msg.isSubscription) pedidos[p.id] = msg;
      m.emit('request', msg);
    });
  });
}
Servico.prototype.register = function (nome, f, cancelou) {
  var m = this.metodos[nome] = new Metodo();
  if (f) m.on('request', f);
  if (cancelou) m.on('cancel', cancelou);
  return m;
};
Servico.prototype.ver = function () {
  clearTimeout(this.fim);
  for (var k in this.abertas) return;
  this.fim = setTimeout(function () { process.exit(0); }, 5000);
};
module.exports = Servico;
