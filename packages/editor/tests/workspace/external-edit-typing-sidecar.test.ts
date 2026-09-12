import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { createExternalEditTransitionPlan, createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'
import { findRepoRootPath } from '../../../../tests/repo-root'

const root = findRepoRootPath()
const command = process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(root, `target/debug/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`)

test('types a changed paragraph inside a real slide card while keeping its container and emphasis', async () => {
  const theme = resolve(root, 'integrations/tylina-skill/skills/_shared/slides/themes/custom-plain/cherry')
  const beforeSource = await readFile(resolve(theme, 'demo.typ'), 'utf8')
  const afterSource = beforeSource.replace('brief bloom of cherry blossoms.', 'brief bloom of cherry blossoms, and the impermanence it honours.')
  const filePath = '/workspace/demo.typ'
  const template = await readFile(resolve(theme, 'template.typ'), 'utf8')
  const workspace = (source: string) => createWorkspaceState({ rootPath: '/workspace', mainFilePath: filePath,
    files: { [filePath]: source, '/workspace/template.typ': template } })
  const client = createTinymistSidecarClient({ command, args: ['--serve'], cwd: root })
  try {
    const beforeNodes = await client.documentNodes({ workspace: workspace(beforeSource), filePath })
    const afterNodes = await client.documentNodes({ workspace: workspace(afterSource), filePath })
    const plan = createExternalEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, additionStyle: 'typing' })
    expect(plan.frames.filter((frame) => frame.typing).length).toBeGreaterThan(5)
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
    for (const frame of plan.frames) {
      expect(frame.source).toContain('#sakura-card(accent: palette.gold)[Wabi-Sabi][')
      expect(frame.source).toContain('The Japanese aesthetic of _wabi-sabi_ embraces imperfection')
      expect(frame.source).toContain('under blooming sakura trees')
      expect((await client.compileToSvgPages({ workspace: workspace(frame.source) })).length).toBe(12)
    }
  } finally { client.dispose() }
}, 60_000)

for (const depth of [1, 4, 9]) test(`types through ${depth} generic nested content arguments`, async () => {
  const name = `custom-container-${depth}`
  const opening = `#let ${name}(body) = block(inset: 2pt, body)\n` + `#${name}[`.repeat(depth)
  const closing = ']'.repeat(depth)
  const beforeText = 'Stable _emphasis_ and ordinary text.'
  const afterText = 'Stable _emphasis_ and ordinary text, extended here.'
  const beforeSource = opening + beforeText + closing, afterSource = opening + afterText + closing
  const filePath = '/workspace/main.typ'
  const workspace = (source: string) => createWorkspaceState({ rootPath: '/workspace', mainFilePath: filePath, files: { [filePath]: source } })
  const client = createTinymistSidecarClient({ command, args: ['--serve'], cwd: root })
  try {
    const beforeNodes = await client.documentNodes({ workspace: workspace(beforeSource), filePath })
    const afterNodes = await client.documentNodes({ workspace: workspace(afterSource), filePath })
    const plan = createExternalEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, additionStyle: 'typing' })
    expect(plan.frames.filter((frame) => frame.typing).length).toBeGreaterThan(2)
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
    for (const frame of plan.frames) {
      expect(frame.source.startsWith(opening + 'Stable _emphasis_ and ordinary text')).toBe(true)
      expect(frame.source.endsWith(closing)).toBe(true)
      expect(await client.compileToSvgPages({ workspace: workspace(frame.source) })).toHaveLength(1)
    }
  } finally { client.dispose() }
}, 30_000)

test('changes spanning separate nested paragraphs animate independently', async () => {
  const beforeSource = '#let container(body) = block(body)\n#container[First paragraph.\n\nSecond paragraph.]'
  const afterSource = beforeSource.replace('First paragraph.', 'First revised paragraph.').replace('Second paragraph.', 'Second revised paragraph.')
  const filePath = '/workspace/main.typ'
  const workspace = (source: string) => createWorkspaceState({ rootPath: '/workspace', mainFilePath: filePath, files: { [filePath]: source } })
  const client = createTinymistSidecarClient({ command, args: ['--serve'], cwd: root })
  try {
    const beforeNodes = await client.documentNodes({ workspace: workspace(beforeSource), filePath })
    const afterNodes = await client.documentNodes({ workspace: workspace(afterSource), filePath })
    const plan = createExternalEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, additionStyle: 'typing' })
    expect(new Set(plan.frames.map((frame) => frame.typingGroup))).toEqual(new Set([0, 1]))
    expect(plan.frames.some((frame) => frame.typing)).toBe(true)
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
    for (const frame of plan.frames) {
      if (frame.typingGroup === 0) expect(frame.source).toContain('Second paragraph.')
      else expect(frame.source).toContain('First revised paragraph.')
      expect(await client.compileToSvgPages({ workspace: workspace(frame.source) })).toHaveLength(1)
    }
  } finally { client.dispose() }
}, 30_000)


test('rebases separate-page ranges after shortening a paragraph, preserving nested wrappers', async () => {
  const beforeSource = '#set page(width: 400pt, height: 300pt)\n#let shell(body) = block(body)\n' +
    '#shell[#shell[First _emphasized_ paragraph with extra words.]]\n#pagebreak()\n' +
    '#shell[Second 中文 paragraph.]'
  const afterSource = beforeSource.replace(' with extra words', '').replace('Second 中文', 'Second 中文与😀')
  const filePath = '/workspace/main.typ'
  const workspace = (source: string) => createWorkspaceState({ rootPath: '/workspace', mainFilePath: filePath, files: { [filePath]: source } })
  const client = createTinymistSidecarClient({ command, args: ['--serve'], cwd: root })
  try {
    const beforeNodes = await client.documentNodes({ workspace: workspace(beforeSource), filePath })
    const afterNodes = await client.documentNodes({ workspace: workspace(afterSource), filePath })
    const plan = createExternalEditTransitionPlan({ beforeSource, afterSource, beforeNodes, afterNodes, additionStyle: 'typing' })
    expect(new Set(plan.frames.map((frame) => frame.typingGroup))).toEqual(new Set([0, 1]))
    for (const frame of plan.frames) {
      const state = workspace(frame.source)
      expect(await client.compileToSvgPages({ workspace: state })).toHaveLength(2)
      expect(frame.source).toContain('#shell[#shell[First _emphasized_ paragraph')
      if (frame.focus.startOffset === frame.focus.endOffset) continue
      const boxes = await client.renderedSelectionBoxesForSourceRanges({ workspace: state,
        ranges: [{ filePath, startOffset: frame.focus.startOffset, endOffset: frame.focus.endOffset }] })
      expect(new Set(boxes.flat().map((box) => box.pageIndex))).toEqual(new Set([frame.typingGroup]))
    }
    expect(plan.frames.at(-1)?.source).toBe(afterSource)
  } finally { client.dispose() }
}, 30_000)
