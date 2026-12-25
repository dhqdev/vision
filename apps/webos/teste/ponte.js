/*
 * A ponte da LG antiga contra um site de mentira que faz tudo o que dá errado na vida real.
 * Roda no Node de cada geração de TV (testar.sh). JavaScript de 2014 de propósito.
 *   node ponte.js <pasta feita pelo certificados.sh>
 */
'use strict';
var http = require('http'), https = require('https'), net = require('net'), fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto'), dns = require('dns');
var D = process.argv[2], le = function (f) { return fs.readFileSync(path.join(D, f)); };
var P = require('../servico/ponte.js');

// "vision.teste" e "outro.teste" ficam neste computador.
var antes = dns.lookup;
dns.lookup = function (h, o, f) {
  if (!/\.teste$/.test(h)) return antes.apply(dns, arguments);
  if (typeof o === 'function') { f = o; o = null; }
  process.nextTick(function () { if (o && o.all) f(null, [{ address: '127.0.0.1', family: 4 }]); else f(null, '127.0.0.1', 4); });
};
function bytes(x, e) { return Buffer.from && (typeof Uint8Array === 'undefined' || Buffer.from !== Uint8Array.from) ? Buffer.from(x, e) : new Buffer(x, e); }

var FILME = crypto.pseudoRandomBytes ? crypto.pseudoRandomBytes(3 << 20) : crypto.randomBytes(3 << 20), PEDACO = FILME.slice(0, 1 << 16), IMAGEM = FILME.slice(0, 5000);
var PAGINA = '<!doctype html><html lang="pt-BR"><head data-x="1"><meta charset="utf-8"><title>ação</title></head><body>olá</body></html>';
var visto = {}, soltou = 0, mandados = 0, quedas = 0;
function site(req, res) {
  var u = req.url.split('?')[0];
  visto = { url: req.url, metodo: req.method, h: req.headers };
  if (u === '/') {
    var h = { 'Content-Type': 'text/html; charset=utf-8', ETag: '"1"', 'Strict-Transport-Security': 'max-age=1', 'X-Frame-Options': 'DENY' };
    if (req.headers['if-none-match']) { res.writeHead(304); res.end(); return; }
    if (/gzip/.test(req.headers['accept-encoding'])) { h['Content-Encoding'] = 'gzip'; zlib.gzip(bytes(PAGINA), function (e, b) { res.writeHead(200, h); res.end(b); }); }
    else { res.writeHead(200, h); res.end(PAGINA); }
  } else if (u === '/healthz') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end('{"status":"ok"}'); }
  else if (u === '/api/eco') {
    var p = [];
    req.on('data', function (b) { p.push(b); });
    req.on('end', function () { res.writeHead(201, { 'Content-Type': 'application/json', 'Set-Cookie': ['a=1; Path=/; Secure; HttpOnly', 'b=2; Domain=vision.teste; Path=/'] }); res.end(JSON.stringify({ metodo: req.method, corpo: Buffer.concat(p).toString('utf8'), h: req.headers })); });
  } else if (u === '/api/filme') {
    var m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), a = m ? +m[1] : 0, b = m && m[2] ? +m[2] : FILME.length - 1;
    var c = { 'Content-Type': 'video/mp4', 'Content-Length': b - a + 1, 'Accept-Ranges': 'bytes' };
    if (m) c['Content-Range'] = 'bytes ' + a + '-' + b + '/' + FILME.length;
    res.writeHead(m ? 206 : 200, c);
    res.end(req.method === 'HEAD' ? undefined : FILME.slice(a, b + 1));
  } else if (u === '/api/semfim') { // um canal ao vivo: só acaba quando a TV sai
    res.writeHead(200, { 'Content-Type': 'video/mp2t' });
    var vivo = true;
    res.on('close', function () { vivo = false; soltou++; });
    (function mais() { if (!vivo) return; mandados += PEDACO.length; if (res.write(PEDACO)) setTimeout(mais, 0); else res.once('drain', mais); })();
  } else if (u === '/api/cai') { res.writeHead(200, { 'Content-Length': 100000 }); res.write(FILME.slice(0, 1000)); setTimeout(function () { req.socket.destroy(); }, 60); }
  else if (u === '/api/some') { quedas++; if (quedas % 2) req.socket.destroy(); else { res.writeHead(200); res.end('voltei'); } }
  else if (u === '/vai') { res.writeHead(302, { Location: 'https://vision.teste:' + porta + '/api/eco' }); res.end(); }
  else if (u === '/capa.jpg') { res.writeHead(200, { 'Content-Type': 'image/jpeg', 'Cache-Control': 'max-age=99' }); res.end(IMAGEM); }
  else if (u === '/muda.jpg') { res.writeHead(301, { Location: '/capa.jpg' }); res.end(); }
  else if (u === '/roda.jpg') { res.writeHead(302, { Location: '/roda.jpg' }); res.end(); }
  else { res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('nada'); }
}
var porta, portaOutro, ponte, local, falhas = 0, feitos = 0;

