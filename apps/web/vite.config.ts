import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { bundledTemplateAssets } from './config/template-assets'
import { bundledSkillAssets } from './config/skill-assets'
import { bundledHelpAssets } from './config/help-assets'
import { bundledTemplatePreviewAssets } from '../../scripts/build/template-preview-assets.mjs'
import { bundledOcrAssets } from '../../scripts/build/ocr-assets.mjs'

const runtime = JSON.parse(readFileSync(new URL('../../packages/wasm-runtime/generated/runtime.json', import.meta.url), 'utf8'))
export default defineConfig({
  base: './',
  publicDir: fileURLToPath(new URL('../../packages/editor/public', import.meta.url)),
  assetsInclude: ['**/*.onnx'],
  define: { __TYLINA_TYPST_VERSION__: JSON.stringify(runtime.typst) },
  plugins: [react(), bundledTemplateAssets(), bundledSkillAssets(), bundledHelpAssets(),
    bundledTemplatePreviewAssets(fileURLToPath(new URL('../../integrations/tylina-skill/resources/template-previews', import.meta.url))),
    bundledOcrAssets()],
  optimizeDeps: {
    include: ['fflate', '@tylina/document-formats > pptxgenjs',
      '@tylina/document-formats > @xmldom/xmldom', 'zod',
      '@tylina/browser-host > @earendil-works/pi-agent-core',
      '@tylina/browser-host > @earendil-works/pi-ai/providers/deepseek.models'],
    exclude: ['detypify-service', 'onnxruntime-web', 'eventsource-parser']
  },
  worker: { format: 'es' },
  build: { target: 'es2022', rollupOptions: { preserveEntrySignatures: 'strict', input: {
    web: fileURLToPath(new URL('index.html', import.meta.url)),
    embed: fileURLToPath(new URL('embed.html', import.meta.url)),
    presenter: fileURLToPath(new URL('presenter.html', import.meta.url)),
    'tylina-embed': fileURLToPath(new URL('../../packages/embed/src/index.ts', import.meta.url))
  }, output: { entryFileNames: (chunk) => chunk.name === 'tylina-embed' ? 'tylina-embed.js' : 'assets/[name]-[hash].js' } } }
})
