/*
 * O navegador da LG de 2014 e 2015 nos testes: o PhantomJS usa o mesmo motor (WebKit 538).
 * Recebe os pedidos do tv.mjs por HTTP e os faz na página. Rodado pelo PhantomJS.
 *   phantomjs webkit.js <porta> <arquivo com o que a TV põe na página>
 */
/* global phantom */
var sistema = require('system'), fs = require('fs'), servidor = require('webserver').create();
var pagina = require('webpage').create(), daTv = fs.read(sistema.args[2]), erros = [];
pagina.viewportSize = { width: 1920, height: 1080 };
pagina.clipRect = { top: 0, left: 0, width: 1920, height: 1080 };
pagina.settings.userAgent = 'Mozilla/5.0 (Web0S; Linux/SmartTV) AppleWebKit/538.2 (KHTML, like Gecko) Large Screen WebAppManager Safari/538.2';
pagina.onInitialized = function () { pagina.evaluateJavaScript('function(){' + daTv + '}'); };
pagina.onError = function (m, onde) { erros.push('Uncaught ' + m + ' @ ' + onde.slice(0, 4).map(function (x) { return x['function'] + ' ' + x.file.replace(/.*\//, '') + ':' + x.line; }).join(' < ')); };

/** Vai ao quadro certo: 'file:' é a porta de entrada; 'http:', o Vision dentro dela. */
function ir(onde) {
  pagina.switchToMainFrame();
  if (onde === 'file:') return true;
  return pagina.framesCount > 0 && pagina.switchToFrame(0);
}
var FAZER = {
  abrir: function (p) { pagina.switchToMainFrame(); pagina.open(p.url); return true; },
  roda: function (p) {
    if (!ir(p.onde)) return undefined;
    return pagina.evaluateJavaScript('function(){ if (location.protocol !== ' + JSON.stringify(p.onde) + ') return undefined; try { return JSON.stringify({ v: (function(){' + p.js + '})() }); } catch (e) { return JSON.stringify({ erro: String(e) }); } }');
  },
  foto: function (p) { pagina.switchToMainFrame(); return pagina.render(p.arquivo); },
  erros: function () { return erros; }
};
servidor.listen('127.0.0.1:' + sistema.args[1], function (req, res) {
  var p = JSON.parse(req.post || '{}'), r;
  try { r = { v: FAZER[p.faz](p) }; } catch (e) { r = { erro: String(e) }; }
  res.statusCode = 200;
  res.headers = { 'Content-Type': 'application/json; charset=utf-8' };
  res.write(JSON.stringify(r));
  res.close();
});