function pedir(op, f) {
  var h = op.h || {}, feito = false, b = [], fim = function (r) { if (!feito) { feito = true; f(r); } };
  if (!h.host) h.host = '127.0.0.1:' + local;
  var q = http.request({ host: '127.0.0.1', port: op.porta || local, method: op.metodo || 'GET', path: op.url, headers: h, agent: false }, function (r) {
    r.on('data', function (x) { b.push(x); });
    r.on('aborted', function () { fim({ status: r.statusCode, h: r.headers, cortou: true, corpo: Buffer.concat(b) }); });
    r.on('error', function () { fim({ status: r.statusCode, h: r.headers, cortou: true, corpo: Buffer.concat(b) }); });
    r.on('end', function () { fim({ status: r.statusCode, h: r.headers, cortou: !!r.aborted, corpo: Buffer.concat(b) }); });
  });
  q.on('error', function (e) { fim({ erro: e.code, corpo: bytes('') }); });
  if (op.corpo) q.write(op.corpo);
  q.end();
}
function confere(nome, ok, extra) { feitos++; if (!ok) { falhas++; console.log('  FALHOU', nome, extra === undefined ? '' : JSON.stringify(extra)); } }
function iguais(a, b) { return a.length === b.length && a.toString('base64') === b.toString('base64'); }

