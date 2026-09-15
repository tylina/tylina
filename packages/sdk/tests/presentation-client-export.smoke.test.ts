import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { findRepoRootPath } from '../../../tests/repo-root'
import { openTylinaWorkspace } from '@tylina/sdk/local'

const smoke = process.env.TYLINA_PRESENTATION_CLIENT_SMOKE === '1' ? test : test.skip

smoke('exports a real compiler-backed fidelity fixture for presentation clients', async () => {
  const repository = findRepoRootPath()
  const outputRoot = process.env.TYLINA_PRESENTATION_CLIENT_OUTPUT
    ?? join(repository, 'target', 'presentation-client-smoke')
  await mkdir(outputRoot, { recursive: true })
  const workspace = await mkdtemp(join(outputRoot, 'run-'))
  await writeFile(join(workspace, 'main.typ'), PRESENTATION_FIDELITY_SOURCE)

  const commands = await openTylinaWorkspace({
    workspace,
    mainFile: 'main.typ',
    skillsRoot: null,
    templates: false,
    runtime: {
      sidecar: { command: join(repository, 'target/debug/tylina-tinymist'), args: ['--serve'] },
      lsp: { command: join(repository, 'artifacts/native/tinymist'), args: ['lsp'] }
    }
  })
  try {
    await commands.query('document.export', {
      format: 'pdf', destination: 'reference.pdf', ppi: 144
    })
    await commands.query('document.export', {
      format: 'pptx-editable', destination: 'editable.pptx', ppi: 144
    })
  } finally {
    await commands.close()
  }

  expect((await readFile(join(workspace, 'reference.pdf'))).subarray(0, 5).toString())
    .toBe('%PDF-')
  expect((await readFile(join(workspace, 'editable.pptx'))).subarray(0, 4).toString('hex'))
    .toBe('504b0304')
  console.info(`Presentation client fixture: ${workspace}`)
}, 30_000)

const PRESENTATION_FIDELITY_SOURCE = String.raw`
#set page(width: 720pt, height: 405pt, margin: 60pt, fill: white)
#set text(font: "Arial", size: 24pt, fill: rgb("#172033"))

#align(center)[Centered *evidence* with #text(fill: rgb("#c2415d"))[mixed styling]]

#v(70pt)
#align(right)[Right aligned conclusion]

#pagebreak()
#set par(justify: true, leading: 10pt)
Reliable scientific communication needs editable text, exact visual ownership, and explicit
fallbacks whenever the compiler cannot prove that several runs belong to one line. This paragraph
is deliberately long enough to exercise justified and final lines without geometry guessing.

#pagebreak()
#set text(size: 18pt)
#table(
  columns: 2,
  inset: 12pt,
  stroke: 1pt + rgb("#667085"),
  fill: (x, y) => if y == 0 { rgb("#e8eef8") },
  [Alpha cell], [Beta cell],
  [Gamma cell], [Delta cell],
)

#v(30pt)
Left#h(36pt)Right

#v(30pt)
First semantic line \
Second semantic line

#pagebreak()
#set text(font: "Arial Unicode MS", lang: "zh", size: 24pt)
#set par(justify: true, leading: 10pt)
科研写作需要精确的段落归属、稳定的视觉结果和真正可编辑的输出。
当编译器没有保留可证明的行边界，导出器必须保留原始排版，不能根据坐标猜测段落。
`
