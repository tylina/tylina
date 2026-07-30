import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import {
  createWorkspaceState,
  encodeDocumentLiteralInput,
  type DocumentProgressiveInputKind,
  type SourceEditPlan
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'

test('keeps synchronous Document input compilable before and after provider promotion', async () => {
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    for (const [typedText, kind, expected] of [
      ['=', 'heading', '= '],
      ['-', 'list', '- '],
      ['+', 'enum', '+ '],
      ['/', 'term', '/ :']
    ] as const satisfies ReadonlyArray<
      readonly [string, DocumentProgressiveInputKind, string]
    >) {
      const safeSource = `${encodeDocumentLiteralInput(typedText)}\n`
      await expectValid(client, safeSource)
      const plan = await client.prepareSourceEdit({
        workspace: workspaceFor(safeSource),
        filePath: mainFilePath,
        startOffset: 0,
        endOffset: safeSource.length - 1,
        replacement: encodeDocumentLiteralInput(typedText),
        documentInput: { kind, typedText }
      })
      const promoted = applyPlan(safeSource, 0, safeSource.length - 1, plan)
      expect(promoted).toBe(`${expected}\n`)
      await expectValid(client, promoted)
    }

    const typedText = '*中#文*'
    const safeSource = encodeDocumentLiteralInput(typedText)
    await expectValid(client, safeSource)
    const plan = await client.prepareSourceEdit({
      workspace: workspaceFor(safeSource),
      filePath: mainFilePath,
      startOffset: 0,
      endOffset: safeSource.length,
      replacement: typedText,
      documentInput: { kind: 'strong', typedText }
    })
    expect(plan).toMatchObject({
      replacement: '*中\\#文*',
      selectionOffset: '*中\\#文*'.length,
      documentInputState: 'complete'
    })
    await expectValid(client, applyPlan(safeSource, 0, safeSource.length, plan))

    const rawSource = 'Before `a\\b"c` after'
    const rawStart = rawSource.indexOf('`')
    const rawEnd = rawSource.lastIndexOf('`') + 1
    const rawPlan = await client.prepareSourceEdit({
      workspace: workspaceFor(rawSource),
      filePath: mainFilePath,
      startOffset: rawStart,
      endOffset: rawEnd,
      replacement: '`a\\b"`c\n`'
    })
    expect(rawPlan).toMatchObject({
      replacement: '#raw("a\\\\b\\"`c\\n")'
    })
    await expectValid(
      client,
      applyPlan(rawSource, rawStart, rawEnd, rawPlan)
    )
    await expectValid(client, 'Before *bo\\\nld* after')

    for (const text of [
      '#not-code',
      '$not-math$',
      '<not-a-label>',
      '@not-a-reference',
      'unmatched ] [',
      '/* not a comment */',
      '\\not-an-escape',
      '*_`mixed`_*'
    ]) {
      const encoded = encodeDocumentLiteralInput(text)
      await expectValid(client, `before ${encoded} after`)
      await expectValid(client, `${encoded}\nnext`)
    }
  } finally {
    client.dispose()
  }
}, 60_000)

async function expectValid(
  client: ReturnType<typeof createTinymistSidecarClient>,
  source: string
): Promise<void> {
  await expect(client.validateWorkspace({
    workspace: workspaceFor(source)
  })).resolves.toEqual({ valid: true })
}

function workspaceFor(source: string) {
  return createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: { [mainFilePath]: source }
  })
}

function applyPlan(
  source: string,
  requestedStart: number,
  requestedEnd: number,
  plan: SourceEditPlan
): string {
  const start = plan.replaceStartOffset ?? requestedStart
  const end = plan.replaceEndOffset ?? requestedEnd
  return source.slice(0, start) + plan.replacement + source.slice(end)
}
