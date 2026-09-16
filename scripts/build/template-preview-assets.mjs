import { extname, join, relative, sep } from 'node:path'
import { readdir, readFile } from 'node:fs/promises'

async function listPreviewFiles(rootPath) {
  const files = []
  const directories = [rootPath]
  while (directories.length) {
    const directory = directories.pop()
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const sourcePath = join(directory, entry.name)
      if (entry.isDirectory()) {
        directories.push(sourcePath)
      } else if (entry.isFile() && extname(entry.name).toLowerCase() === '.png') {
        files.push({ path: relative(rootPath, sourcePath).split(sep).join('/'), sourcePath })
      }
    }
  }
  return files.sort((left, right) => left.path.localeCompare(right.path, 'en'))
}

/** Serve and emit the shared preview images at their stable browser URLs. */
export function bundledTemplatePreviewAssets(rootPath) {
  let pending
  const load = () => pending ??= listPreviewFiles(rootPath).catch((error) => {
    pending = undefined
    throw error
  })
  const prefix = '/template-previews/'

  return {
    name: 'tylina-template-preview-assets',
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
        let path
        try {
          path = decodeURIComponent(pathname.slice(prefix.length))
        } catch {
          response.statusCode = 400
          response.end()
          return
        }
        void load().then(async (files) => {
          const preview = files.find((file) => file.path === path)
          if (!preview) {
            response.statusCode = 404
            response.end()
            return
          }
          response.setHeader('Content-Type', 'image/png')
          response.setHeader('Cache-Control', 'no-cache')
          response.end(await readFile(preview.sourcePath))
        }).catch(next)
      })
    },
    async buildStart() {
      for (const preview of await load()) this.addWatchFile(preview.sourcePath)
    },
    watchChange() {
      pending = undefined
    },
    async generateBundle() {
      for (const preview of await load()) {
        this.emitFile({
          type: 'asset',
          fileName: `template-previews/${preview.path}`,
          source: await readFile(preview.sourcePath)
        })
      }
    }
  }
}
