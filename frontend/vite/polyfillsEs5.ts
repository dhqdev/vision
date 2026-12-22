/**
 * Passa o arquivo de polyfills do pacote antigo (polyfills-legacy-*.js) para ES5.
 *
 * O plugin-legacy monta esse arquivo num build à parte, sem a nossa configuração e sem alvo:
 * o core-js é CommonJS, e o empacotador embrulha cada módulo num ajudante escrito com `=>`.
 * O Chromium 38 das TVs LG e Samsung antigas não lê `=>`, e o arquivo inteiro falhava antes
 * de o app começar. Aqui, depois de gravado, ele passa pelo Babel (Chrome 38) e pelo Terser.
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { transformAsync } from '@babel/core'
import presetEnv from '@babel/preset-env'
import { minify } from 'terser'
import type { Plugin } from 'vite'

export function polyfillsEs5(): Plugin {
  let pasta = 'dist'
  return {
    name: 'vision:polyfills-es5',
    apply: 'build',
    configResolved(config) {
      pasta = resolve(config.root, config.build.outDir)
    },
    async writeBundle(opcoes, bundle) {
      const dir = opcoes.dir ?? pasta
      for (const nome of Object.keys(bundle)) {
        if (!/(^|\/)polyfills-legacy-[^/]*\.js$/.test(nome)) continue
        const arquivo = join(dir, nome)
        const r = await transformAsync(readFileSync(arquivo, 'utf-8'), {
          babelrc: false,
          configFile: false,
          sourceType: 'script',
          compact: true,
          comments: false,
          presets: [[presetEnv, { targets: { chrome: '38' }, modules: false }]],
        })
        if (!r?.code) throw new Error(`[polyfills-es5] o Babel não devolveu código para ${nome}`)
        const m = await minify(r.code, { ecma: 5, safari10: true, format: { comments: false } })
        if (!m.code) throw new Error(`[polyfills-es5] o Terser não devolveu código para ${nome}`)
        writeFileSync(arquivo, m.code)
      }
    },
  }
}
