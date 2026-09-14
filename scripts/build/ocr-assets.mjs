import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const requireFromFormats = createRequire(
  new URL('../../packages/document-formats/package.json', import.meta.url)
)

const coreFiles = [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js'
]
const languages = ['eng', 'chi_sim', 'chi_tra', 'jpn']

function packageRoot(name) {
  return dirname(requireFromFormats.resolve(`${name}/package.json`))
}

function sourceAssets() {
  const workerRoot = packageRoot('tesseract.js')
  const coreRoot = packageRoot('tesseract.js-core')
  return [
    {
      path: 'worker.min.js',
      sourcePath: join(workerRoot, 'dist', 'worker.min.js'),
      contentType: 'text/javascript; charset=utf-8'
    },
    {
      path: 'licenses/tesseract.js-LICENSE.md',
      sourcePath: join(workerRoot, 'LICENSE.md'),
      contentType: 'text/markdown; charset=utf-8'
    },
    {
      path: 'licenses/tesseract.js-core-LICENSE.txt',
      sourcePath: join(coreRoot, 'LICENSE'),
      contentType: 'text/plain; charset=utf-8'
    },
    {
      path: 'licenses/tesseract-language-data-LICENSE.txt',
      sourcePath: fileURLToPath(new URL(
        '../../packages/document-formats/resources/ocr/TESSERACT_LANGUAGE_DATA_LICENSE.txt',
        import.meta.url
      )),
      contentType: 'text/plain; charset=utf-8'
    },
    ...coreFiles.map((name) => ({
      path: `core/${name}`,
      sourcePath: join(coreRoot, name),
      contentType: 'text/javascript; charset=utf-8'
    })),
    ...languages.map((language) => ({
      path: `lang/${language}.traineddata.gz`,
      sourcePath: join(
        packageRoot(`@tesseract.js-data/${language}`),
        '4.0.0_best_int',
        `${language}.traineddata.gz`
      ),
      contentType: 'application/gzip'
    }))
  ]
}

/** Serve and emit the pinned local OCR runtime and language models. */
export function bundledOcrAssets() {
  const assets = sourceAssets()
  const prefix = '/ocr/tesseract/'
  return {
    name: 'tylina-ocr-assets',
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        let pathname
        try {
          pathname = new URL(request.url ?? '/', 'http://localhost').pathname
        } catch (error) {
          next(error)
          return
        }
        if (!pathname.startsWith(prefix)) {
          next()
          return
        }
        const asset = assets.find(({ path }) => path === pathname.slice(prefix.length))
        if (!asset) {
          response.statusCode = 404
          response.end()
          return
        }
        void readFile(asset.sourcePath).then((source) => {
          response.setHeader('Content-Type', asset.contentType)
          response.setHeader('Cache-Control', 'no-cache')
          response.end(source)
        }).catch(next)
      })
    },
    buildStart() {
      for (const asset of assets) this.addWatchFile(asset.sourcePath)
    },
    async generateBundle() {
      for (const asset of assets) {
        this.emitFile({
          type: 'asset',
          fileName: `ocr/tesseract/${asset.path}`,
          source: await readFile(asset.sourcePath)
        })
      }
    }
  }
}
