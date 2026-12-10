import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'

const root = fileURLToPath(new URL('.', import.meta.url))
const runtime = JSON.parse(readFileSync(new URL('../../packages/wasm-runtime/generated/runtime.json', import.meta.url), 'utf8'))
export default defineConfig({
  root, base: './', publicDir: false,
  define: { __TYLINA_TYPST_VERSION__: JSON.stringify(runtime.typst) },
  plugins: [react(), {
    // Do not let the one-file build eagerly initialize optional MathLive or a
    // local WASM compiler inside the opaque MCP sandbox.
    name: 'mcp-draft-remote-only',
    enforce: 'pre',
    resolveId(source, importer) {
      if (source === '@tylina/wasm-runtime') return '\0mcp-no-local-runtime'
      if (source === 'virtual:tylina-help') return '\0mcp-no-help'
      // Use the native plain-source control only in this synthetic probe.
      if (source === './monaco/ui' && importer?.endsWith('/source-editor/pane-ui.tsx'))
        return fileURLToPath(new URL('./experimental/plain-source-editor.tsx', import.meta.url))
      if (source === 'mathlive') return '\0mcp-no-mathlive'
      if (source.endsWith('?worker')) return this.resolve(source + '&inline', importer, {skipSelf:true})
    },
    load(id) {
      if (id === '\0mcp-no-local-runtime') return 'export function createBrowserCompiler(){throw Error("Local WASM compiler unavailable")};export function createBrowserLanguageService(){throw Error("Local WASM language service unavailable")}'
      if (id === '\0mcp-no-help') return 'export default undefined'
      if (id === '\0mcp-no-mathlive') return 'export class MathfieldElement { constructor(){throw Error("Visual math unavailable in draft prototype")} }'
    }
  }],
  worker: { format: 'es' },
  assetsInclude: ['**/*.onnx'],
  build: { target: 'es2022', outDir: '../../integrations/mcp-app/dist/editor-probe-build', emptyOutDir: true, cssCodeSplit: false,
    assetsInlineLimit: (path, content) => content.length < 3 * 1024 * 1024 && !/\.onnx$/.test(path),
    rollupOptions: { input: fileURLToPath(new URL('mcp-editor-probe.html',import.meta.url)), output:{inlineDynamicImports:true} }
  }
})
