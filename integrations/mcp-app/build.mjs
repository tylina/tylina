import { build } from 'esbuild'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
const bundled = await build({ entryPoints: ['src/view.mjs'], bundle: true, format: 'esm', platform: 'browser', write: false,
  minify: true, legalComments: 'inline', define: { 'process.env.NODE_ENV': '"production"' } })
const javascript = bundled.outputFiles[0].text.replace(/<\/script/gi, '<\\/script')
const html = (await readFile('src/view.html', 'utf8')).replace('/* TYLINA_APP_SCRIPT */', () => javascript)
await mkdir('dist', { recursive: true })
await writeFile('dist/view.html', html)
