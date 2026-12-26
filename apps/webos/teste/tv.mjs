/*
 * Uma TV LG antiga de mentira, do pacote ao filme: abre o .ipk como a TV abre, roda o serviço
 * no Node dela, liga o barramento (PalmServiceBridge) e usa o app pelo controle num navegador da
 * época. O site tem um certificado que esse navegador recusa, como o de verdade numa LG antiga:
 * só a ponte chega nele. Com DIRETO, é o contrário: uma LG nova.
 *
 *   node tv.mjs <servidor do Vision> <pasta do site montado> <pasta das fotos>      (testar.sh traz o resto)
 *
 * CHROME       o navegador (pode ter prefixo: "chroot /x /opt/google/chrome/chrome")
 * WEBKIT       em vez do Chrome, o PhantomJS: o motor das LG de 2014 e 2015 (com o vídeo de video-falso.js)
 * DIRETO       a TV aceita o certificado (LG de 2020 em diante): o app abre o site direto, sem a ponte
 * NODE_TV      o Node da TV (padrão: este mesmo)
 * FILME        um .webm pronto de 150 s em 1280x720 (senão o ffmpeg faz um)
 * SITE_REAL    em vez disso, abre este site de verdade e confere só a tela de entrada (os outros argumentos não contam)
 * PASTA_TV     onde abrir o pacote; PASTA_TV_DENTRO é a mesma pasta vista pelo navegador
 */
import { spawn, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url)), WEBOS = path.dirname(AQUI);
const [SERVIDOR, SITE, FOTOS] = process.argv.slice(2);
const CHROME = (process.env.CHROME || 'chromium').split(' '), NODE_TV = process.env.NODE_TV || process.execPath;
const TV = process.env.PASTA_TV || '/tmp/tv-lg', TV_DENTRO = process.env.PASTA_TV_DENTRO || TV;
const P = { api: 18110, addon: 18111, site: 18443, capas: 18444, luna: 18112, bus: 18113, cdp: 18114 };
const ID = 'com.tekvosoft.vision', REAL = process.env.SITE_REAL, DIRETO = !!process.env.DIRETO, ENDERECO = REAL || `https://localhost:${P.site}`;
const CONTA = { email: 'tv@example.com', password: 'Televisao-12345' };
const espera = (ms) => new Promise((f) => setTimeout(f, ms));
const filhos = [];
let falhas = 0, acabou = false;
const confere = (nome, ok, extra) => { if (!ok) falhas++; console.log(`${ok ? '  certo ' : '  FALHOU'} ${nome}${!ok && extra !== undefined ? ` ${JSON.stringify(extra)}` : ''}`); return ok; };
const inicio = Date.now(), passo = (t) => console.log(`\n== ${t} (${Math.round((Date.now() - inicio) / 1000)} s)`);
async function ate(f, ms, cada = 400) { const fim = Date.now() + ms; for (;;) { const r = await f(); if (r || Date.now() > fim) return r; await espera(cada); } }

/* ───── O pacote, aberto como a TV abre ───── */
function abrirPacote() {
  const T = path.join(TV, 'pacote');
  fs.rmSync(TV, { recursive: true, force: true });
  fs.mkdirSync(T, { recursive: true });
  execFileSync('bash', [path.join(AQUI, 'certificados.sh'), path.join(TV, 'cert')]);
  // O site de mentira atende em "localhost".
  execFileSync('bash', ['-c', `cd "$1" && openssl req -newkey rsa:2048 -nodes -subj /CN=localhost -keyout l.key -out l.csr 2>/dev/null && openssl x509 -req -in l.csr -CA meio.pem -CAkey meio.key -CAcreateserial -days 800 -sha256 -out l-so.pem -extfile <(printf 'subjectAltName=DNS:localhost,IP:127.0.0.1\\n') 2>/dev/null && cat l-so.pem meio.pem > l.pem`, '-', path.join(TV, 'cert')]);
  execFileSync('bash', [path.join(WEBOS, 'montar.sh'), T], { env: { ...process.env, VISION_URL: ENDERECO, ...(REAL ? {} : { VISION_RAIZES: path.join(TV, 'cert/raiz.pem') }) }, stdio: 'ignore' });
  execFileSync('ar', ['x', 'VisionTV-LG.ipk'], { cwd: T });
  fs.mkdirSync(path.join(TV, 'apps'));
  execFileSync('tar', ['xzf', path.join(T, 'data.tar.gz'), '-C', path.join(TV, 'apps')]);
  const base = path.join(TV, 'apps/usr/palm'), le = (f) => JSON.parse(fs.readFileSync(path.join(base, f), 'utf8'));
  const pacote = le(`packages/${ID}/packageinfo.json`), app = le(`applications/${ID}/appinfo.json`), servico = le(`services/${ID}.service/services.json`), codigo = le(`services/${ID}.service/package.json`);
  confere('o pacote diz que tem o app e o serviço', pacote.app === ID && String(pacote.services) === `${ID}.service` && app.id === ID && servico.id === `${ID}.service` && servico.services[0].name === `${ID}.service`, pacote);
  confere('os arquivos que ele cita existem', [app.main, app.icon, app.largeIcon, app.splashBackground].filter(Boolean).every((f) => fs.existsSync(path.join(base, `applications/${ID}`, f))) && fs.existsSync(path.join(base, `services/${ID}.service`, codigo.main)));
  confere('nada ficou por preencher', !/%[A-Z]+%/.test(fs.readFileSync(path.join(base, `applications/${ID}/index.html`), 'utf8') + JSON.stringify([app, pacote])));
  const pastaServico = path.join(base, `services/${ID}.service`), conf = JSON.parse(fs.readFileSync(path.join(pastaServico, 'config.json'), 'utf8'));
  const portas = (t) => /PORTAS = \[([\d, ]+)\]/.exec(t)[1];
  confere('o app e o serviço usam as mesmas portas', portas(fs.readFileSync(path.join(base, `applications/${ID}/index.html`), 'utf8')) === portas(fs.readFileSync(path.join(pastaServico, 'ponte.js'), 'utf8')));
  // Os prazos do serviço, encurtados para caber no teste.
  fs.writeFileSync(path.join(pastaServico, 'config.json'), JSON.stringify({ ...conf, parado: 6000, olhar: 1000 }));
  return { pastaServico, porta: `file://${TV_DENTRO}/apps/usr/palm/applications/${ID}/index.html` };
}

