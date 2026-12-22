/**
 * Tira do build os `import 'data:text/javascript,...'` que o plugin-legacy põe no pacote moderno
 * e no teste de "navegador moderno" do index.html.
 *
 * Eles servem para exigir `import.meta.resolve` (Chrome 105+). Mas a CSP do site não deixa rodar
 * script `data:` (é porta de XSS): o import falhava, o pacote moderno não subia e todo navegador
 * caía no pacote antigo das TVs. Sem eles, o teste volta a ser o clássico do plugin (import.meta,
 * import() e gerador assíncrono: Chrome 64+), coerente com o alvo do pacote moderno (Chrome 68).
 */
import type { Plugin } from 'vite'

const IMPORT_DE_DATA = /import\s*'data:text\/javascript,[^']*import\.meta\.resolve[^']*';/g

export function semImportDeData(): Plugin {
  return {
    name: 'vision:sem-import-de-data',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(IMPORT_DE_DATA, ''),
    },
    generateBundle(_opcoes, bundle) {
      for (const arquivo of Object.values(bundle)) {
        if (arquivo.type === 'chunk' && arquivo.code.includes('data:text/javascript')) {
          arquivo.code = arquivo.code.replace(IMPORT_DE_DATA, '')
        }
      }
    },
  }
}
