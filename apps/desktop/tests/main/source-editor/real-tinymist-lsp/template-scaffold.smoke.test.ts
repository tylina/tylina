import {
  mkdtemp,
  readFile,
  rm
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { describe, expect, test } from 'vitest'

import { createDefaultTinymistLspProcessOptions } from '../../../../src/main/source-editor/process-options'
import {
  createTinymistLspTransport
} from '@tylina/node-runtime/lsp-transport'
import {
  createTinymistTemplatePackageInitializer
} from '../../../../src/main/template-gallery/package-scaffold'
import {
  createTemplateTinymistCommandExecutor
} from '../../../../src/main/template-gallery/tinymist-command'
import type {
  TemplateCatalogPackage
} from '@tylina/editor-host/template-gallery'
import { handleTinymistSmokeServerRequest } from './helpers'

const shouldRunRealSmoke = process.env.TYLINA_REAL_TINYMIST_LSP_SMOKE === '1'
const smoke = shouldRunRealSmoke ? describe : describe.skip

const presentationTemplate: TemplateCatalogPackage = {
  source: 'typst-universe',
  spec: '@preview/gqe-lemoulon-presentation:0.0.4',
  namespace: 'preview',
  name: 'gqe-lemoulon-presentation',
  version: '0.0.4',
  authors: [],
  license: 'GPL-3.0',
  description: 'Presentation template',
  repository: '',
  keywords: [],
  categories: ['presentation'],
  disciplines: [],
  updatedAt: null,
  template: {
    path: 'template',
    entrypoint: 'main.typ',
    thumbnail: 'thumbnail.png'
  },
  thumbnailUrl: null
}

smoke('real Tinymist LSP template scaffold', () => {
  test(
    'resolves and copies a template on the native host without crashing Tinymist',
    async () => {
      const tempPath = await mkdtemp(join(tmpdir(), 'tylina-real-template-'))
      const targetPath = join(tempPath, 'draft')
      const transport = createTinymistLspTransport({
        process: createDefaultTinymistLspProcessOptions()
      })
      const stopRequests = transport.onRequest(handleTinymistSmokeServerRequest)
      const initialize = createTinymistTemplatePackageInitializer({
        executeTinymistCommand: createTemplateTinymistCommandExecutor({
          service: transport,
          rootPath: join(tempPath, 'lsp-root')
        })
      })

      try {
        await expect(initialize(presentationTemplate, targetPath))
          .resolves.toBe('main.typ')
        await expect(readFile(join(targetPath, 'main.typ'), 'utf8'))
          .resolves.toContain('@preview/gqe-lemoulon-presentation:0.0.4')
      } finally {
        stopRequests()
        transport.dispose()
        await rm(tempPath, { recursive: true, force: true })
      }
    },
    60_000
  )
})
