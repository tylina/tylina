import { expect, test } from 'vitest'
import {
  preparePastedWorkspaceImage,
  prepareWorkspaceImportResource,
  prepareWorkspaceImportResourcePath
} from '@tylina/editor-host/pasted-image'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'

test.each([
  ['/documents/report', '/documents/report/chapters/intro.typ'],
  ['C:\\documents\\report', 'C:\\documents\\report\\chapters\\intro.typ'],
  ['/drafts/report', '/drafts/report/chapters/intro.typ']
])('prepares portable source references inside %s', (rootPath, sourceFilePath) => {
  const result = preparePastedWorkspaceImage({ rootPath, sourceFilePath,
    mimeType: 'image/png', contentsBase64: 'iVBORw0K', suggestedName: 'diagram.jpeg' })
  const path = createWorkspacePathRelative({ rootPath, path: result.resource.path })!
  expect(path).toMatch(/^assets\/diagram-[0-9a-f-]+\.png$/)
  expect(result.relativePath).toBe(`../${path}`)
  expect(result.resource.contentsBase64).toBe('iVBORw0K')
})

test('keeps names portable and bounded without splitting Unicode characters', () => {
  const result = preparePastedWorkspaceImage({ rootPath: '/work', sourceFilePath: '/work/main.typ',
    mimeType: 'image/png', contentsBase64: 'iVBORw0K', suggestedName: `${'图📄'.repeat(100)}.png` })
  expect(new TextEncoder().encode(result.relativePath).length).toBeLessThan(255)
  expect(result.relativePath).not.toContain('\uFFFD')
})

test('prepares a generic imported resource without publishing it', () => {
  const result = prepareWorkspaceImportResource({
    rootPath: '/work',
    sourceFilePath: '/work/notes/import.md',
    kind: 'data',
    contentsBase64: 'PHhtbC8+',
    suggestedName: 'chart.xml'
  })
  expect(result.relativePath).toMatch(/^\.\.\/assets\/chart-[0-9a-f-]+\.xml$/u)
  expect(result.resource).toMatchObject({ kind: 'data', contentsBase64: 'PHhtbC8+' })
})

test('allocates an imported resource path without converting caller-owned bytes', () => {
  const result = prepareWorkspaceImportResourcePath({
    rootPath: '/work',
    sourceFilePath: '/work/notes/import.md',
    kind: 'image',
    suggestedName: 'figure.jpeg',
    mimeType: 'image/png'
  })
  expect(result.path).toMatch(/^\/work\/assets\/figure-[0-9a-f-]+\.png$/u)
  expect(result.relativePath).toMatch(/^\.\.\/assets\/figure-[0-9a-f-]+\.png$/u)
})
