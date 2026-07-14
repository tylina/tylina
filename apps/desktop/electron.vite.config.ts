import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@tylina/document-intelligence'] })]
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