/* ───── O barramento da TV (Luna) ───── */
const luna = { semYoutube: false, filho: null, conexao: null, fila: [], respostas: new Map(), n: 0, vezes: 0, registro: [] };
function ligarLuna(pasta) {
  net.createServer((c) => {
    let resto = '';
    c.setEncoding('utf8');
    c.on('error', () => undefined);
    c.on('data', (d) => {
      resto += d;
      const linhas = resto.split('\n');
      resto = linhas.pop();
      for (const l of linhas) {
        const m = JSON.parse(l);
        if (m.ola) { luna.conexao = c; luna.fila.splice(0).forEach((x) => c.write(x)); } else luna.respostas.get(m.id)?.(m.r);
      }
    });
    c.on('close', () => { if (luna.conexao === c) luna.conexao = null; });
  }).listen(P.bus, '127.0.0.1');
  const mandar = (m) => {
    const l = JSON.stringify(m) + '\n';
    // A TV põe o serviço para rodar no primeiro pedido, que espera por ele na fila.
    if (!luna.filho) {
      luna.vezes++;
      const f = luna.filho = spawn(NODE_TV, ['servico.js'], { cwd: pasta, env: { PATH: process.env.PATH, NODE_PATH: path.join(AQUI, 'falso'), VISION_BARRAMENTO: String(P.bus) }, stdio: ['ignore', 'pipe', 'pipe'] });
      f.stderr.on('data', (d) => { if (!/extra certs|cert already/.test(String(d))) console.log('  serviço:', String(d).slice(0, 400)); });
      f.on('exit', (c, s) => { luna.registro.push(`fim ${c ?? s}`); luna.filho = null; luna.conexao = null; });
    }
    if (luna.conexao) luna.conexao.write(l); else luna.fila.push(l);
    return l;
  };
  createServer((req, res) => {
    const q = new URL(req.url, 'http://x').searchParams, dados = JSON.parse(q.get('d') || '{}'), id = ++luna.n, metodo = /^luna:\/\/com\.tekvosoft\.vision\.service\/(\w+)$/.exec(q.get('u'))?.[1];
    res.writeHead(200, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/plain', 'X-Content-Type-Options': 'nosniff' });
    res.write(' '.repeat(2048) + '\n');
    // O gerente de aplicativos da TV, que abre os outros.
    if (q.get('u') === 'luna://com.webos.applicationManager/launch') { luna.registro.push(`abre ${dados.id} ${dados.params?.contentTarget}`); res.end(`{"returnValue":${!luna.semYoutube}}\n`); return; }
    if (!metodo) { res.end('{"returnValue":false,"errorText":"Service does not exist"}\n'); return; }
    luna.registro.push(metodo);
    luna.respostas.set(id, (r) => { res.write(JSON.stringify(r) + '\n'); if (!dados.subscribe) res.end(); });
    const linha = mandar({ id, metodo, dados });
    // A página foi embora: o que ainda estava na fila se perde.
    res.on('close', () => { luna.respostas.delete(id); if (luna.fila.includes(linha)) luna.fila.splice(luna.fila.indexOf(linha), 1); else if (dados.subscribe && luna.conexao) luna.conexao.write(JSON.stringify({ id, cancela: true }) + '\n'); });
  }).listen(P.luna, '127.0.0.1');
}
const chamar = (metodo, dados = {}) => new Promise((ok) => http.get(`http://127.0.0.1:${P.luna}/?u=${encodeURIComponent(`luna://${ID}.service/${metodo}`)}&d=${encodeURIComponent(JSON.stringify(dados))}`, (r) => { let s = ''; r.on('data', (b) => { s += b; }); r.on('end', () => ok(JSON.parse(s))); }));

/** O que a TV põe na página do app (e só nela, não no quadro de dentro). DE_2020: o navegador dela ainda não tem queueMicrotask. */
const DA_TV = `try { if (window.parent !== window && window.parent.DE_2020) delete window.queueMicrotask; } catch (e) { /* quadro de outro site */ }
if (location.protocol === 'file:' || (${DIRETO} && window.top === window)) {
  var vezDaTv = 0; // dois pedidos iguais são dois pedidos: sem isto, o navegador repete a resposta do primeiro
  window.PalmServiceBridge = function () {};
  PalmServiceBridge.prototype.call = function (u, d) {
    var eu = this, x = eu.x = new XMLHttpRequest(), lido = 0;
    x.open('GET', 'http://127.0.0.1:${P.luna}/?u=' + encodeURIComponent(u) + '&d=' + encodeURIComponent(d || '{}') + '&n=' + (++vezDaTv));
    x.onprogress = x.onload = function () {
      var t = x.responseText, i;
      while ((i = t.indexOf('\\n', lido)) >= 0) { var l = t.slice(lido, i).trim(); lido = i + 1; if (l && eu.onservicecallback) eu.onservicecallback(l); }
    };
    x.send();
  };
  window.PalmSystem = { launchParams: '{"ficha":"ficha-de-teste-123456"}', platformBack: function () { window.SAIU = (window.SAIU || 0) + 1; } };
}`;

/* ───── O Vision, com capas e um filme de mentira ───── */
/** As imagens têm um disco no meio: se a tela esticar uma, ele vira um ovo nas fotos. */
const cor = (n) => [(n * 67) % 200 + 40, (n * 131) % 200 + 40, (n * 29) % 200 + 40];
function png(n, l, a) {
  const linha = l * 3 + 1, b = Buffer.alloc(linha * a), c = cor(n);
  for (let y = 0; y < a; y++) for (let x = 0; x < l; x++) { const f = Math.hypot(x - l / 2, y - a / 2) < Math.min(l, a) / 4 ? 0.3 : 0.45 + 0.55 * (y / a), i = y * linha + 1 + x * 3; b[i] = c[0] * f; b[i + 1] = c[1] * f; b[i + 2] = c[2] * f; }
  const crc = (d) => { let r = ~0; for (const v of d) { r ^= v; for (let k = 0; k < 8; k++) r = (r >>> 1) ^ (r & 1 ? 0xedb88320 : 0); } return ~r >>> 0; };
  const parte = (t, d) => { const o = Buffer.alloc(12 + d.length); o.writeUInt32BE(d.length); o.write(t, 4, 'latin1'); d.copy(o, 8); o.writeUInt32BE(crc(o.subarray(4, 8 + d.length)), 8 + d.length); return o; };
  const h = Buffer.alloc(13); h.writeUInt32BE(l); h.writeUInt32BE(a, 4); h[8] = 8; h[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), parte('IHDR', h), parte('IDAT', zlib.deflateSync(b)), parte('IEND', Buffer.alloc(0))]);
}
const TITULOS = ['O Farol de Vidro', 'Noite em Aurora', 'A Última Estação', 'Rio de Prata', 'O Jardineiro', 'Maré Alta', 'Sete Janelas', 'Vento Norte', 'A Casa Amarela', 'Longe do Mar', 'Dois Relógios', 'O Mapa Perdido'];
const pecas = TITULOS.map((name, i) => ({ id: `tt99900${10 + i}`, type: 'movie', name, releaseInfo: String(2010 + i), poster: `https://localhost:${P.capas}/capa/${i}.png`, background: `https://localhost:${P.capas}/fundo/${i}.png`, description: `${name}: um filme de teste, com começo, meio e fim.`, genres: ['Drama'] }));
const series = ['Cidade Baixa', 'Os Herdeiros', 'Último Trem'].map((name, i) => ({ id: `tt99901${10 + i}`, type: 'series', name, releaseInfo: `${2019 + i}-`, poster: pecas[i + 3].poster, background: pecas[i + 3].background, description: `${name}: uma série de teste.`, genres: ['Drama'],
  videos: [1, 2].flatMap((s) => Array.from({ length: 6 }, (_, e) => ({ id: `tt99901${10 + i}:${s}:${e + 1}`, season: s, episode: e + 1, title: `Episódio ${e + 1}`, released: '2020-01-01T00:00:00.000Z', overview: 'O que acontece neste episódio, em uma linha ou duas.', thumbnail: pecas[(e + s) % 12].background }))) }));
const logo = (i) => `https://localhost:${P.capas}/logo/${i}.png`;
// A lista de canais por país: doze países com cinco canais cada, e em Portugal mais um, que só transmite pelo YouTube.
const MUNDO = ['pt', 'de', 'ar', 'au', 'ca', 'cl', 'es', 'fr', 'it', 'jp', 'mx', 'us'].flatMap((country, n) => Array.from({ length: 5 }, (_, i) => ({ nanoid: `canal-${country}-${i}`, name: country === 'pt' ? `Canal de Portugal ${i + 1}` : `Channel ${n}${i}`, sources: { streams: [`http://127.0.0.1:${P.addon}/filme.webm?${country}${i}`] }, languages: [], country, isGeoBlocked: false })))
  .concat({ nanoid: 'canal-pt-youtube', name: 'Canal do YouTube', sources: { youtube: ['https://www.youtube-nocookie.com/embed/aaaaaaaaaaa'] }, languages: [], country: 'pt', isGeoBlocked: false });
const canais = ['Canal Um', 'Notícias 24h', 'Esporte Total', 'Cine Clube', 'Infantil', 'Música Boa', 'Documentários', 'Culinária'].map((name, i) => ({ id: `canal:${i + 1}`, type: 'tv', name, poster: logo(i), logo: logo(i), genres: [i % 2 ? 'Notícias' : 'Variedades'] }));
/** O que o TMDB diz de um dos filmes: logo no lugar do título, elenco com foto, trailer (só no YouTube). */
const DETALHES = { tmdbId: 1, type: 'movie', title: pecas[2].name, overview: 'Numa cidade que o trem deixou de visitar, uma chefe de estação espera a última composição da noite.', runtime: 128, certification: '14', rating: 7.9, year: '2012', genres: ['Drama'], signature: ['Ana Ribeiro'], writers: [],
  cast: ['Lia Prado', 'Caio Menezes', 'Rosa Teles', 'Ivo Braga', 'Nara Lopes'].map((name, id) => ({ id, name, role: `Papel ${id + 1}`, photo: `https://localhost:${P.capas}/capa/${id}.png` })), logo: logo(7), poster: pecas[2].poster, backdrop: pecas[2].background, scenes: [5, 6].map((i) => `https://localhost:${P.capas}/fundo/${i}.png`), trailer: 'trailerTest', providers: [], spokenLanguages: [], companies: [] };
const GENEROS = ['Action', 'Comedy', 'Drama', 'Horror', 'Science Fiction', 'Animation'];
/** O player do YouTube, de mentira: conversa pelas mesmas mensagens que o de verdade. Nas LG antigas a TV recusa o certificado, e ele não abre. */
const YOUTUBE = `<body style="margin:0;background:#1d3b2a"><script>
var antes = 0, desde = 0, estado = -1, pronto = false;
function agora() { return antes + (estado === 1 ? (Date.now() - desde) / 1000 : 0); }
function diz(o) { o.id = 1; o.channel = 'widget'; parent.postMessage(JSON.stringify(o), '*'); }
function muda(n, t) { antes = t === undefined ? agora() : t; desde = Date.now(); estado = n; diz({ event: 'infoDelivery', info: { playerState: n, currentTime: antes, duration: 90 } }); }
addEventListener('message', function (e) { var m = JSON.parse(e.data);
  if (m.event === 'listening' && !pronto) { pronto = true; diz({ event: 'onReady' }); setTimeout(function () { muda(1); }, 300); }
  if (m.func === 'pauseVideo') muda(2); if (m.func === 'playVideo') muda(1); if (m.func === 'seekTo') muda(estado, m.args[0]); });
</script>`;
/** Uma fala a cada 2 segundos: a de número N vai de 2N até 2N + 1,9. */
const LEGENDA = Array.from({ length: 75 }, (_, i) => { const h = (s) => `00:0${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; return `${i + 1}\r\n${h(2 * i)},000 --> ${h(2 * i + 1)},900\r\nFala ${i} da legenda, &amp; ela\r\n<i>continua na segunda linha</i>\r\n`; }).join('\r\n');
let filme, capasPedidas = 0, foraDoAr = false;
/** A cobrança, de mentira: '' (desligada, como o servidor do teste), 'vencida', 'paga' ou 'vencendo'. O Mercado Pago não entra no teste. */
let cobranca = '';
function cobrar(rota) {
  const dia = 86400000, agora = Date.now(), paga = cobranca !== 'vencida';
  const plano = (id, name, priceCents, durationDays) => ({ id, name, description: `Todos os filmes, séries e canais, em ${id} ${id > 1 ? 'telas' : 'tela'}.`, priceCents, durationDays, active: true, subscribers: 0 });
  const planos = [plano(1, 'Mensal', 1990, 30), plano(2, 'Trimestral', 4990, 90), plano(3, 'Anual', 17990, 365)];
  if (rota === '/plans') return { plans: planos };
  if (rota === '/payments') return { payments: [] };
  if (rota === '/pix') return { paymentId: 7, planId: 2, planName: 'Trimestral', days: 90, priceCents: 4990, code: `00020126580014br.gov.bcb.pix0136${'0'.repeat(36)}5204000053039865405${'49.90'}5802BR5906VISION6006BRASIL62070503***6304ABCD`, expiresAt: agora + 30 * 60000 };
  if (rota === '/pix/7') return { payment: { id: 7, status: cobranca === 'paga' ? 'approved' : 'pending' }, allowed: paga };
  const vence = agora + (cobranca === 'paga' ? 90 : cobranca === 'vencendo' ? 1 : -3) * dia;
  return { enabled: true, allowed: paga, subscription: { id: 1, userId: 'x', email: CONTA.email, userName: 'TV', planId: 2, planName: 'Trimestral', planPriceCents: 4990, planDays: 90, status: 'active', startsAt: vence - 90 * dia, expiresAt: vence, priceCents: 4990, trial: false, note: '', createdAt: vence - 90 * dia, updatedAt: agora, state: paga ? 'active' : 'expired', daysLeft: Math.max(0, Math.round((vence - agora) / dia)) } };
}
const dormir = new Set();
function servirFilme(req, res) {
  const t = fs.statSync(filme).size, m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || ''), a = m ? +m[1] : 0, b = m?.[2] ? Math.min(+m[2], t - 1) : t - 1;
  res.writeHead(m ? 206 : 200, { 'Content-Type': 'video/webm', 'Accept-Ranges': 'bytes', 'Content-Length': b - a + 1, ...(m ? { 'Content-Range': `bytes ${a}-${b}/${t}` } : {}) });
  if (req.method === 'HEAD') res.end(); else fs.createReadStream(filme, { start: a, end: b }).on('error', () => res.destroy()).pipe(res);
}
function ligarSite() {
  const cert = path.join(TV, 'cert');
  filme = process.env.FILME || path.join(TV, 'filme.webm');
  if (!process.env.WEBKIT && !fs.existsSync(filme)) execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=12', '-f', 'lavfi', '-i', 'sine=frequency=330', '-t', '150', '-c:v', 'libvpx', '-deadline', 'realtime', '-cpu-used', '8', '-threads', '4', '-b:v', '1200k', '-g', '24', '-c:a', 'libvorbis', filme]);
  createServer((req, res) => {
    const j = (o) => { res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' }); res.end(JSON.stringify(o)); }, u = decodeURIComponent(req.url.split('?')[0]), id = /(tt\d+)/.exec(u)?.[1];
    if (u === '/manifest.json') j({ id: 'teste.tv', version: '1.0.0', name: 'Teste', description: 'Teste', resources: ['catalog', 'meta', 'stream', 'subtitles'], types: ['movie', 'series', 'tv'], idPrefixes: ['tt', 'canal'], catalogs: [{ type: 'movie', id: 'top', name: 'Em alta', extra: [{ name: 'search' }, { name: 'genre', options: GENEROS }], extraSupported: ['search', 'genre'], genres: GENEROS }, { type: 'movie', id: 'novos', name: 'Chegaram agora' }, { type: 'series', id: 'series', name: 'Séries em alta' }, { type: 'tv', id: 'canais', name: 'Canais' }] });
    else if (/search=/.test(u)) { const q = /search=([^&]*?)(\.json|&|$)/.exec(u)[1].toLowerCase(); j({ metas: pecas.filter((p) => p.name.toLowerCase().includes(q)) }); }
    else if (u.startsWith('/catalog/')) j({ metas: u.startsWith('/catalog/tv/') ? canais : u.startsWith('/catalog/series/') ? series.map(({ videos: _, ...s }) => s) : u.includes('novos') ? [...pecas].reverse() : pecas });
    else if (u.startsWith('/meta/')) j({ meta: [...pecas, ...series].find((p) => p.id === id) ?? canais.find((c) => u.includes(c.id)) ?? {} });
    else if (u.startsWith('/stream/')) j({ streams: [['1080p', 'Dublado'], ['720p', 'Dublado'], ['720p', 'Legendado']].map(([q, a], i) => ({ name: `Teste ${q}`, title: `Filme de teste ${q} ${a}`, url: `http://127.0.0.1:${P.addon}/filme.webm?${i}` })) });
    else if (u.startsWith('/subtitles/')) j({ subtitles: [{ id: 'pt', lang: 'por', url: `http://127.0.0.1:${P.addon}/legenda.srt` }] });
    else if (u === '/mundo/categories/all.json') j(MUNDO);
    else if (u === '/legenda.srt') { res.writeHead(200, { 'Content-Type': 'text/plain' }); res.end(LEGENDA); }
    else if (u === '/filme.webm' && fs.existsSync(filme)) servirFilme(req, res);
    else { res.writeHead(404); res.end('{}'); }
  }).listen(P.addon, '127.0.0.1');
  const tls = { key: fs.readFileSync(path.join(cert, 'l.key')), cert: fs.readFileSync(path.join(cert, 'l.pem')) };
  // Outro site, de onde vêm as capas: a TV também recusa o certificado dele.
  https.createServer(tls, (req, res) => { const m = /^\/(capa|fundo|logo)\/(\d+)\.png/.exec(req.url); if (!m) { res.writeHead(404); res.end(); return; } capasPedidas++; res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'max-age=3600' }); res.end(png(+m[2], ...{ capa: [342, 513], fundo: [1280, 720], logo: [800, 240] }[m[1]])); }).listen(P.capas, '127.0.0.1');
  https.createServer(tls, (req, res) => {
    if (foraDoAr) { req.socket.destroy(); return; }
    const conta = cobranca && /^\/api\/billing([\w/]*)/.exec(req.url);
    if (conta) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(cobrar(conta[1]))); return; }
    if (/youtube/.test(req.headers.host)) { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end(YOUTUBE); return; }
    // Quem confere os trailers é o servidor, na internet: aqui, um filme tem, e o resto não.
    const trailer = /^\/api\/trailers\/\w+\/(\w+)/.exec(req.url)?.[1];
    if (trailer) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ trailers: trailer === pecas[2].id ? [{ id: DETALHES.trailer }] : [] })); return; }
    // Quem conhece os gêneros e os atores também está na internet: aqui, um pedido e uma atriz.
    const buscado = /^\/api\/search\?/.test(req.url) && new URL(req.url, ENDERECO).searchParams.get('q'), entendido = /terror|com Marina Prado/.exec(buscado);
    if (entendido || buscado === 'mar') { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ query: buscado, rows: [], merged: entendido ? pecas.slice(4, 10) : [pecas[5], pecas[9]], pending: 0, understood: entendido ? buscado : '', people: entendido ? [] : [{ id: 7, name: 'Marina Prado', photo: `https://localhost:${P.capas}/capa/7.png` }] })); return; }
    if (req.url.startsWith(`/api/details/movie/${pecas[2].id}`)) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ details: DETALHES })); return; }
    // O que muda no caminho: a página ganha o vídeo falso, e a ficha de um dos filmes, o que o TMDB diria.
    const muda = process.env.WEBKIT && /^\/(\?|$)/.test(req.url) ? (s) => s.replace('<head>', '<head><script src="/video-falso.js"></script>')
      : req.url.startsWith(`/api/meta/movie/${pecas[2].id}`) ? (s) => JSON.stringify({ ...JSON.parse(s), details: DETALHES }) : null;
    if (req.url === '/video-falso.js') { res.writeHead(200, { 'Content-Type': 'text/javascript' }); res.end(fs.readFileSync(path.join(AQUI, 'video-falso.js'))); return; }
    const p = http.request({ host: '127.0.0.1', port: P.api, method: req.method, path: req.url, headers: { ...req.headers, ...(muda ? { 'accept-encoding': 'identity', 'if-none-match': '' } : {}) } }, (r) => {
      if (!muda) { res.writeHead(r.statusCode, r.headers); r.pipe(res); return; }
      let s = '';
      r.setEncoding('utf8').on('data', (b) => { s += b; }).on('end', () => { const { 'content-length': _, ...h } = r.headers; res.writeHead(r.statusCode, h); res.end(muda(s)); });
    });
    p.on('error', () => res.destroy());
    res.on('close', () => p.destroy());
    req.pipe(p);
  }).listen(P.site, '127.0.0.1').on('connection', (s) => { dormir.add(s); s.on('close', () => dormir.delete(s)); });
  const dados = path.join(TV, 'dados');
  const v = spawn(SERVIDOR, { env: { PATH: process.env.PATH, HOME: '/tmp', VISION_ADDR: `127.0.0.1:${P.api}`, VISION_WEB_DIR: SITE, VISION_DATA_DIR: dados, VISION_AUTO_UPDATE: 'false', VISION_TORRENT_ENABLED: 'false', VISION_ALLOW_LOOPBACK: 'true', VISION_SYSTEM_ADDONS: `http://127.0.0.1:${P.addon}/manifest.json,canais-do-mundo`, VISION_WORLD_TV_URL: `http://127.0.0.1:${P.addon}/mundo`, VISION_DEFAULT_ADDONS: `http://127.0.0.1:${P.addon}/manifest.json`, VISION_REGISTRY_SYNC_INTERVAL: '0', VISION_ADDON_CHECK_INTERVAL: '0', VISION_AUTH_RATE_PER_MINUTE: '500', VISION_SUPERADMIN_EMAIL: CONTA.email, VISION_SUPERADMIN_PASSWORD: CONTA.password }, stdio: ['ignore', fs.openSync(path.join(FOTOS, 'servidor.txt'), 'w'), 'inherit'] });
  v.on('exit', (c) => { if (!acabou) { falhas++; console.log(`  FALHOU o servidor do Vision saiu (${c}): há outro na porta ${P.api}?`); } });
  filhos.push(v);
}
const api = async (c, corpo, ficha) => { const r = await fetch(`http://127.0.0.1:${P.api}${c}`, { method: corpo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(ficha ? { authorization: `Bearer ${ficha}` } : {}) }, body: corpo ? JSON.stringify(corpo) : undefined }); return r.status === 204 ? {} : r.json(); };

