/**
 * O que só a LG de 2014 e 2015 (webOS 1 e 2, WebKit 537 e 538) baixa:
 *
 *  - assets/tv2014-*.js: o que falta no navegador dela (src/legado/tv2014), num arquivo ES5. O
 *    index.html pergunta se há Map e Symbol e, sem eles, escreve a <script> antes de tudo;
 *  - assets/*.tv2014.css: cada folha de estilo outra vez, com flex, transform e transition no
 *    nome antigo (-webkit-, prefixo.js). O navegador.js troca uma pela outra na TV. A principal
 *    leva ainda os consertos de todas: as outras chegam à TV dentro do JavaScript, sem arquivo.
 *
 * Para os outros aparelhos não muda nada: nem um byte a mais.
 */
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import { transformAsync } from '@babel/core'
import presetEnv from '@babel/preset-env'
import postcss, { type AtRule, type Declaration, type Rule } from 'postcss'
import { minify } from 'terser'
import { build, type Plugin } from 'vite'
import { comPrefixo } from '../src/legado/tv2014/prefixo.js'
import { classesDoFim, prender, separar } from './cssLegado'

async function pecas(): Promise<string> {
  const feito = await build({
    configFile: false, envDir: false, publicDir: false, logLevel: 'error',
    build: { write: false, minify: false, target: 'esnext', rolldownOptions: { input: fileURLToPath(new URL('../src/legado/tv2014/pecas.js', import.meta.url)), output: { format: 'iife' } } },
  })
  if (Array.isArray(feito) || !('output' in feito)) throw new Error('[tv2014] saída inesperada')
  const r = await transformAsync(feito.output[0].code, {
    babelrc: false, configFile: false, sourceType: 'script', comments: false,
    presets: [[presetEnv, { targets: { safari: '7' }, modules: false }]],
  })
  const m = await minify(r?.code ?? '', { ecma: 5, safari10: true, format: { comments: false } })
  if (!m.code) throw new Error('[tv2014] o arquivo saiu vazio')
  return m.code
}

/** `.a .b` → `.a button.b`: só quando quem leva a regra é um <button>. Outra tag, ou um pseudo-elemento, não serve. */
function soBotao(seletor: string): string | null {
  const m = /^(.*[\s>+~])?([^\s>+~]+)$/.exec(seletor.trim())
  if (!m || /::|:(before|after)\b/.test(m[2]) || /\([^)]*$/.test(m[1] ?? '')) return null
  const fim = m[2].replace(/^\*/, '')
  return /^button(?![\w-])/.test(fim) ? seletor : /^[a-z]/i.test(fim) ? null : `${m[1] ?? ''}button${fim}`
}

/**
 * Dois enganos deste navegador, e as regras a mais que os corrigem:
 *
 *  - o grid que virou flex (cssLegado.ts, 3) solta a largura dos filhos. Os outros tiram a largura
 *    de um ícone da altura dele; este deixa o ícone com zero. Aqui a largura escrita manda;
 *  - o <button> não passa o justify-content para o que tem dentro, e o conteúdo fica à esquerda.
 *    Uma mola de cada lado leva ele para o meio (menos em botão que já usa ::before ou ::after).
 */
function consertos(css: string, ocupados: Set<string>): string {
  const saida = postcss.root()
  const por = (r: Rule, selector: string, nodes: Declaration[]) => {
    let no: Rule | AtRule = postcss.rule({ selector, nodes })
    for (let p = r.parent; p?.type === 'atrule'; p = p.parent) no = (p as AtRule).clone({ nodes: [no] })
    saida.append(no)
  }
  postcss.parse(css, { from: undefined }).walkRules((r) => {
    const seletores = separar(r.selector, ','), decls = r.nodes.filter((n) => n.type === 'decl')
    const icones = seletores.filter((s) => /[\s>]svg$/.test(s)), larguras = decls.filter((n) => n.prop === 'width' && n.value !== 'auto' && !n.important)
    if (icones.length && larguras.length) por(r, prender(icones.join(', '), 'sem-grid.sem-grid.sem-grid.sem-grid'), larguras.map((n) => n.clone()))
    if (!decls.some((n) => n.prop === 'justify-content' && n.value === 'center')) return
    const botoes = seletores.map(soBotao).filter((s): s is string => !!s && !classesDoFim(s).some((c) => ocupados.has(c)))
    if (botoes.length) por(r, botoes.map((s) => `${s}::before, ${s}::after`).join(', '), [postcss.decl({ prop: 'content', value: "''" }), postcss.decl({ prop: 'flex', value: '1 1 0px' })])
  })
  return saida.toString()
}
/** As classes que já têm um ::before ou ::after próprio. */
function comPseudo(folhas: string[]): Set<string> {
  const classes = new Set<string>()
  for (const f of folhas) for (const m of f.matchAll(/([^\s>+~,{}]+?)::?(?:before|after)\b/g)) for (const c of m[1].match(/\.[\w-]+/g) ?? []) classes.add(c)
  return classes
}

export function tv2014(): Plugin {
  let nome = ''
  return {
    name: 'vision:tv2014',
    apply: 'build',
    enforce: 'post',
    async buildStart() {
      const codigo = await pecas()
      nome = `assets/tv2014-${createHash('sha256').update(codigo).digest('hex').slice(0, 8)}.js`
      this.emitFile({ type: 'asset', fileName: nome, source: codigo })
    },
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace('<head>', `<head>\n    <script>if(!window.Map||!window.Symbol)document.write('<script src="/${nome}"><\\/script>')</script>`),
    },
    generateBundle(_opcoes, bundle) {
      const folhas = Object.values(bundle).flatMap((a) => (a.type === 'asset' && a.fileName.endsWith('.css') ? [{ nome: a.fileName, css: String(a.source) }] : []))
      if (!folhas.length) return // a saída em ES5 leva o CSS dentro do JavaScript
      const principal = folhas.find((f) => /\/index-/.test(f.nome)), ocupados = comPseudo(folhas.map((f) => f.css))
      if (!principal) throw new Error('[tv2014] não achei a folha principal')
      const todos = [principal, ...folhas.filter((f) => f !== principal)].map((f) => consertos(f.css, ocupados)).join('\n')
      for (const f of folhas) this.emitFile({ type: 'asset', fileName: f.nome.replace(/\.css$/, '.tv2014.css'), source: comPrefixo(f === principal ? `${f.css}\n${todos}` : f.css) })
    },
  }
}
