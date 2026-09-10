import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { expect, test } from 'vitest'
import { createExternalEditTransitionPlan, createWorkspaceState } from '@tylina/document-intelligence'
import { createTinymistSidecarClient } from '@tylina/document-intelligence/node'
import { findRepoRootPath } from '../../repo-root'

const root = findRepoRootPath()
const command = process.env.TYLINA_TINYMIST_SIDECAR ?? resolve(root, `target/debug/tylina-tinymist${process.platform === 'win32' ? '.exe' : ''}`)

test('types a changed paragraph inside a real slide card while keeping its container and emphasis', async () => {
  const theme = resolve(root, 'apps/desktop/resources/skills/_shared/slides/themes/custom-plain/cherry')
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