var testes = [
  function pagina(f) {
    pedir({ url: '/?tv=webos', h: { accept: 'text/html', 'accept-encoding': 'gzip, deflate, sdch', 'if-none-match': '"1"' } }, function (r) {
      var t = r.corpo.toString('utf8');
      confere('página inteira, com a marca', r.status === 200 && t.indexOf('<head data-x="1"><script>window.VISION_PONTE={"site":"https://vision.teste:' + porta + '","versao":"9"};addEventListener(') > 0 && t.indexOf('</script><meta') > 0 && /ação.*olá/.test(t), t);
      confere('tamanho certo e sem compressão', +r.h['content-length'] === r.corpo.length && !r.h['content-encoding'] && !r.h.etag);
      confere('sem o que prenderia a página', !r.h['strict-transport-security'] && !r.h['x-frame-options']);
      confere('o site recebe o nome dele', visto.h.host === 'vision.teste:' + porta && visto.h['accept-encoding'] === 'gzip');
      pedir({ url: '/index.html' }, function (r) { confere('404 passa como está', r.status === 404 && r.corpo.toString() === 'nada'); f(); });
    });
  },
  function api(f) {
    var eu = 'http://127.0.0.1:' + local;
    pedir({ url: '/api/eco?a=1&b=%C3%A7', metodo: 'POST', corpo: '{"olá":1}', h: { 'content-type': 'application/json', authorization: 'Bearer x', origin: eu, referer: eu + '/?tv=webos', 'x-vision-profile': '7' } }, function (r) {
      var v = JSON.parse(r.corpo.toString());
      confere('POST com corpo', r.status === 201 && v.metodo === 'POST' && v.corpo === '{"olá":1}', v);
      confere('cabeçalhos do app', v.h.authorization === 'Bearer x' && v.h['x-vision-profile'] === '7');
      confere('origem trocada pela do site', v.h.origin === 'https://vision.teste:' + porta && v.h.referer === 'https://vision.teste:' + porta + '/?tv=webos', v.h);
      confere('o site sabe que é o app da LG', / VisionTV-LG\/9$/.test(v.h['user-agent']), v.h['user-agent']);
      confere('cookies que a TV aceita', String(r.h['set-cookie']) === 'a=1; Path=/; HttpOnly,b=2; Path=/', r.h['set-cookie']);
      pedir({ url: '/vai' }, function (r) { confere('redirecionamento fica na ponte', r.status === 302 && r.h.location === eu + '/api/eco', r.h.location); f(); });
    });
  },
  function filme(f) {
    pedir({ url: '/api/filme' }, function (r) {
      confere('filme idêntico', r.status === 200 && iguais(r.corpo, FILME));
      pedir({ url: '/api/filme', h: { range: 'bytes=1000000-1999999' } }, function (r) {
        confere('pular para o meio', r.status === 206 && r.h['content-range'] === 'bytes 1000000-1999999/' + FILME.length && iguais(r.corpo, FILME.slice(1000000, 2000000)));
        pedir({ url: '/api/filme', metodo: 'HEAD' }, function (r) { confere('HEAD', r.status === 200 && +r.h['content-length'] === FILME.length && r.corpo.length === 0); f(); });
      });
    });
  },
  function memoria(f) { // a TV lê devagar: a ponte segura o site, em vez de encher a memória da TV
    var antes = mandados, c = net.connect(local, '127.0.0.1', function () { c.write('GET /api/semfim HTTP/1.1\r\nHost: 127.0.0.1:' + local + '\r\n\r\n'); });
    c.once('data', function () {
      c.pause();
      setTimeout(function () {
        var m = (mandados - antes) / 1048576, s = soltou;
        confere('espera quem lê devagar', m > 0 && m < 24, m);
        c.destroy();
        setTimeout(function () { confere('saiu do canal: o site para na hora', soltou === s + 1 && ponte.abertos === 0, [soltou, s, ponte.abertos]); f(); }, 700);
      }, 900);
    });
  },
  function quedasNoMeio(f) {
    pedir({ url: '/api/cai' }, function (r) {
      confere('caiu no meio: a TV percebe', r.cortou || !!r.erro, r.status);
      pedir({ url: '/api/some' }, function (r) {
        confere('conexão que caiu parada: tenta de novo', r.status === 200 && r.corpo.toString() === 'voltei', r.status);
        pedir({ url: '/healthz' }, function (r) { confere('segue de pé', r.status === 200); f(); });
      });
    });
  },
  function imagens(f) {
    var de = 'https://outro.teste:' + portaOutro, u = function (x) { return '/_ponte/imagem?u=' + encodeURIComponent(x); };
    pedir({ url: u(de + '/capa.jpg') }, function (r) {
      confere('capa de outro site', r.status === 200 && iguais(r.corpo, IMAGEM) && r.h['cache-control'] === 'max-age=99', r.status);
      pedir({ url: u(de + '/muda.jpg') }, function (r) {
        confere('capa que mudou de endereço', r.status === 200 && iguais(r.corpo, IMAGEM), r.status);
        pedir({ url: u(de + '/roda.jpg') }, function (r) {
          confere('endereço que roda em círculo acaba', r.status === 302, r.status);
          pedir({ url: u(de + '/healthz') }, function (r) {
            confere('só imagem', r.status === 415, r.status);
            pedir({ url: u('file:///etc/passwd') }, function (r) {
              confere('só da internet', r.status === 404);
              var faltam = 40, boas = 0;
              for (var i = 0; i < 40; i++) pedir({ url: u(de + '/capa.jpg?' + i) }, function (r) { if (r.status === 200 && iguais(r.corpo, IMAGEM)) boas++; if (!--faltam) { confere('40 capas de uma vez', boas === 40, boas); f(); } });
            });
          });
        });
      });
    });
  },
  function seguranca(f) {
    pedir({ url: '/healthz', h: { host: 'malvado.com' } }, function (r) {
      confere('outro nome não entra', r.status === 403);
      var o = new P.Ponte({ site: 'https://vision.teste:' + porta, raizes: '', portas: [0] });
      o.raizes = P.separar(le('outra-raiz.pem')); o.agentes['https:'].options.ca = o.raizes;
      o.ligar(function (e, p) {
        pedir({ url: '/healthz', porta: p, h: { host: '127.0.0.1:' + p } }, function (r) {
          confere('certificado que ninguém conhece é recusado', r.status === 502 && /ponte_certificado/.test(r.corpo.toString()), r.corpo.toString());
          o.conferir(function (c) { confere('e o motivo vai para a tela', !c.ok && c.causa === 'certificado', c); o.desligar(); f(); });
        });
      });
    });
  },
  function nomeErrado(f) { // o certificado é bom, mas de outro endereço
    var o = new P.Ponte({ site: 'https://vision.teste:' + portaOutro, raizes: le('raiz.pem'), portas: [0] });
    o.conferir(function (c) { confere('certificado de outro endereço é recusado', !c.ok && c.causa === 'certificado', c); f(); });
  },
  function dataErrada(f) { // para a TV com o relógio em 2017, o certificado de hoje ainda não vale
    var s = https.createServer({ key: le('futuro.key'), cert: le('futuro.pem') }, site);
    s.listen(0, function () {
      var o = new P.Ponte({ site: 'https://futuro.teste:' + s.address().port, raizes: le('raiz.pem'), portas: [0] });
      o.ligar(function (e, p) {
        pedir({ url: '/', porta: p, h: { host: '127.0.0.1:' + p } }, function (r) {
          confere('data errada: a tela explica', r.status === 502 && /ponte_data/.test(r.corpo.toString()), r.corpo.toString());
          o.conferir(function (c) { confere('data errada: o motivo', !c.ok && c.causa === 'data', c); o.desligar(); s.close(); f(); });
        });
      });
    });
  },
  function semSite(f) {
    var o = new P.Ponte({ site: 'https://vision.teste:1', raizes: le('raiz.pem'), portas: [local, 0] });
    o.ligar(function (e, p) {
      confere('porta ocupada: usa a outra', !e && p && p !== local, [e, p]);
      o.ligar(function (e, q) { confere('ligar de novo é a mesma', q === p); });
      pedir({ url: '/', porta: p, h: { host: '127.0.0.1:' + p } }, function (r) {
        confere('site fora do ar', r.status === 502 && /ponte_fora/.test(r.corpo.toString()), r.corpo.toString());
        o.conferir(function (c) { confere('fora ou sem internet', !c.ok && /^(fora|internet)$/.test(c.causa), c); o.desligar(); f(); });
      });
    });
  },
  function causas(f) {
    [['ENOTFOUND', 'internet'], ['CERT_NOT_YET_VALID', 'data'], ['CERT_HAS_EXPIRED', 'certificado'], ['UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'certificado'], ['CERT_UNTRUSTED', 'certificado'], ['ECONNREFUSED', 'fora'], ['ETIMEDOUT', 'fora'],
      ["Hostname/IP doesn't match certificate's altnames", 'certificado']].forEach(function (x) { var c = P.causaDe({ code: x[0] }); confere('causa de ' + x[0], c === x[1], c); });
    ponte.conferir(function (c) { confere('conferir com tudo certo', c.ok === true && c.ms >= 0, c); f(); });
  },
  function repouso(f) { ponte.desligar(); ponte.ligar(function (e, p) { confere('desliga e liga na mesma porta', !e && p === local, [e, p]); f(); }); }
];

var a = https.createServer({ key: le('site.key'), cert: le('site.pem') }, site), b = https.createServer({ key: le('outro.key'), cert: le('outro.pem') }, site);
a.listen(0, function () {
  porta = a.address().port;
  b.listen(0, function () {
    portaOutro = b.address().port;
    // Uma porta livre qualquer, mas sempre a mesma (como a fixa da TV).
    var s = net.createServer().listen(0, '127.0.0.1', function () {
      var fixa = s.address().port;
      s.close(function () {
        ponte = new P.Ponte({ site: 'https://vision.teste:' + porta, versao: '9', raizes: le('raiz.pem'), portas: [fixa] });
        ponte.ligar(function (e, p) {
          local = p;
          (function proximo(i) {
            if (i >= testes.length) { console.log(process.version + ': ' + (feitos - falhas) + ' de ' + feitos + ' certos'); process.exit(falhas ? 1 : 0); }
            testes[i](function () { proximo(i + 1); });
          })(0);
        });
      });
    });
  });
});
setTimeout(function () { console.log(process.version + ': travou depois de ' + feitos); process.exit(2); }, 50000);