/* ───── O navegador da TV e o controle remoto ───── */
class Tela {
  async ligar() {
    const perfil = `${TV_DENTRO}/perfil`;
    this.filho = spawn(CHROME[0], [...CHROME.slice(1), '--no-sandbox', `--user-data-dir=${perfil}`, `--remote-debugging-port=${P.cdp}`, '--no-first-run', '--no-default-browser-check', '--disable-gpu', '--test-type', '--autoplay-policy=no-user-gesture-required', '--window-position=0,0', '--window-size=1920,1080', '--kiosk', `--host-resolver-rules=MAP www.youtube-nocookie.com 127.0.0.1:${P.site}`, 'about:blank'], { stdio: ['ignore', 'ignore', fs.openSync(path.join(FOTOS, 'navegador.txt'), 'w')], detached: true });
    filhos.push(this.filho);
    const alvo = await ate(async () => { try { return (await (await fetch(`http://127.0.0.1:${P.cdp}/json`)).json()).find((x) => x.type === 'page' && x.webSocketDebuggerUrl); } catch { return null; } }, 40000);
    if (!alvo) throw new Error('o navegador não abriu');
    this.n = 0; this.espera = new Map(); this.contextos = new Map(); this.erros = [];
    this.ws = new WebSocket(alvo.webSocketDebuggerUrl);
    await new Promise((f, e) => { this.ws.onopen = f; this.ws.onerror = e; });
    this.ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id) { const f = this.espera.get(d.id); this.espera.delete(d.id); f?.(d); return; }
      if (d.method === 'Runtime.executionContextCreated') this.contextos.set(d.params.context.id, d.params.context);
      if (d.method === 'Runtime.executionContextDestroyed') this.contextos.delete(d.params.executionContextId);
      if (d.method === 'Runtime.executionContextsCleared') this.contextos.clear();
      if (d.method === 'Console.messageAdded' && d.params.message.level === 'error') this.erros.push(`${d.params.message.text} ${d.params.message.url ?? ''}:${d.params.message.line ?? ''}`.slice(0, 300));
    };
    await this.manda('Page.enable'); await this.manda('Runtime.enable'); await this.manda('Console.enable');
    const r = await this.manda('Page.addScriptToEvaluateOnLoad', { scriptSource: DA_TV });
    if (r.error) await this.manda('Page.addScriptToEvaluateOnNewDocument', { source: DA_TV });
    if (DIRETO) await this.manda('Emulation.setDeviceMetricsOverride', { width: 1920, height: 1080, deviceScaleFactor: 1, mobile: false });
    this.versao = (await this.manda('Runtime.evaluate', { expression: 'navigator.userAgent', returnByValue: true })).result.result.value;
  }
  manda(method, params = {}) { const id = ++this.n; return new Promise((f) => { this.espera.set(id, f); this.ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (this.espera.delete(id)) f({ error: { message: 'demorou' } }); }, 20000); }); }
  /** Roda na porta de entrada ('file:') ou no Vision: dentro dela ('http:') ou no lugar dela ('https:'), nunca no quadro do trailer. */
  async roda(onde, js) {
    for (const id of [...this.contextos.keys()].reverse()) {
      const c = this.contextos.get(id);
      if (!c || (c.name && !/^(top|http|file)/.test(c.name))) continue;
      const r = await this.manda('Runtime.evaluate', { expression: `(function(){ if (location.protocol !== '${onde}' || /youtube/.test(location.hostname)) return '__outro__'; try { return JSON.stringify({ v: (function(){ ${js} })() }); } catch (e) { return JSON.stringify({ erro: String(e) }); } })()`, contextId: id, returnByValue: true });
      const v = r.result?.result?.value;
      if (typeof v === 'string' && v !== '__outro__') { const o = JSON.parse(v); if (o.erro) throw new Error(o.erro); return o.v; }
    }
    return undefined;
  }
  porta(js) { return this.roda('file:', js); }
  vision(js) { return this.roda(DIRETO ? 'https:' : 'http:', js); }
  abrir(url) { this.contextos.clear(); return this.manda('Page.navigate', { url }); }
  async tecla(...ns) { for (const n of ns) { const c = { windowsVirtualKeyCode: n, nativeVirtualKeyCode: n }; await this.manda('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...c }); await this.manda('Input.dispatchKeyEvent', { type: 'keyUp', ...c }); await espera(450); } }
  async foto(nome) { const r = await this.manda('Page.captureScreenshot', { format: 'png' }); if (r.result?.data) fs.writeFileSync(path.join(FOTOS, `${nome}.png`), Buffer.from(r.result.data, 'base64')); else console.log('  sem foto', nome, r.error?.message); }
}
/** A mesma Tela no motor das LG de 2014 e 2015 (webkit.js). */
class TelaWebkit extends Tela {
  async ligar() {
    this.erros = [];
    fs.writeFileSync(path.join(TV, 'da-tv.js'), DA_TV);
    this.filho = spawn(process.env.WEBKIT, ['--local-to-remote-url-access=true', `--local-storage-path=${path.join(TV, 'guarda')}`, path.join(AQUI, 'webkit.js'), String(P.cdp), path.join(TV, 'da-tv.js')], { env: { ...process.env, OPENSSL_CONF: '/dev/null' }, stdio: ['ignore', 'inherit', 'inherit'] });
    filhos.push(this.filho);
    if (!(await ate(() => this.faz('erros').catch(() => null), 20000))) throw new Error('o navegador não abriu');
    this.versao = 'AppleWebKit/538 (LG de 2014 e 2015)';
  }
  async faz(faz, p = {}) { const r = await (await fetch(`http://127.0.0.1:${P.cdp}/`, { method: 'POST', body: JSON.stringify({ faz, ...p }) })).json(); if (r.erro) throw new Error(r.erro); return r.v; }
  async roda(onde, js) { const v = await this.faz('roda', { onde, js }); if (typeof v !== 'string') return undefined; const o = JSON.parse(v); if (o.erro) throw new Error(o.erro); return o.v; }
  abrir(url) { return this.faz('abrir', { url }); }
  /** Este motor não aceita as teclas da TV pela janela: o toque nasce na página, no que tem o foco. */
  async tecla(...ns) { for (const n of ns) { for (const tipo of ['keydown', 'keyup']) await this.vision(`var e = document.createEvent('Event'); e.initEvent('${tipo}', true, true); e.keyCode = e.which = ${n}; Object.defineProperty(e, 'key', { get: function () { return ({ 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight', 40: 'ArrowDown', 13: 'Enter' })[${n}] || 'Unidentified'; } }); (document.activeElement || document.body).dispatchEvent(e); return 1`); await espera(450); } }
  async foto(nome) { await this.faz('foto', { arquivo: path.resolve(FOTOS, `${nome}.png`) }); this.erros = await this.faz('erros'); }
}
const T = { ESQ: 37, CIMA: 38, DIR: 39, BAIXO: 40, OK: 13, VOLTAR: 461, PLAY: 415, PAUSA: 19, RETROCEDER: 412, NOVE: 57, CANAL_MAIS: 33 };

async function verFilme(tela) {
  await tela.tecla(T.OK);
  const video = () => tela.vision(`var v = document.querySelector('.movie-video'); return v ? { t: v.currentTime, parado: v.paused, fonte: v.currentSrc.replace(/\\?.*/, ''), erro: v.error && v.error.code, larg: v.videoWidth } : null`);
  const v1 = await ate(async () => { const v = await video(); return v && v.t > 3 ? v : null; }, 25000);
  confere('o filme toca', v1 && v1.larg === 1280 && v1.fonte.startsWith(DIRETO ? ENDERECO : 'http://127.0.0.1:17917/'), v1 ?? await video());
  await tela.foto('lg-06-filme');
  await tela.tecla(T.BAIXO); await examinar(tela, 'player');
  const fecharPainel = async () => { for (let i = 0; i < 4 && await tela.vision(`return !!document.querySelector('.pa-painel, .pv-sugestoes')`); i++) { await tela.tecla(T.VOLTAR); await espera(500); } };
  const abrirPainel = async (botao, dentro) => {
    const abriu = await tocar(tela, '.tvp-botao', botao); await espera(500);
    return confere(`existe: ${botao}${dentro ? ` › ${dentro}` : ''}`, abriu && (!dentro || await tocar(tela, '.pa-bloco, .pa-linha, .pa-opcao', dentro)));
  };
  await abrirPainel('Legendas', 'Português'); await espera(500); await examinar(tela, 'player-legendas'); await fecharPainel();
  // A legenda é o Vision que desenha: a do navegador não aparece em toda LG.
  const fala = () => tela.vision(`var v = document.querySelector('.movie-video'), l = document.querySelector('.tvp-legenda'), n = Math.floor(v.currentTime / 2); return { t: v.currentTime, texto: l && l.textContent, certa: !!l && l.textContent === 'Fala ' + n + ' da legenda, & elacontinua na segunda linha' && !!l.querySelector('em') }`);
  confere('a legenda aparece, na hora certa', await ate(async () => (await fala())?.certa, 10000), await fala());
  await tela.vision(`document.querySelector('.movie-video').currentTime = 60; return 1`); await espera(1500);
  confere('e acompanha quem pula para outro ponto', await ate(async () => { const f = await fala(); return f?.certa && f.t > 60; }, 15000), await fala());
  await examinar(tela, 'player-legenda');
  for (const [botao, dentro, nome] of [['Áudio', '', 'audio'], ['Ajustes', '', 'ajustes'], ['Ajustes', 'Qualidade', 'qualidade'], ['Ajustes', 'Servidor', 'servidor'], ['Ajustes', 'Timer', 'timer'], ['Ajustes', 'Reprodução', 'reproducao'], ['Ajustes', 'Aparência', 'aparencia'], ['Mais títulos', '', 'sugestoes']]) {
    await abrirPainel(botao, dentro);
    await examinar(tela, `player-${nome}`);
    if (nome === 'reproducao') await asProporcoes(tela);
    await fecharPainel();
  }
  await abrirPainel('Legendas', 'Desligadas'); await fecharPainel();
  confere('desligar tira a legenda da tela', await ate(async () => (await fala()).texto === null, 3000), await fala());
  if (!DIRETO) {
    const antes = luna.vezes, pid = luna.filho?.pid;
    luna.filho?.kill('SIGKILL');
    await espera(500);
    const voltou = await ate(() => luna.vezes > antes && !!luna.conexao, 45000);
    confere('o serviço caiu e a porta de entrada ligou de novo', voltou && luna.filho.pid !== pid, luna.registro.slice(-6));
  }
  const m1 = (await video())?.t ?? 0;
  const v2 = await ate(async () => { const v = await video(); return v && v.t > m1 + 12 && v.t > 32 ? v : null; }, 60000);
  confere('o filme seguiu', !!v2, [m1, await video()]);
  // Pular para a frente: outro pedaço do arquivo, pela ponte nova.
  await tela.vision(`document.querySelector('.movie-video').currentTime = 120; return 1`);
  confere('pular para a frente', await ate(async () => ((await video())?.t ?? 0) > 123, 30000), await video());
  await tela.foto('lg-07-depois');
  // A barra de tempo: a seta para o filme e mostra a imagem de cada ponto; OK continua dali. O vídeo falso (2014) não tem imagem: só o tempo.
  await ate(() => tela.vision(`return !document.querySelector('.tvp.visivel')`), 9000);
  const p1 = (await video())?.t ?? 0;
  let caixa = null;
  for (let i = 0; i < 8 && !caixa; i++) {
    await tela.tecla(i % 2 ? T.DIR : T.ESQ);
    caixa = await ate(() => tela.vision(`var e = document.querySelector('.tvp-previa'), i = e && e.querySelector('img'); return e && (${!!process.env.WEBKIT} || (i && i.naturalWidth)) ? { larg: i ? i.naturalWidth : 0, tempo: e.querySelector('b').textContent, parado: document.querySelector('.movie-video').paused } : null`), 900);
  }
  confere(`a seta abre a caixinha com ${process.env.WEBKIT ? 'o tempo' : 'a imagem'} do ponto, e o filme espera`, !!caixa && caixa.larg === (process.env.WEBKIT ? 0 : 448) && /^\d+:\d\d/.test(caixa.tempo) && caixa.parado, caixa ?? await video());
  await tela.tecla(T.ESQ); await tela.foto('lg-07-previa'); await tela.tecla(T.ESQ, T.OK);
  confere('e OK continua dali', await ate(async () => { const v = await video(); return v && !v.parado && v.t < p1 && !(await tela.vision(`return !!document.querySelector('.tvp-previa')`)); }, 8000), [p1, await video()]);
  await tela.tecla(T.PAUSA); await espera(400);
  const pausou = (await video())?.parado;
  await tela.tecla(T.PLAY); await espera(400);
  const seguiu = (await video())?.parado === false, t1 = (await video())?.t ?? 0;
  await tela.tecla(T.RETROCEDER);
  const recuou = await ate(async () => ((await video())?.t ?? 999) < t1, 5000);
  confere('as teclas de vídeo do controle (pausa, play, voltar)', pausou && seguiu && recuou, [pausou, seguiu, t1, await video()]);
  await tela.tecla(T.VOLTAR); await espera(800);
  if (await video()) { await tela.tecla(T.VOLTAR); await espera(1500); }
  confere('Voltar sai do filme', !(await video()));
  await tela.foto('lg-08-saiu-do-filme');
}

/** Cada proporção muda mesmo o vídeo. Quem não sabe fazer (LG de 2014 e 2015) nem oferece. */
async function asProporcoes(tela) {
  // Em dezenas: o Chromium 38 arredonda 1440 para 1439.
  const caixa = () => tela.vision(`var v = document.querySelector('.movie-video'), g = getComputedStyle(v), r = v.getBoundingClientRect(); return [r.left, r.width, r.height].map(function (n) { return Math.round(n / 10) * 10; }).join(' ') + ' ' + g.objectFit`), escolher = (nome) => tocar(tela, '.pa-segmentos button', nome);
  if (!(await tela.vision(`return 'objectFit' in document.documentElement.style`))) { confere('a proporção do vídeo não é oferecida', !(await escolher('Esticar'))); return; }
  for (const [nome, certa] of [['Zoom', '0 1920 1080 cover'], ['Esticar', '0 1920 1080 fill'], ['16:9', '0 1920 1080 fill'], ['4:3', '240 1440 1080 fill'], ['Ajustar', '0 1920 1080 contain']]) {
    const ha = await escolher(nome); await espera(300);
    confere(`a proporção ${nome}`, ha && (await caixa()) === certa, await caixa());
  }
}

/* ───── Todas as telas ───── */
/** O que se vê na tela: ícones e capas sem tamanho, imagem esticada, botões apertados, texto para fora ou fora do meio do botão. */
const EXAME = `
  function some(e) { for (; e && e.nodeType === 1; e = e.parentNode) { var g = getComputedStyle(e); if (g.display === 'none' || g.visibility === 'hidden' || +g.opacity < 0.05) return true; } return false; }
  function nome(e) { var c = e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className; return e.tagName.toLowerCase() + (c ? '.' + String(c).split(' ')[0] : ''); }
  function caminho(e) { return nome(e.parentNode.parentNode) + ' > ' + nome(e.parentNode) + ' > ' + nome(e); }
  var ruins = [], medidas = [], i, e, r, l;
  l = document.querySelectorAll('svg, img');
  for (i = 0; i < l.length; i++) {
    e = l[i]; r = e.getBoundingClientRect();
    if (some(e) || r.top >= 1080 || r.left >= 1920 || r.bottom <= 0 || r.right <= 0) continue;
    medidas.push([caminho(e), Math.round(r.width), Math.round(r.height)]);
    if (r.width < 4 || r.height < 4 || (e.tagName !== 'IMG' && r.width > (/varal-tv/.test(caminho(e)) ? 1920 : 700))) ruins.push('sem tamanho: ' + caminho(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
    g = getComputedStyle(e);
    if (!e.naturalWidth || (g.objectFit || 'fill') !== 'fill') continue;
    var larg = e.clientWidth - parseFloat(g.paddingLeft) - parseFloat(g.paddingRight), alt = e.clientHeight - parseFloat(g.paddingTop) - parseFloat(g.paddingBottom);
    if (Math.abs(larg / alt * e.naturalHeight / e.naturalWidth - 1) > 0.05) ruins.push('esticada: ' + caminho(e) + ' ' + Math.round(larg) + 'x' + Math.round(alt) + ' de ' + e.naturalWidth + 'x' + e.naturalHeight);
  }
  l = document.querySelectorAll('button, a[href], input');
  for (i = 0; i < l.length; i++) {
    e = l[i]; r = e.getBoundingClientRect();
    if (some(e) || r.top >= 1080 || r.left >= 1920 || r.bottom <= 0 || r.right <= 0) continue;
    if (r.width < 24 || r.height < 24) ruins.push('apertado: ' + caminho(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height));
  }
  l = document.querySelectorAll('button');
  for (i = 0; i < l.length; i++) {
    e = l[i]; r = e.getBoundingClientRect();
    if (some(e) || !r.width || !e.firstChild || r.top >= 1080 || r.left >= 1920 || r.bottom <= 0 || r.right <= 0) continue;
    var g = getComputedStyle(e), faixa = document.createRange(), flex = /flex/.test(g.display), vertical = flex && /column/.test(g.flexDirection || g.webkitFlexDirection);
    faixa.selectNodeContents(e);
    if (/monte-tv/.test(e.lastChild.className)) faixa.setEndBefore(e.lastChild); // a neve em cima do botão
    var c = faixa.getBoundingClientRect(), ao = /center/.test(g.justifyContent || g.webkitJustifyContent), cruz = /center/.test(g.alignItems || g.webkitAlignItems);
    var lado = (flex ? (vertical ? cruz : ao) : g.textAlign === 'center') && Math.round(((c.left - r.left - parseFloat(g.paddingLeft)) - (r.right - c.right - parseFloat(g.paddingRight))) / 2);
    var alto = flex && (vertical ? ao : cruz) && Math.round(((c.top - r.top - parseFloat(g.paddingTop)) - (r.bottom - c.bottom - parseFloat(g.paddingBottom))) / 2);
    if (Math.abs(lado) > 5 || Math.abs(alto) > 5) ruins.push('fora do meio: ' + caminho(e) + ' "' + e.textContent.slice(0, 20) + '" ' + (lado || 0) + ',' + (alto || 0));
  }
  var escrito = [], anda = document.createTreeWalker(document.body, 4, null, false), t;
  while ((t = anda.nextNode())) {
    e = t.parentNode;
    if (!/\\S/.test(t.nodeValue) || /^(SCRIPT|STYLE)$/.test(e.tagName) || some(e)) continue;
    faixa = document.createRange(); faixa.selectNodeContents(t); r = faixa.getBoundingClientRect();
    if (r.width < 1 || r.top >= 1080 || r.left >= 1920 || r.bottom <= 0 || r.right <= 0) continue;
    g = getComputedStyle(e);
    for (i = e; i && i.tagName !== 'BUTTON' && getComputedStyle(i).overflow === 'visible'; ) i = i.parentElement;
    if (i && i.tagName === 'BUTTON') { l = i.getBoundingClientRect(); if (r.left < l.left - 4 || r.right > l.right + 4) ruins.push('texto para fora: ' + caminho(i) + ' "' + t.nodeValue.slice(0, 20) + '" ' + Math.round(r.width) + ' em ' + Math.round(l.width)); }
    escrito.push([t.nodeValue.replace(/\\s+/g, ' ').slice(0, 40), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), g.color, g.fontSize]);
  }
  var fundos = [];
  l = document.body.getElementsByTagName('*');
  for (i = 0; i < l.length && fundos.length < 400; i++) {
    e = l[i]; g = getComputedStyle(e);
    if (/transparent|rgba\\(.*, 0\\)$/.test(g.backgroundColor) && !/dpad-focused/.test(String(e.className))) continue;
    r = e.getBoundingClientRect();
    if (r.width < 2 || r.height < 2 || r.top >= 1080 || r.left >= 1920 || r.bottom <= 0 || r.right <= 0 || some(e)) continue;
    fundos.push([caminho(e), Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), g.backgroundColor, /dpad-focused/.test(String(e.className)) ? g.outlineWidth + ' ' + g.outlineStyle + ' ' + g.outlineColor : '']);
  }
  return { ruins: ruins.slice(0, 12), medidas: medidas, escrito: escrito, fundos: fundos, texto: document.body.innerText.replace(/\\s+/g, ' ').length };`;

/*
 * As folhas que o build marca como "a TV não usa" (SO_DO_SITE, frontend/vite/cssLegado.ts) chegam nas TVs
 * antigas sem conserto nenhum. Aqui, com um navegador de hoje, cada tela diz se usa alguma regra delas que
 * precisaria de conserto. Uma por linha: [folha, @media de fora, seletor, o que a TV antiga não entende].
 */
const FONTES = path.join(AQUI, '../../../frontend');
const NOVIDADE = /(^|[;{\s])((gap|column-gap|row-gap|aspect-ratio|inset(-[a-z]+)?|place-[a-z]+)\s*:|display:\s*(inline-)?grid\b)[^;]*|[\w-]+:[^;]*\b(var|clamp|min|max|env|color-mix)\([^;]*|[\w-]+:[^;]*\d(dvh|svh|lvh|cqw|cqh)\b[^;]*/g;
const soDoSite = !DIRETO ? [] : (() => {
  const re = new RegExp(/SO_DO_SITE = \/(.+)\/;/.exec(fs.readFileSync(path.join(FONTES, 'vite/cssLegado.ts'), 'utf8'))[1]), sai = [];
  for (const f of fs.readdirSync(path.join(FONTES, 'src'), { recursive: true })) {
    const p = '/' + String(f).replace(/\\/g, '/');
    if (!p.endsWith('.css') || !re.test(p)) continue;
    const css = fs.readFileSync(path.join(FONTES, 'src', p), 'utf8').replace(/\/\*[^]*?\*\//g, ''), dentro = [];
    for (const m of css.matchAll(/([^{};]*)([{}])|;/g)) {
      if (m[2] === '}') { dentro.pop(); continue; }
      if (m[2] !== '{') continue;
      const cabeca = m[1].trim();
      dentro.push(cabeca);
      if (cabeca[0] === '@' || dentro.some((d) => /^@(-webkit-)?(keyframes|font-face|property)/.test(d))) continue;
      const nova = css.slice(m.index + m[0].length).split('}')[0].match(NOVIDADE);
      const media = dentro.filter((d) => /^@media/.test(d)).map((d) => d.slice(6).trim());
      if (nova) for (const x of cabeca.split(/,(?![^(]*\))/)) sai.push([p, media, x.trim().replace(/::[\w-]+(\([^)]*\))?/g, ''), nova.map((n) => n.trim()).join('; ')]);
    }
  }
  return sai;
})();
/** Uma regra da TV (.modo-tv) já dá outro valor a tudo o que a regra do site tem de novo? */
const DA_FOLHA_DA_TV = `function (el, novas) {
  var falta = novas.split('; ').map(function (d) { return d.split(':')[0].trim(); }).filter(function (n) { return !/^place-/.test(n); }).map(function (n) { return n === 'gap' ? 'column-gap' : n === 'inset' ? 'top' : n === 'background' ? 'background-image' : n; });
  function ver(regras) { [].forEach.call(regras, function (r) {
    if (r.cssRules && r.cssRules.length && !r.selectorText) return ver(r.cssRules);
    if (!r.selectorText || r.selectorText.indexOf('.modo-tv') < 0 || !el.matches(r.selectorText)) return;
    falta = falta.filter(function (n) { return !r.style.getPropertyValue(n); });
  }); }
  [].forEach.call(document.styleSheets, function (f) { try { ver(f.cssRules); } catch (x) { /* de outro site */ } });
  return !falta.length;
}`;
const usadasDoSite = new Map();

const vistas = {};
async function examinar(tela, nome) {
  await espera(900);
  if (DIRETO) for (const x of await tela.vision(`var l = ${JSON.stringify(soDoSite)}, daTv = ${DA_FOLHA_DA_TV}, sai = [];
    l.forEach(function (r) {
      if (!r[1].every(function (m) { return matchMedia(m).matches; })) return;
      var es; try { es = document.querySelectorAll(r[2]); } catch (x) { return; }
      for (var j = 0; j < es.length; j++) if (es[j].getClientRects().length && es[j].tagName !== 'HTML' && !daTv(es[j], r[3])) { sai.push(r[0] + ' ' + r[2] + ' { ' + r[3] + ' }'); break; }
    });
    return sai;`) ?? []) usadasDoSite.set(x, [...(usadasDoSite.get(x) ?? []), nome]);
  const r = vistas[nome] = await tela.vision(EXAME);
  await tela.foto(`tela-${nome}`);
  confere(`${nome}: ${r?.medidas.length ?? 0} ícones e capas`, r && !r.ruins.length && r.texto > 20, r?.ruins);
}

/** Clica no botão que tem este texto. */
const tocar = (tela, seletor, texto) => tela.vision(`var l = document.querySelectorAll('${seletor}'), i; for (i = 0; i < l.length; i++) if (l[i].textContent.indexOf('${texto}') >= 0) { l[i].focus(); l[i].click(); return 1; } return 0`);

async function todasAsTelas(tela) {
  const olhar = (nome) => examinar(tela, nome), ir = async (rota) => { await tela.vision(`location.hash = '#${rota}'; return 1`); await espera(1300); };
  const existe = async (nome, seletor, texto) => confere(`existe: ${nome}`, await tocar(tela, seletor, texto));
  const clicar = (seletor) => tela.vision(`var b = document.querySelector('${seletor}'); if (b) { b.focus(); b.click(); } return !!b`), parar = (seletor) => tela.vision(`var b = document.querySelector('${seletor}'); if (b) b.focus(); return !!b`);

  await ir('/'); await olhar('inicio');
  confere('pôr na Minha lista', await clicar('.tv-heroi .redondo')); await espera(600);
  if (await parar('.tvc-servico')) { // a lista dos streamings vem da internet
    await olhar('inicio-streaming');
    await clicar('.tvc-servico'); await espera(4000); await olhar('streaming');
  } else console.log('  sem internet: a tela de um streaming ficou de fora');

  // Na ponta esquerda de qualquer fileira, a seta abre o menu (os botões do destaque ficam escondidos embaixo dela), e a volta cai no mesmo cartão.
  await ir('/'); await parar('.tv-heroi .tv-vitrine-acoes button');
  const lugar = () => tela.vision(`var e = document.activeElement, f = e.closest('.tv-fileira'); return { menu: !!e.closest('.menu-tv'), fila: f ? f.getAttribute('aria-label') || '-' : '', nome: e.getAttribute('aria-label') || e.textContent, coluna: +e.getAttribute('data-c') || 0 }`), daPonta = [];
  for (let l = 0; l < 6; l++) {
    await tela.tecla(T.BAIXO); await espera(400);
    let antes = await lugar();
    if (!antes.fila || daPonta.some((x) => x.fila === antes.fila)) break;
    for (; antes.coluna > 0; antes = await lugar()) await tela.tecla(T.ESQ); // a fileira lembra onde estava: vai até a ponta dela
    await tela.tecla(T.ESQ); const abriu = await ate(async () => (await lugar()).menu, 2000);
    await tela.tecla(T.DIR); await ate(async () => !(await lugar()).menu, 2000); const volta = await lugar();
    daPonta.push({ fila: antes.fila, abriu, volta: volta.fila === antes.fila && volta.nome === antes.nome });
  }
  confere(`na ponta de ${daPonta.length} fileiras, a esquerda abre o menu e a direita volta ao cartão`, daPonta.length > 2 && daPonta.every((x) => x.abriu && x.volta), daPonta);
  await tela.tecla(T.ESQ); await espera(400); await olhar('menu');
  confere('o menu não tem a marca, e os botões são grandes', await tela.vision(`var b = document.querySelector('.menu-tv .menu-tv-item'); return !document.querySelector('.menu-tv .marca-vision') && b.getBoundingClientRect().height >= 90`)); await tela.tecla(T.DIR);

  await ir('/discover/movie'); await olhar('filmes');
  await existe('Surpreenda-me', '.tv-botao', 'Surpreenda-me'); await espera(4500); await olhar('sorteio');
  const sorteio = await tela.vision(`var j = document.querySelector('.sorteio-janela').getBoundingClientRect(), s = document.querySelector('.sorteada'), c = s.getBoundingClientRect(), i = s.querySelector('img'), f = document.activeElement; return { fora: Math.round((c.left + c.right - j.left - j.right) / 2), capa: i.naturalWidth, foco: f.textContent.trim() }`);
  confere('o sorteio para com a capa no meio e o foco em Assistir', sorteio && Math.abs(sorteio.fora) < 4 && sorteio.capa > 0 && sorteio.foco === 'Assistir', sorteio);
  await tela.tecla(T.VOLTAR); await espera(500);
  confere('Voltar fecha o sorteio', await tela.vision(`return !document.querySelector('.sorteio') && location.hash.indexOf('/discover') === 1`));
  await existe('o gênero Drama', '.tvc-genero', 'Drama'); await espera(1500); await olhar('genero');

  // Abrir um título e voltar deixa a pessoa no mesmo cartão: na grade e no fim de uma fileira.
  const onde = () => tela.vision(`var e = document.activeElement, r = e.getBoundingClientRect(); return { nome: e.classList.contains('tvc') ? e.getAttribute('aria-label') || e.textContent : '', aVista: r.left >= 0 && r.right <= 1925 && r.top >= 0 && r.top < 1000 }`);
  // Uma tela vira a outra (tv/Palco.tsx): a de antes sai de vez, e a que fica embaixo da ficha volta inteira e no lugar.
  const palco = () => tela.vision(`var t = document.querySelectorAll('.tela-raiz'), e = getComputedStyle(t[0].querySelector('.tv-fileiras') || t[0]), i = getComputedStyle(t[0].querySelector('.tv-fundo') || t[0]), m = function (x) { return (x.transform || x.webkitTransform || 'none').replace(/^matrix\\(1, 0, 0, 1, 0, 0\\)$/, 'none'); };
    return { telas: t.length, sobras: document.querySelectorAll('.tela-raiz.sai, .tv-adeus').length, escondida: getComputedStyle(t[0]).visibility === 'hidden', opaca: +e.opacity, mexida: m(e) + ' ' + m(i), menu: getComputedStyle(document.querySelector('.menu-tv')).visibility }`);
  const inteira = (p) => p.telas === 1 && !p.sobras && !p.escondida && p.opaca === 1 && p.mexida === 'none none' && p.menu === 'visible';
  const abreEVolta = async (nome) => {
    const antes = await onde();
    await tela.tecla(T.OK); const abriu = await ate(() => tela.vision(`return !!document.querySelector('.tvf-botoes')`), 15000); await espera(900);
    const embaixo = await palco();
    await tela.tecla(T.VOLTAR); await ate(() => tela.vision(`return !document.querySelector('.tvf-botoes')`), 8000); await espera(900);
    const depois = await onde(); confere(`${nome}: abrir e voltar fica no mesmo título`, !!antes.nome && abriu && depois.aVista && depois.nome === antes.nome, [antes, abriu, depois]);
    const volta = await palco(); confere(`${nome}: a tela de baixo espera escondida e volta inteira`, embaixo.escondida && embaixo.menu === 'hidden' && inteira(volta), [embaixo, volta]);
  };
  for (let i = 0; i < 6 && !(await onde()).nome; i++) { await tela.tecla(T.BAIXO); await espera(250); }
  await tela.tecla(T.DIR); await tela.tecla(T.DIR); await espera(300); await abreEVolta('grade');
  // Uma fileira de títulos: o OK toca no "Continuar assistindo", e nos serviços e gêneros abre um catálogo.
  await ir('/'); await parar('.tv-heroi .tv-vitrine-acoes button');
  const longe = () => tela.vision(`var e = document.activeElement; return e.getAttribute('data-c') === '7' && !/tvc-(servico|genero)/.test(e.className)`);
  for (let l = 0; l < 5 && !(await longe()); l++) { await tela.tecla(T.BAIXO); await espera(400); for (let i = 0; i < 7; i++) { await tela.tecla(T.DIR); await espera(120); } }
  await espera(500); await abreEVolta('fileira');

  // Pelo menu, o foco já cai na tela nova, mesmo com a de antes ainda saindo.
  await tela.tecla(T.VOLTAR); for (let i = 0; i < 9 && !(await lugar()).menu; i++) { await tela.tecla(T.ESQ); await espera(200); }
  await tela.tecla(T.BAIXO); await tela.tecla(T.OK); const caiu = await ate(() => tela.vision(`var e = document.activeElement, t = e.closest('.tela-raiz'); return !!t && !/ sai( |$)/.test(t.className) && location.hash.indexOf('discover') > 0`), 6000);
  await espera(900); const trocada = await palco(); confere('pelo menu, o foco cai na tela nova e a de antes sai', caiu && inteira(trocada), [caiu, trocada]);

  await ir('/discover/series'); await olhar('series');
  await ir('/library'); await olhar('lista');

  await ir('/tv'); await olhar('canais');
  await tela.vision(`var c = document.querySelector('.tvv-canal'), e = document.createEvent('Event'); e.initEvent('tv:segurar', true, true); c.dispatchEvent(e); return 1`);
  confere('segurar o OK guarda o canal', await ate(() => tela.vision(`return /favoritos/.test((document.querySelector('.tv-aviso') || {}).textContent) && !!document.querySelector('.tvv-estrela')`), 3000)); await olhar('canais-favorito');
  await clicar('.tvv-canal'); await espera(2500); await olhar('canal');
  await tela.tecla(T.DIR); await olhar('canal-opcoes');
  await tela.tecla(T.NOVE); await olhar('canal-numero');
  confere('um número sem canal avisa', await ate(() => tela.vision(`return /Não existe o canal 9/.test((document.querySelector('.tv-aviso') || {}).textContent)`), 3000));
  const canal = () => tela.vision(`return document.querySelector('.tvv-faixa-texto p').textContent`), eraNo = await canal();
  await tela.tecla(T.CANAL_MAIS);
  confere('o botão de canal do controle troca de canal', await ate(async () => (await canal()) !== eraNo, 3000), eraNo);

  // Países: escolher um, ver os canais dele, voltar, e um que transmite pelo YouTube (só onde ele toca).
  await ir('/library'); await ir('/tv'); await ate(() => parar('.tvv-cat[aria-pressed]'), 6000);
  const pilulas = await tela.vision(`return Array.prototype.map.call(document.querySelectorAll('.tvv-cat'), function (b) { return b.textContent; })`);
  await tela.vision(`document.querySelectorAll('.tvv-cat')[${pilulas.indexOf('Países')}].focus(); return 1`);
  confere('TV ao vivo: a lista de países', await ate(() => tela.vision(`return document.querySelectorAll('.tvv-paises .tvv-canal').length === 12`), 5000), pilulas); await espera(300); await olhar('paises');
  await tela.vision(`var i = window.bandeira = new Image(); i.src = /url\\("?([^")]+)/.exec(getComputedStyle(document.querySelector('.tvv-paises .bandeira-pais')).backgroundImage)[1]; return 1`);
  confere('as bandeiras abrem nesta TV', await ate(() => tela.vision(`return window.bandeira.naturalWidth > 0`), 5000));
  const focoTv = () => tela.vision(`return (document.querySelector('.dpad-focused') || {}).textContent`);
  await tela.tecla(T.DIR); await tela.tecla(T.BAIXO); await tela.tecla(T.DIR); const pais = await focoTv(); confere('as setas andam pelos países', /^Canadá/.test(pais), pais);
  await tela.tecla(T.OK); confere('os canais do país, com o foco no primeiro', await ate(async () => /Channel 40/.test(await focoTv()), 6000), await focoTv()); await espera(300); await olhar('pais');
  await tela.tecla(T.VOLTAR); confere('o Voltar traz os países de novo, no mesmo', await ate(async () => (await focoTv()) === pais, 4000), await focoTv());
  await tela.tecla(T.CIMA); await tela.tecla(T.ESQ); await tela.tecla(T.OK); await ate(async () => /Canal de Portugal/.test(await focoTv()), 6000);
  const deLa = await tela.vision(`return document.querySelectorAll('.tvv-lista .tvv-canal').length`), semYoutube = await tela.vision(`return !('includes' in Array.prototype) || !window.queueMicrotask`);
  confere('o canal do YouTube só aparece onde ele toca', deLa === 5 || deLa === 6, [deLa, semYoutube]);
  await tela.tecla(T.OK); confere('o canal de outro país toca', await ate(() => tela.vision(`var v = document.querySelector('.tvo-video'); return !!v && v.currentTime > 0.2 && !document.querySelector('.tvv')`), 12000)); await olhar('pais-canal');

  await ir('/detail/movie/tt9990012'); await olhar('ficha');
  confere('o elenco tem foto', await parar('.tvf-pessoa') && await ate(() => tela.vision(`var f = document.querySelector('.tvf-foto img'); return !!f && f.naturalWidth > 0`), 8000)); await olhar('ficha-elenco');
  const vazio = await tela.vision(`var b = document.querySelector('.tvf-elenco').getBoundingClientRect(), f = document.activeElement.getBoundingClientRect(); return { embaixo: Math.round(1080 - b.bottom), inteiro: f.top >= 0 && f.bottom <= 1080 }`);
  confere('no elenco, a tela vai até o fim, sem um vazio embaixo', vazio && vazio.inteiro && vazio.embaixo >= 0 && vazio.embaixo < 110, vazio);
  // O trailer é do YouTube. Onde o player dele toca, passa na própria ficha; nas TVs antigas, as cenas do filme, e o botão abre o app do YouTube da TV; sem o app, o celular.
  const naFicha = () => tela.vision(`var f = document.querySelector('.tv-ficha'), c = f ? f.className : '', pe = document.querySelector('.tv-trailer-pe'), t = pe && /^(\\d+):(\\d+)/.exec(pe.textContent), cena = document.querySelector('.tvf-imagem .nova-cena');
    return { visto: /com-trailer/.test(c), limpa: /so-trailer/.test(c), cheio: !!document.querySelector('.tv-trailer'), youtube: !!document.querySelector('.tvf-video iframe'), pausado: !!pe && /OK continua/.test(pe.textContent), t: t ? 60 * t[1] + +t[2] : -1, cena: !!cena && cena.naturalWidth > 0, celular: !!document.querySelector('.tv-trailer-celular .tv-entrar-qr svg') }`);
  const trailer = async (nome, serve, ms = 8000) => { let f; const sim = await ate(async () => serve(f = await naFicha()), ms); return confere(nome, sim, f); };
  await parar('.tvf-botoes button');
  if (DIRETO) {
    await trailer('o trailer começa sozinho atrás da ficha', (f) => f.youtube && f.visto, 12000); await olhar('ficha-trailer');
    await trailer('sem ninguém mexer no controle, o texto sai da frente', (f) => f.limpa, 9000); await espera(900); await tela.foto('tela-ficha-so-trailer');
    await tela.tecla(T.DIR); await trailer('uma tecla traz o texto de volta', (f) => !f.limpa && f.visto, 3000);
    await tela.tecla(T.BAIXO); await trailer('descendo a ficha, ele para', (f) => f.youtube && !f.visto, 3000);
    await tela.tecla(T.CIMA); await trailer('subindo, ele continua', (f) => f.visto, 4000);
    await existe('Trailer', '.tv-botao', 'Trailer'); await trailer('o botão Trailer mostra só ele, desde o começo', (f) => f.cheio && f.youtube && f.t >= 0 && f.t < 4, 5000); await espera(600); await tela.foto('tela-trailer');
    await tela.tecla(T.OK); await trailer('OK pausa', (f) => f.cheio && f.pausado, 3000); await tela.tecla(T.OK); await trailer('OK continua', (f) => f.cheio && !f.pausado, 4000);
    const tempoDele = (await naFicha()).t; await tela.tecla(T.DIR); await trailer('a seta anda 10 segundos', (f) => f.t > tempoDele + 8, 5000);
    await tela.tecla(T.VOLTAR); await trailer('Voltar fecha o trailer e fica na ficha', (f) => !f.cheio && !f.youtube, 4000);
    confere('e a ficha volta com o texto', await ate(() => tela.vision(`var s = document.querySelector('.tvf-sinopse'); return !!s && getComputedStyle(s).opacity === '1' && /Trailer/.test(document.activeElement.textContent)`), 3000));
    // De novo, agora como numa TV que já tentou o player do YouTube e viu que ele não toca.
    await ir('/'); await tela.vision(`localStorage.setItem('vision.youtube', 'nao ' + Date.now()); location.reload(); return 1`); await espera(1500); await ate(() => tela.vision(`return !!document.querySelector('.tv-heroi')`), 20000);
    await tela.vision('window.DE_2020 = 1; return 1'); await ir('/detail/movie/tt9990012'); await ate(() => tela.vision(`return !!document.querySelector('.tvf-botoes')`), 8000);
  }
  await trailer('onde o player do YouTube não toca, as cenas do filme se revezam no fundo', (f) => f.cena && !f.youtube, 40000); await espera(1500); await olhar('ficha-cenas');
  await existe('Trailer', '.tv-botao', 'Trailer');
  confere('navegador antigo: o trailer abre no app do YouTube da TV', await ate(() => luna.registro.includes(`abre youtube.leanback.v4 v=${DETALHES.trailer}`), 6000), luna.registro.slice(-3));
  await trailer('e a ficha continua ali', (f) => !f.cheio && !f.celular, 3000);
  luna.semYoutube = true;
  await existe('Trailer', '.tv-botao', 'Trailer'); await trailer('TV sem esse app: o QR Code do trailer', (f) => f.celular); await olhar('trailer-celular');
  await tela.tecla(T.VOLTAR); await trailer('Voltar fecha o QR Code', (f) => !f.celular, 3000);
  confere('a ficha oferece áudio e qualidade', await parar('.tvf-fontes button')); await olhar('ficha-fontes');

  await ir('/detail/series/tt9990110'); await olhar('serie');
  confere('a série tem os episódios', await parar('.tvf-ep')); await olhar('serie-episodios');
  await tela.vision(`window.dispatchEvent(new Event('offline')); return 1`); await olhar('sem-internet');
  await tela.vision(`window.dispatchEvent(new Event('online')); return 1`);

  await ir('/search');
  const frases = () => tela.vision(`var l = document.querySelectorAll('.tv-frase'), o = [], i; for (i = 0; i < l.length; i++) o.push(l[i].textContent.trim()); return o`);
  confere('sem nada digitado, a busca dá ideias', await ate(async () => (await frases()).length === 5, 6000), await frases()); await olhar('busca');
  // As setas andam de letra em letra; só na ponta da linha a da direita vai para os resultados.
  const naBusca = () => tela.vision(`var e = document.activeElement; return e.closest('.tv-busca-resultados') ? 'resultados' : e.textContent.trim()`), letras = [];
  await parar('.tv-teclado button');
  for (const t of [T.DIR, T.DIR, T.ESQ, T.BAIXO, T.DIR]) { await tela.tecla(t); await espera(200); letras.push(await naBusca()); }
  for (let i = 0; i < 6 && letras[letras.length - 1] !== 'resultados'; i++) { await tela.tecla(T.DIR); await espera(200); letras.push(await naBusca()); }
  confere('no teclado da busca, a seta anda de letra em letra', letras.slice(0, 5).join('') === 'bcbhi' && letras[letras.length - 1] === 'resultados' && letras.length < 11, letras);
  // Uma frase pronta ou um ator levam direto aos títulos, com o título dizendo o que foi entendido; a seta volta ao teclado.
  const digitar = async (texto) => { for (let i = 0; i < 6 && await tela.vision(`return !!document.querySelector('.tv-busca-campo input').value`); i++) { await tocar(tela, '.tv-teclado button', 'Limpar'); await espera(400); } for (const letra of texto) await tocar(tela, '.tv-teclado button', letra); };
  for (const [texto, frase, titulo, foto] of [['terr', 'terror', 'terror', 'busca-frases'], ['mar', 'Marina Prado', 'Filmes e séries com Marina Prado', 'busca-pessoas']]) {
    await digitar(texto);
    confere(`"${texto}" oferece ${frase}`, await ate(async () => (await frases()).some((f) => f.includes(frase)), 8000), await frases()); await olhar(foto);
    await tocar(tela, '.tv-frase', frase);
    const deu = await ate(() => tela.vision(`var e = document.activeElement, h = document.querySelector('.tv-busca-resultados h2'); return !!e.closest('.tv-busca-resultados') && /Jardineiro/.test(e.textContent) && !!h && h.textContent.indexOf('${titulo}') >= 0`), 8000);
    await tela.tecla(T.ESQ); await espera(300);
    confere(`${frase} leva aos títulos`, deu && await tela.vision(`return !!document.activeElement.closest('.tv-busca-lado')`), await tela.vision(`var h = document.querySelector('.tv-busca-resultados h2'); return [h && h.textContent, document.activeElement.textContent.slice(0, 40)]`));
  }
  await digitar('faro');
  await espera(1500);
  confere('a busca acha', await ate(() => tela.vision(`return document.body.innerText.indexOf('O Farol de Vidro') >= 0`), 8000)); await olhar('busca-achou');
  // A busca que levou a um título fica nas recentes, e "Limpar as buscas" apaga de verdade.
  const recente = () => tela.vision(`var l = document.querySelectorAll('.tv-busca-resultados .tvc-genero'), i; for (i = 0; i < l.length; i++) if (l[i].textContent.trim() === 'faro') return true; return false`);
  await clicar('.tv-busca-resultados .tvc'); await espera(1500); await tela.tecla(T.VOLTAR); await espera(900);
  await ir('/'); await ir('/search');
  await digitar('');
  confere('a busca fica nas recentes', await ate(recente, 6000)); await existe('Limpar as buscas', '.tvc-genero', 'Limpar as buscas'); await espera(900);
  const sumiu = !(await recente()); await ir('/'); await ir('/search'); await espera(1200);
  confere('Limpar as buscas apaga e elas não voltam', sumiu && !(await recente()), sumiu);

  await ir('/');
  confere('segurar o OK abre as opções', await tela.vision(`var c = document.querySelector('[data-tv-segura]'), e = document.createEvent('Event'); e.initEvent('tv:segurar', true, true); if (c) c.dispatchEvent(e); return c ? 1 : 0`)); await olhar('opcoes');
  await tela.tecla(T.VOLTAR);

  await ir('/ajustes');
  for (const [texto, nome] of [['Perfil e conta', 'perfil'], ['Reprodução', 'reproducao'], ['Idioma do áudio', 'audio'], ['Legendas', 'legendas'], ['Gêneros favoritos', 'generos'], ['Sobre', 'sobre']]) { await existe(texto, '.tvv-cat', texto); await olhar(`ajustes-${nome}`); }
  confere('Sobre mostra a versão do app instalado', vistas['ajustes-sobre']?.escrito.some((x) => / app da TV \d/.test(x[0])), vistas['ajustes-sobre']?.escrito.slice(-6));
  // As transições: a TV antiga começa nas leves, e a pessoa pode desligar.
  await existe('Aparência', '.tvv-cat', 'Aparência'); await olhar('ajustes-aparencia');
  const nivel = () => tela.vision(`return (/tv-(leve|parada)/.exec(document.documentElement.className) || [])[1] || 'tudo'`), primeiro = await nivel();
  await existe('Desligadas', '.tva-opcao', 'Desligadas'); const sem = await nivel(); await existe('Automáticas', '.tva-opcao', 'Automáticas');
  confere('as transições se desligam e voltam', (DIRETO || primeiro !== 'tudo') && sem === 'parada' && (await nivel()) !== 'parada', [primeiro, sem, await nivel()]);
  await tocar(tela, '.tvv-cat', 'Perfil e conta'); await espera(500);
  await existe('Sair desta conta', '.tva-linha', 'Sair desta conta'); await olhar('pergunta'); await tela.tecla(T.VOLTAR);
  const fecharPerfis = async () => { for (let i = 0; i < 5 && await tela.vision(`return !!document.querySelector('.perfis-fundo')`); i++) { await tela.tecla(T.VOLTAR); await espera(700); } };
  await existe('Gerenciar perfis', '.tva-linha', 'Gerenciar perfis'); await olhar('perfis-gerenciar');
  confere('o perfil abre para mudar', await tela.vision(`var b = document.querySelector('.perfis-fundo .perfis-item'); if (b) b.click(); return b ? 1 : 0`)); await olhar('perfis-editar');
  await fecharPerfis();
  await existe('Trocar de perfil', '.tva-linha', 'Trocar de perfil'); await espera(900);
  await existe('o perfil com PIN', '.perfis-fundo .perfis-item', 'Com PIN'); await olhar('pin');
  confere('ele pede o PIN', await tela.vision(`return !!document.querySelector('.tv-pin')`));
  await tela.tecla(T.NOVE);
  confere('os números do controle servem no PIN', await tela.vision(`return document.querySelectorAll('.tv-pin-casas .cheia').length`) === 1);
  await fecharPerfis();
  await ir('/');
  await aAssinatura(tela, olhar, existe, ir);
  fs.writeFileSync(path.join(FOTOS, 'telas.json'), JSON.stringify(vistas)); // para comparar um navegador com outro
  if (DIRETO) confere(`nenhuma tela usa as folhas só do site (${soDoSite.length} regras)`, !usadasDoSite.size, [...usadasDoSite].map(([r, onde]) => `${r}: ${onde.length > 3 ? `${onde.length} telas` : onde.join(', ')}`));
}

/** A assinatura vencida: os planos, o Pix e a TV liberando sozinha. E a conta de cliente, que não é a do dono. */
async function aAssinatura(tela, olhar, existe, ir) {
  const conta = async (dono) => {
    await tela.vision(`var s = JSON.parse(localStorage.getItem('vision.session')); s.user.role = '${dono ? 'admin' : 'user'}'; s.user.superAdmin = ${dono}; localStorage.setItem('vision.session', JSON.stringify(s)); location.reload(); return 1`);
    await espera(2500);
    await ate(() => tela.vision(`return !!document.querySelector('.app-tv')`), 30000);
    await espera(1500);
  };
  const passarDoPerfil = async () => { if (await ate(() => tela.vision(`return !!document.querySelector('.perfis-fundo')`), 4000)) await tela.tecla(T.OK); await espera(1500); };
  const avisar = () => tela.vision(`var e = document.createEvent('Event'); e.initEvent('vision:assinatura', true, true); window.dispatchEvent(e); return 1`);
  cobranca = 'vencida';
  await conta(false);
  confere('a assinatura venceu: a TV mostra os planos', await ate(() => tela.vision(`return document.querySelectorAll('.asb .pl-cartao').length === 3`), 10000)); await olhar('planos');
  const no = (seletor) => tela.vision(`var f = document.querySelector('.dpad-focused'); return !!f && !!f.closest('${seletor}')`);
  confere('o foco começa nos planos', await ate(() => no('.asb .pl'), 3000));
  await tela.tecla(T.ESQ); const saiuDosPlanos = await no('.asb-rodape');
  await tela.tecla(T.DIR); confere('a seta vai para o rodapé e volta para os planos', saiuDosPlanos && await no('.asb .pl'), saiuDosPlanos);
  await tela.tecla(T.DIR, T.OK);
  const qr = await ate(() => tela.vision(`var s = document.querySelector('.asb .px-qr svg'), r = s && s.getBoundingClientRect(); return r && { largura: Math.round(r.width), altura: Math.round(r.height), topo: Math.round(r.top), fim: Math.round(r.bottom) }`), 8000);
  confere('o QR Code do Pix aparece inteiro e grande', qr && qr.largura >= 400 && Math.abs(qr.largura - qr.altura) < 3 && qr.topo >= 0 && qr.fim <= 1080, qr); await olhar('pix');
  cobranca = 'paga';
  confere('pagou no celular: a TV libera sozinha', await ate(() => tela.vision(`return !document.querySelector('.asb') && !!document.querySelector('.tv-heroi, .perfis-fundo')`), 20000));
  await passarDoPerfil();
  cobranca = 'vencendo'; await avisar(); await espera(800);
  await ir('/ajustes'); await existe('Assinatura', '.tvv-cat', 'Assinatura');
  confere('nos Ajustes, o Pix para renovar', await ate(() => tela.vision(`return !!document.querySelector('.tva-pix .px-qr svg')`), 8000)); await olhar('ajustes-assinatura');
  await ir('/detail/movie/tt9990012'); await espera(2500);
  confere('o cliente abre a ficha', await tela.vision(`return !!document.querySelector('.tvf-acoes, .na-tv button')`)); await olhar('ficha-cliente');
  cobranca = '';
  await conta(true); await passarDoPerfil(); await ir('/');
}

/** A porta de entrada com o Vision dentro, vindo pela ponte. */
async function pelaPonte(tela) {
  await ate(() => tela.porta(`return document.body.className === 'dentro'`), 30000);
  const p1 = await tela.porta(`return { classe: document.body.className, caminho: localStorage.getItem('vision.caminho'), ficha: localStorage.getItem('vision.ficha'), quadro: document.querySelector('iframe') && document.querySelector('iframe').src, foco: document.activeElement.tagName }`);
  confere('o Vision está dentro da porta de entrada, com o foco', p1?.classe === 'dentro' && p1.caminho === 'ponte' && /^http:\/\/127\.0\.0\.1:17917\//.test(p1.quadro) && p1.foco === 'IFRAME', p1);
  await tela.porta(`window.DIRETO = ''; var i = new Image(); i.onload = function () { DIRETO = 'abriu'; }; i.onerror = function () { DIRETO = 'recusou'; }; i.src = '${ENDERECO}/icons/icon-192.png?direto'; return 1`);
  confere('sem a ponte, a TV recusa o site', await ate(() => tela.porta('return DIRETO'), 10000) === 'recusou');
  confere('a ficha do modo desenvolvedor ficou guardada', p1?.ficha === 'ficha-de-teste-123456', p1?.ficha);
}

async function principal() {
  fs.mkdirSync(FOTOS, { recursive: true });
  passo('O pacote');
  const { pastaServico, porta } = abrirPacote();
  ligarLuna(pastaServico);
  if (!REAL) ligarSite();
  const tela = process.env.WEBKIT ? new TelaWebkit() : new Tela();
  const [, no] = await Promise.all([tela.ligar(), REAL || ate(async () => { try { return (await fetch(`http://127.0.0.1:${P.api}/healthz`)).ok; } catch { return false; } }, 30000)]);
  if (!no) throw new Error('o servidor do Vision não abriu');
  console.log(`  navegador: ${/(Chrome|AppleWebKit)\/[\d.]+/.exec(tela.versao)?.[0]} · Node da TV: ${execFileSync(NODE_TV, ['-v']).toString().trim()}`);

  passo(DIRETO ? 'Primeira vez: a TV aceita o site e abre direto' : 'Primeira vez: a TV recusa o site e a ponte entra');
  let t0 = Date.now();
  await tela.abrir(porta);
  const letras = await ate(() => tela.vision(`var e = document.querySelector('.tv-entrar-letras'); return e && /[A-Z0-9]{3} [A-Z0-9]{3}/.test(e.textContent) ? e.textContent : ''`), 60000);
  confere(`tela do código em ${((Date.now() - t0) / 1000).toFixed(1)} s`, !!letras, await tela.porta('return document.body.innerText'));
  if (DIRETO) {
    confere('é o site mesmo, sem a ponte no meio', await tela.vision(`return location.href.indexOf('${ENDERECO}/') === 0 && window.parent === window && !window.VISION_PONTE`));
    // Sair da porta de entrada cancela o que ela pediu: a renovação tem de chegar no serviço antes.
    confere('o modo desenvolvedor foi renovado antes de abrir', (await chamar('estado')).registro.some((l) => /modo desenvolvedor: (?!sem ficha)/.test(l)), [luna.registro, (await chamar('estado')).registro]);
  } else await pelaPonte(tela);
  const mostra = await tela.vision(`return document.querySelector('.tv-entrar-passos').textContent`);
  confere('a tela mostra o endereço de verdade', mostra?.includes(`${ENDERECO.replace('https://', '')}/tv`) && !mostra.includes('127.0.0.1'), mostra);
  await tela.foto('lg-01-codigo');
  if (!REAL) await examinar(tela, 'codigo');
  if (REAL) { console.log(`  serviço: ${JSON.stringify(await chamar('conferir'))}`); return; }

  passo('Entrar pelo celular e ver as capas');
  const ficha = (await api('/api/auth/login', CONTA)).accessToken, codigo = letras.replace(' ', '');
  await api('/api/profiles', { name: 'Com PIN', pin: '1234' }, ficha);
  await api(`/api/auth/tv/${codigo}`, { allow: true }, ficha);
  confere('a TV entrou sozinha', await ate(() => tela.vision(`return !document.querySelector('.tv-entrar') && !!document.querySelector('.app-tv')`), 30000));
  await espera(2000);
  await examinar(tela, 'perfis');
  await tela.tecla(T.OK); // "Escolha um perfil"
  confere('o Início abriu', await ate(() => tela.vision(`return !!document.querySelector('.tv-heroi')`), 20000));
  const capas = await ate(async () => { const c = await tela.vision(`var l = [].slice.call(document.images).filter(function (i) { return /capa|fundo/.test(i.src); }); return { todas: l.length, boas: l.filter(function (i) { return i.naturalWidth > 0; }).length, pela: l.filter(function (i) { return i.src.indexOf('http://127.0.0.1:17917/_ponte/imagem') === 0; }).length }`); return c && c.boas >= 5 ? c : null; }, 15000);
  confere(`as capas de outro site abriram ${DIRETO ? 'direto' : 'pela ponte'} (${capas?.boas ?? 0})`, capas && capas.pela === (DIRETO ? 0 : capas.todas), capas ?? await tela.vision(`return [].slice.call(document.images).map(function (i) { return i.src.slice(0, 90) + ' ' + i.naturalWidth; }).slice(0, 12)`));
  await tela.foto('lg-03-inicio');

  passo(DIRETO ? 'Um filme' : 'Um filme, e o serviço caindo no meio dele');
  await tela.tecla(T.BAIXO, T.DIR); await espera(1500); await tela.foto('lg-04-fileira');
  await tela.tecla(T.OK); await espera(5000); await tela.foto('lg-05-ficha');
  await verFilme(tela);

  passo('Todas as telas');
  await todasAsTelas(tela);

  passo('Um filme mandado pelo celular');
  await tela.vision(`location.hash = '#/'; return 1`); await espera(1500);
  const ligadas = async () => (await api('/api/remote/tvs', undefined, ficha)).tvs;
  const minha = await ate(async () => { const l = await ligadas(); return l.length === 1 ? l[0] : null; }, 12000);
  confere('o celular acha a TV', minha && /TV|LG/.test(minha.name), minha ?? await ligadas());
  if (minha) {
    const pedir = (corpo) => api(`/api/remote/tvs/${minha.id}`, corpo, ficha).then((r) => r.taken);
    const noPlayer = () => tela.vision(`var v = document.querySelector('.movie-video'); return v ? { t: v.currentTime, parado: v.paused, pronto: v.readyState } : null`);
    const f = pecas[4], fontes = await api(`/api/streams/movie/${f.id}`, undefined, ficha);
    const recebeu = await pedir({ type: 'play', position: 40, play: { type: 'movie', id: f.id, videoId: f.id, name: f.name, item: fontes.recommended ?? fontes.streams[0] } });
    confere('e o filme abre nela, do ponto pedido', recebeu && await ate(async () => { const v = await noPlayer(); return v && v.t > 39.5 && v.t < 60 && !v.parado; }, 20000), [recebeu, await noPlayer()]);
    confere('o celular vê o que passa', await ate(async () => (await ligadas())[0]?.state?.nome === f.name, 5000), (await ligadas())[0]);
    confere('pausa', await pedir({ type: 'pause' }) && await ate(async () => (await noPlayer())?.parado, 4000));
    confere('continua', await pedir({ type: 'resume' }) && await ate(async () => (await noPlayer())?.parado === false, 6000));
    confere('vai para outro ponto', await pedir({ type: 'seek', position: 90 }) && await ate(async () => (await noPlayer())?.t > 89, 8000), await noPlayer());
    await tela.foto('lg-08-do-celular');
    confere('e para', await pedir({ type: 'stop' }) && await ate(async () => !(await noPlayer()), 6000));
  }

  passo('Sair do app');
  const saiu = () => tela[DIRETO ? 'vision' : 'porta']('return window.SAIU || 0');
  for (let i = 0; i < 6 && !(await saiu()); i++) await tela.tecla(T.VOLTAR);
  confere('Voltar, na tela inicial, devolve a pessoa ao menu da TV', (await saiu()) >= 1);

  passo('Fechar e abrir de novo');
  await tela.abrir('about:blank');
  await espera(3000);
  confere('com o app fechado, a TV sai da lista do celular', await ate(async () => !(await ligadas()).length, 8000), await ligadas());
  if (!DIRETO) confere('o serviço espera um pouco depois que o app fecha', !!luna.filho);
  t0 = Date.now();
  await tela.abrir(porta);
  confere('abre com a conta', await ate(() => tela.vision(`return !!document.querySelector('.app-tv')`), 40000));
  if (!DIRETO) await ate(() => tela.porta(`return document.body.className === 'dentro'`), 20000);
  console.log(`  aberto em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  await tela.foto('lg-09-de-novo');
  await tela.abrir('about:blank');
  confere('sem uso, o serviço se encerra', await ate(() => !luna.filho, 60000), await chamar('estado').catch(String));

  passo('Site fora do ar');
  foraDoAr = true; for (const s of dormir) s.destroy();
  await tela.abrir(porta);
  const aviso = await ate(() => tela.porta(`var t = document.getElementById('titulo').textContent; return document.getElementById('tela').className && t ? t + ' | ' + document.getElementById('aviso').textContent + ' | ' + document.getElementById('pe').textContent : ''`), 60000);
  confere('a TV diz o que houve', /não respondeu|sem internet/.test(aviso || ''), aviso);
  console.log(`  "${aviso}"`);
  await tela.foto('lg-10-fora-do-ar');
  foraDoAr = false;
  confere('e abre sozinha quando o site volta', await ate(() => tela.vision(`return !!document.querySelector('.app-tv')`), 60000));

  const erros = tela.erros.filter((e) => /Uncaught|SyntaxError|TypeError|ReferenceError/.test(e) && !/NetworkError/.test(e)); // a rede cai de propósito
  confere('nenhum erro de JavaScript', !erros.length, erros.slice(0, 5));
  const c = await chamar('conferir'), e = await chamar('estado');
  confere('o serviço chega no site', c.ok === true && c.site === ENDERECO, c);
  console.log(`  registro do serviço: ${JSON.stringify(e.registro)}`);
  console.log(`  capas pedidas ao outro site: ${capasPedidas}`);
}

const fechar = () => { acabou = true; for (const f of filhos) try { process.kill(f.spawnargs.includes('--kiosk') ? -f.pid : f.pid, 'SIGTERM'); } catch { /* já saiu */ } luna.filho?.kill(); };
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => { fechar(); process.exit(3); });
const prazo = setTimeout(() => { console.log('FALHOU: o teste passou de 9 minutos'); fechar(); process.exit(2); }, 540000);
principal().catch((e) => { falhas++; console.log('  FALHOU', e.stack || e); }).finally(() => { clearTimeout(prazo); fechar(); console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo'); setTimeout(() => process.exit(falhas ? 1 : 0), 500); });
