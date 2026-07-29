import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

import { createDesktopMainEntryContractPlugin } from './build-config/main-entry-contract'

interface DesktopPackageManifest {
  dependencies?: Record<string, string>
}

const desktopManifest = JSON.parse(
  readFileSync(new URL('./package.json', import.meta.url), 'utf8')
) as DesktopPackageManifest
const bundledMainDependencies = new Set(['@tylina/document-intelligence'])
const externalMainDependencies = Object
  .keys(desktopManifest.dependencies ?? {})
  .filter((dependency) => !bundledMainDependencies.has(dependency))
const externalMainDependencySubpaths = new RegExp(
  `^(?:${externalMainDependencies
    .map((dependency) => dependency.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'))
    .join('|')})/`
)

const workspaceManifest = readFileSync(
  new URL('../../Cargo.toml', import.meta.url),
  'utf8'
)
const typstVersion = workspaceManifest.match(
  /^typst\s*=\s*\{[^\n]*tag\s*=\s*"tinymist\/v([^"]+)"[^\n]*\}$/mu
)?.[1]
if (!typstVersion) {
  throw new Error('Unable to read the Typst version from Cargo.toml')
}

export default defineConfig({
  main: {
    plugins: [createDesktopMainEntryContractPlugin()],
    build: {
      externalizeDeps: false,
      rollupOptions: {
        external: ['electron', ...externalMainDependencies, externalMainDependencySubpaths],
        input: {
          index: resolve('src/main/index.ts'),
          'tylina-mcp': resolve('src/main/tylina-mcp.ts')
        }
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@tylina/document-intelligence'] })],
    build: {
      rollupOptions: {
        external: ['electron'],
        input: {
          index: resolve('src/preload/index.ts'),
          presenter: resolve('src/preload/presenter.ts')
        },
        output: {
          format: 'es',
          entryFileNames: '[name].mjs'
        }
      }
    }
  },
  renderer: {
    root: resolve('src/renderer'),
    assetsInclude: ['**/*.onnx'],
    define: {
      __TYLINA_TYPST_VERSION__: JSON.stringify(typstVersion)
    },
    optimizeDeps: {
      exclude: ['detypify-service', 'onnxruntime-web']
    },
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          presenter: resolve('src/renderer/presenter.html')
        }
      }
    },
    plugins: [react()]
  }
})
