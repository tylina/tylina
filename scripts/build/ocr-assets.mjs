import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const requireFromFormats = createRequire(
  new URL('../../packages/document-formats/package.json', import.meta.url)
)
const requireFromTesseract = createRequire(
  requireFromFormats.resolve('tesseract.js/package.json')
)

const coreFiles = [
  'tesseract-core-lstm.wasm.js',
  'tesseract-core-simd-lstm.wasm.js',
  'tesseract-core-relaxedsimd-lstm.wasm.js'
]
const nodeCoreFiles = [
  ...coreFiles.map((name) => name.slice(0, -3)),
  'tesseract-core.wasm',
  'tesseract-core-simd.wasm',
  'tesseract-core-relaxedsimd.wasm'
]
const languages = ['eng', 'chi_sim', 'chi_tra', 'jpn']
const nodeDependencyNotices = [
  ['bmp-js', 'LICENSE'],
  ['is-url', 'LICENSE-MIT'],
  ['node-fetch', 'LICENSE.md'],
  ['regenerator-runtime', 'LICENSE'],
  // tr46@0.0.3 declares MIT in its package metadata but publishes no license file.
  ['tr46', 'package.json'],
  ['wasm-feature-detect', 'LICENSE'],
  ['webidl-conversions', 'LICENSE.md'],
  ['whatwg-url', 'LICENSE.txt']
]

function packageRoot(name) {
  return dirname(requireFromFormats.resolve(`${name}/package.json`))
}

function tesseractDependencyRoot(name) {
  return dirname(requireFromTesseract.resolve(`${name}/package.json`))
}

function sourceAssets() {
  const workerRoot = packageRoot('tesseract.js')
  const coreRoot = packageRoot('tesseract.js-core')
  return [
    {
      path: 'worker.min.js',
      sourcePath: join(workerRoot, 'dist', 'worker.min.js'),
      stripSourceMapReference: true,
      contentType: 'text/javascript; charset=utf-8'
    },
    {
      path: 'node/worker.cjs',
      bundleEntryPath: join(workerRoot, 'src', 'worker-script', 'node', 'index.js'),
      contentType: 'text/javascript; charset=utf-8'
    },
    {
      path: 'node/main.cjs',
      bundleEntryPath: join(workerRoot, 'src', 'index.js'),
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
    ...nodeDependencyNotices.map(([name, file]) => ({
      path: `licenses/tesseract-node-${name}-${file}`,
      sourcePath: join(tesseractDependencyRoot(name), file),
      contentType: file === 'package.json'
        ? 'application/json; charset=utf-8'
        : 'text/plain; charset=utf-8'
    })),
    ...coreFiles.map((name) => ({
      path: `core/${name}`,
      sourcePath: join(coreRoot, name),
      contentType: 'text/javascript; charset=utf-8'
    })),
    ...nodeCoreFiles.map((name) => ({
      path: `node/${name}`,
      sourcePath: join(coreRoot, name),
      contentType: 'application/wasm'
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
  const nodeBundles = new Map()
  const load = async (asset) => {
    if (!asset.bundleEntryPath) {
      const source = await readFile(asset.sourcePath)
      return asset.stripSourceMapReference
        ? Buffer.from(source.toString().replace(/\n?\/\/# sourceMappingURL=.*$/u, ''))
        : source
    }
    if (!nodeBundles.has(asset.bundleEntryPath)) {
      nodeBundles.set(asset.bundleEntryPath, build({
        entryPoints: [asset.bundleEntryPath],
        bundle: true,
        platform: 'node',
        format: 'cjs',
        target: 'node20',
        minify: true,
        legalComments: 'none',
        write: false
      }).then((result) => result.outputFiles[0].contents))
    }
    return nodeBundles.get(asset.bundleEntryPath)
  }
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
        void load(asset).then((source) => {
          response.setHeader('Content-Type', asset.contentType)
          response.setHeader('Cache-Control', 'no-cache')
          response.end(source)
        }).catch(next)
      })
    },
    buildStart() {
      for (const asset of assets) this.addWatchFile(asset.sourcePath ?? asset.bundleEntryPath)
    },
    async generateBundle() {
      for (const asset of assets) {
        this.emitFile({
          type: 'asset',
          fileName: `ocr/tesseract/${asset.path}`,
          source: await load(asset)
        })
      }
    }
  }
}
