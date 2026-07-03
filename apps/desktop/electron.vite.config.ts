import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin({ exclude: ['@tylina/document-intelligence'] })]
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@tylina/document-intelligence'] })]
  },
  renderer: {
    root: resolve('src/renderer'),
    plugins: [react()]
  }
})
