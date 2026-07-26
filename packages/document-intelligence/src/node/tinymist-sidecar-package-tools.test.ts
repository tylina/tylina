import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

import {
  createWorkspaceState,
  type PackagePrefixModel
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

describe('Tinymist sidecar package tools', () => {
  test('inserts every package prefix at the semantic prefix boundary', async () => {
    const source = '// Existing prefix\n#let helper = 1\n\n= Notes\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createClient()
    const defaults: Omit<PackagePrefixModel, 'preset'> = {
      theorionVariant: 'fancy',
      cheqExtras: false,
      codlyLanguages: true,
      zebrawTheme: 'default',
      mermanMode: 'function'
    }
    const versions = {
      cheq: '@preview/cheq:0.4.0',
      codly: '@preview/codly:1.3.0',
      zebraw: '@preview/zebraw:0.6.3',
      theorion: '@preview/theorion:0.6.0',
      cetz: '@preview/cetz:0.5.2',
      fletcher: '@preview/fletcher:0.5.8',
      merman: '@preview/merman:0.1.0',
      lovelace: '@preview/lovelace:0.3.1'
    } as const

    try {
      for (const [preset, version] of Object.entries(versions)) {
        const plan = await client.preparePackagePrefix({
          workspace,
          filePath: mainFilePath,
          model: { ...defaults, preset: preset as PackagePrefixModel['preset'] }
        })
        expect(plan.replacement).toContain(version)
        expect(plan.replaceStartOffset).toBeGreaterThan(source.indexOf('#let helper'))
        expect(plan.replaceStartOffset).toBeLessThanOrEqual(source.indexOf('= Notes'))
      }
    } finally {
      client.dispose()
    }
  }, 60_000)

  test('compiles every maintained package preset with the real registry', async () => {
    const client = createClient()
    const defaults: Omit<PackagePrefixModel, 'preset'> = {
      theorionVariant: 'fancy',
      cheqExtras: false,
      codlyLanguages: true,
      zebrawTheme: 'default',
      mermanMode: 'function'
    }
    const presets: PackagePrefixModel['preset'][] = [
      'cheq',
      'codly',
      'zebraw',
      'theorion',
      'cetz',
      'fletcher',
      'merman',
      'lovelace'
    ]
    const theoremVariants = ['simple', 'fancy', 'rainbow', 'clouds'] as const

    try {
      for (const preset of presets) {
        const source = '= Package preview\n'
        const workspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: source }
        })
        const plan = await client.preparePackagePrefix({
          workspace,
          filePath: mainFilePath,
          model: { ...defaults, preset }
        })
        const previewWorkspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: applySourceEditPlan(source, plan) }
        })
        const pages = await client.compileToSvgPages({ workspace: previewWorkspace })
        expect(pages.length, preset).toBeGreaterThan(0)
      }
      for (const variant of theoremVariants) {
        const source = '= Theorem preview\n'
        const workspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: source }
        })
        const plan = await client.prepareTheoremInsertion({
          workspace,
          filePath: mainFilePath,
          startOffset: source.length,
          endOffset: source.length,
          blockKind: 'theorem',
          numbered: true,
          variant
        })
        const previewWorkspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: applySourceEditPlan(source, plan) }
        })
        const pages = await client.compileToSvgPages({ workspace: previewWorkspace })
        expect(pages.length, variant).toBeGreaterThan(0)
      }
      for (const environment of [
        { blockKind: 'lemma', numbered: true, sourcePrefix: '#lemma[' },
        { blockKind: 'definition', numbered: false, sourcePrefix: '#definition-box[' },
        { blockKind: 'proof', numbered: true, sourcePrefix: '#proof[' },
        { blockKind: 'warningBlock', numbered: true, sourcePrefix: '#warning-block[' }
      ] as const) {
        const source = '= Environment preview\n'
        const workspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: source }
        })
        const plan = await client.prepareTheoremInsertion({
          workspace,
          filePath: mainFilePath,
          startOffset: source.length,
          endOffset: source.length,
          blockKind: environment.blockKind,
          numbered: environment.numbered,
          variant: 'fancy'
        })
        expect(plan.replacement).toContain(environment.sourcePrefix)
        const previewWorkspace = createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: applySourceEditPlan(source, plan) }
        })
        await expect(client.compileToSvgPages({ workspace: previewWorkspace }))
          .resolves.not.toHaveLength(0)
      }
    } finally {
      client.dispose()
    }
  }, 180_000)

  test('uses a real scope probe before deciding whether Theorion setup is needed', async () => {
    const source = '#let theorem(title, body) = block[#title: #body]\n\n= Notes\n'
    const workspace = createWorkspaceState({
      rootPath: '/workspace',
      mainFilePath,
      files: { [mainFilePath]: source }
    })
    const client = createClient()
    const offset = source.length

    try {
      await expect(client.inspectTheoremInsertion({
        workspace,
        filePath: mainFilePath,
        startOffset: offset,
        endOffset: offset,
        blockKind: 'theorem',
        numbered: true
      })).resolves.toEqual({ bindingAvailable: true })

      await expect(client.inspectTheoremInsertion({
        workspace,
        filePath: mainFilePath,
        startOffset: offset,
        endOffset: offset,
        blockKind: 'lemma',
        numbered: true
      })).resolves.toEqual({ bindingAvailable: false })

      const plan = await client.prepareTheoremInsertion({
        workspace,
        filePath: mainFilePath,
        startOffset: offset,
        endOffset: offset,
        blockKind: 'theorem',
        numbered: true
      })
      expect(plan.replacement).toContain('#theorem[Euclid\'s Theorem]')
      expect(plan.replacement).not.toContain('@preview/theorion')

      const missingWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: '= Notes\n' }
      })
      await expect(client.inspectTheoremInsertion({
        workspace: missingWorkspace,
        filePath: mainFilePath,
        startOffset: 8,
        endOffset: 8,
        blockKind: 'theorem',
        numbered: true
      })).resolves.toEqual({ bindingAvailable: false })
      const installing = await client.prepareTheoremInsertion({
        workspace: missingWorkspace,
        filePath: mainFilePath,
        startOffset: 8,
        endOffset: 8,
        blockKind: 'theorem',
        numbered: true,
        variant: 'clouds'
      })
      expect(installing.replacement).toContain('@preview/theorion:0.6.0')
      expect(installing.replacement).toContain('#import cosmos.clouds: *')
      expect(installing.replacement).toContain('#theorem[Euclid\'s Theorem]')
      expect(installing.blankPreviewSource).toContain('@preview/theorion:0.6.0')
      expect(installing.blankPreviewSource).toContain('#import cosmos.clouds: *')
      expect(installing.blankPreviewSource).toContain('#theorem[Euclid\'s Theorem]')
      expect(installing.blankPreviewSource).not.toContain('= Notes')
      await expect(client.compileToSvgPages({
        workspace: createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: { [mainFilePath]: installing.blankPreviewSource! }
        })
      })).resolves.not.toHaveLength(0)

      const prefixedSource = '// Existing prefix\n#let helper = 1\n\n= Notes\n'
      const prefixedWorkspace = createWorkspaceState({
        rootPath: '/workspace',
        mainFilePath,
        files: { [mainFilePath]: prefixedSource }
      })
      const insidePrefix = await client.prepareTheoremInsertion({
        workspace: prefixedWorkspace,
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: 0,
        blockKind: 'theorem',
        numbered: true,
        variant: 'simple'
      })
      expect(insidePrefix.replaceStartOffset).toBe(0)
      expect(insidePrefix.replacement.indexOf('@preview/theorion'))
        .toBeLessThan(insidePrefix.replacement.indexOf('#theorem['))
      await expect(client.compileToSvgPages({
        workspace: createWorkspaceState({
          rootPath: '/workspace',
          mainFilePath,
          files: {
            [mainFilePath]: applySourceEditPlan(prefixedSource, insidePrefix)
          }
        })
      })).resolves.not.toHaveLength(0)
    } finally {
      client.dispose()
    }
  }, 60_000)
})

function createClient() {
  return createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })
}

function applySourceEditPlan(
  source: string,
  plan: Awaited<ReturnType<ReturnType<typeof createClient>['preparePackagePrefix']>>
): string {
  const start = plan.replaceStartOffset ?? 0
  const end = plan.replaceEndOffset ?? start
  return source.slice(0, start) + plan.replacement + source.slice(end)
}
