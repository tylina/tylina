import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import {
  createDocumentInlineMarkupBreakPlan,
  createWorkspaceState,
  documentMarkerInputKind,
  encodeDocumentLiteralInput,
  type DocumentInlineMarkup,
  type DocumentProgressiveInputKind,
  type DocumentTarget,
  type SourceCommandPlan,
  type SourceEditPlan
} from '../index'
import { createTinymistSidecarClient } from './tinymist-sidecar-provider'

const repoRootPath = fileURLToPath(new URL('../../../../', import.meta.url))
const mainFilePath = '/workspace/main.typ'
const pendingParagraphBreakSource = '~'
const initialSource = [
  '#set page(width: 320pt, height: 480pt)',
  '',
  '= Heading',
  '',
  'Alpha *bold* and _emph_ with `raw` text.',
  '',
  '- first item',
  '- second item',
  '',
  '+ enum item',
  '',
  '/ term: description',
  '',
  '#rect(inset: 4pt)[Visible box]',
  ''
].join('\n')

test('keeps deterministic mixed Document edits compilable', async () => {
  const client = createTinymistSidecarClient({
    command: 'cargo',
    args: ['run', '--quiet', '-p', 'tylina-tinymist', '--', '--serve'],
    cwd: repoRootPath
  })

  try {
    for (const seed of [
      0x51f15e,
      0xc0dec0de,
      0x7a11a,
      0x1ee7c0de,
      0x5e1ec710,
      0xbadc0ffe
    ]) {
      let state = {
        source: initialSource,
        caret: initialSource.indexOf('bold') + 2
      }
      const random = xorshift32(seed)
      const trace: string[] = []
      await expectValid(client, state.source, seed, -1, trace)

      for (let step = 0; step < 72; step += 1) {
        if (random() % 5 === 0) {
          const previousCaret = state.caret
          state = await moveToRandomTextCaret(client, state, random)
          if (state.caret !== previousCaret) {
            trace.push(`${step}.move ${previousCaret}->${state.caret}`)
          }
        }

        const before = state
        const roll = random() % 16
        let operation: string
        if (roll < 7) {
          state = await insertRandomText(client, state, random)
          operation = 'insert'
        } else if (roll < 10) {
          state = await deleteAdjacent(client, state, 'left')
          operation = 'backspace'
        } else if (roll < 12) {
          state = await deleteAdjacent(client, state, 'right')
          operation = 'delete'
        } else if (roll === 12) {
          state = await deleteNearbySelection(client, state, random)
          operation = 'selection-delete'
        } else if (roll === 13) {
          state = await replaceNearbyText(client, state, random)
          operation = 'selection-replace'
        } else if (roll === 14) {
          state = await toggleNearbyStyle(client, state, random)
          operation = 'style-toggle'
        } else {
          state = await insertParagraphBreak(client, state)
          operation = 'enter'
        }
        trace.push(
          `${step}.${operation} caret ${before.caret}->${state.caret} ` +
          `length ${before.source.length}->${state.source.length}`
        )
        await expectValid(client, state.source, seed, step, trace)
      }
    }
  } finally {
    client.dispose()
  }
}, 120_000)

async function insertRandomText(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState,
  random: () => number
): Promise<EditingState> {
  const typedText = [
    'a',
    '中',
    ' ',
    '#',
    '$',
    '[',
    ']',
    '\\',
    '=',
    '-',
    '+',
    '/',
    '*x*',
    '_文_',
    '`code`',
    '😀'
  ][random() % 16]!
  const target = await pointTarget(client, state)
  if (target?.kind !== 'text') return state
  const inlineRaw = inlineRawAtCaret(target, state.caret)
  if (inlineRaw) {
    if (!typedText.includes('`') && !/[\r\n]/u.test(typedText)) {
      return insertAtCaret(state, typedText)
    }
    const rawStart = inlineRaw.range.start.offset
    const rawEnd = inlineRaw.range.end.offset
    const rawSource = state.source.slice(rawStart, rawEnd)
    const localCaret = state.caret - rawStart
    const replacement =
      rawSource.slice(0, localCaret) +
      typedText +
      rawSource.slice(localCaret)
    const plan = await client.prepareSourceEdit({
      workspace: workspaceFor(state.source),
      filePath: mainFilePath,
      startOffset: rawStart,
      endOffset: rawEnd,
      replacement
    })
    return applyPlan(state, rawStart, rawEnd, plan)
  }
  const progressiveKind = progressiveKindForTypedText(typedText)
  const safeText = encodeDocumentLiteralInput(typedText)
  const safeState = insertAtCaret(state, safeText)
  if (!progressiveKind) {
    if (!target?.textInputPlanning) return safeState
    const plan = await client.prepareSourceEdit({
      workspace: workspaceFor(safeState.source),
      filePath: mainFilePath,
      startOffset: state.caret,
      endOffset: state.caret + safeText.length,
      replacement: safeText
    })
    return applyPlan(
      safeState,
      state.caret,
      state.caret + safeText.length,
      plan
    )
  }
  const plan = await client.prepareSourceEdit({
    workspace: workspaceFor(safeState.source),
    filePath: mainFilePath,
    startOffset: state.caret,
    endOffset: state.caret + safeText.length,
    replacement: typedText,
    documentInput: {
      kind: progressiveKind,
      typedText
    }
  })
  return applyPlan(safeState, state.caret, state.caret + safeText.length, plan)
}

async function deleteAdjacent(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState,
  direction: 'left' | 'right'
): Promise<EditingState> {
  if (
    (direction === 'left' && state.caret === 0) ||
    (direction === 'right' && state.caret === state.source.length)
  ) {
    return state
  }
  const probe = direction === 'left'
    ? previousCodePointOffset(state.source, state.caret)
    : nextCodePointOffset(state.source, state.caret)
  const target = await client.documentTargetForSourceOffset({
    workspace: workspaceFor(state.source),
    filePath: mainFilePath,
    offset: probe,
    context: {
      selectedStartOffset: state.caret,
      selectedEndOffset: state.caret,
      originStartOffset: null,
      originEndOffset: null,
      direction,
      intent: 'delete'
    }
  })
  const markerRange = inlineMarkupMarkerRangeForDeletion(
    target,
    Math.min(probe, state.caret),
    Math.max(probe, state.caret)
  )
  if (markerRange) {
    const plan = await client.prepareSourceEdit({
      workspace: workspaceFor(state.source),
      filePath: mainFilePath,
      startOffset: markerRange.start.offset,
      endOffset: markerRange.end.offset,
      replacement: ''
    })
    const candidate = applyPlan(
      state,
      markerRange.start.offset,
      markerRange.end.offset,
      plan
    )
    return keepCandidateIfValid(client, state, candidate)
  }

  if (
    target?.kind === 'text' &&
    target.range.start.offset < target.range.end.offset
  ) {
    return removeRangeIfValid(
      client,
      state,
      target.range.start.offset,
      target.range.end.offset
    )
  }

  if (target?.kind === 'text') {
    return removeRangeIfValid(
      client,
      state,
      Math.min(probe, state.caret),
      Math.max(probe, state.caret)
    )
  }
  const range = target?.range ?? {
    start: { offset: probe },
    end: { offset: state.caret }
  }
  return removeRangeIfValid(
    client,
    state,
    range.start.offset,
    range.end.offset
  )
}

async function moveToRandomTextCaret(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState,
  random: () => number
): Promise<EditingState> {
  const codePointCount = [...state.source].length
  const offset = walkCodePoints(
    state.source,
    0,
    random() % (codePointCount + 1)
  )
  const target = await pointTarget(client, { ...state, caret: offset })
  if (target?.kind !== 'text') return state
  const start = target.range.start.offset
  const end = target.range.end.offset
  if (start < 0 || end < start || end > state.source.length) return state
  return {
    ...state,
    caret: Math.max(start, Math.min(offset, end))
  }
}

async function replaceNearbyText(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState,
  random: () => number
): Promise<EditingState> {
  const target = await pointTarget(client, state)
  if (
    target?.kind !== 'text' ||
    target.range.start.offset === target.range.end.offset
  ) {
    return state
  }
  const replacement = encodeDocumentLiteralInput(
    ['R', '文', '😀', '*', '`', '\\'][random() % 6]!
  )
  const start = target.range.start.offset
  const end = target.range.end.offset
  const plan = await client.prepareSourceEdit({
    workspace: workspaceFor(state.source),
    filePath: mainFilePath,
    startOffset: start,
    endOffset: end,
    replacement
  })
  return applyPlan(state, start, end, plan)
}

async function toggleNearbyStyle(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState,
  random: () => number
): Promise<EditingState> {
  const target = await pointTarget(client, state)
  if (
    target?.kind !== 'text' ||
    target.range.start.offset === target.range.end.offset
  ) {
    return state
  }
  const commands = [
    'toggleStrong',
    'toggleEmphasis',
    'toggleRaw'
  ] as const
  const plan = await client.prepareSourceCommand({
    workspace: workspaceFor(state.source),
    source: state.source,
    startOffset: target.range.start.offset,
    endOffset: target.range.end.offset,
    command: commands[random() % commands.length]!
  })
  return plan ? applyCommandPlan(state, plan) : state
}

async function insertParagraphBreak(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState
): Promise<EditingState> {
  const target = await pointTarget(client, state)
  if (target?.kind !== 'text' || inlineRawAtCaret(target, state.caret)) {
    return state
  }
  const inlinePlan = createDocumentInlineMarkupBreakPlan({
    source: state.source,
    filePath: mainFilePath,
    offset: state.caret,
    inlineMarkups: target.inlineMarkups ?? [],
    breakText: '\n\n'
  })
  if (inlinePlan) return applyCommandPlan(state, inlinePlan)

  const start = state.caret
  const inserted = insertAtCaret(state, pendingParagraphBreakSource)
  const pendingValidation = await client.validateWorkspace({
    workspace: workspaceFor(inserted.source)
  })
  if (!pendingValidation.valid) return inserted
  const continuation = await client.prepareSourceCommand({
    workspace: workspaceFor(inserted.source),
    source: inserted.source,
    startOffset: start,
    endOffset: start + pendingParagraphBreakSource.length,
    command: 'finishDocumentParagraphBreak'
  })
  return continuation ? applyCommandPlan(inserted, continuation) : inserted
}

async function deleteNearbySelection(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState,
  random: () => number
): Promise<EditingState> {
  if (state.source.length === 0) return state
  const radius = 1 + (random() % 5)
  const start = walkCodePoints(state.source, state.caret, -radius)
  const end = walkCodePoints(state.source, state.caret, radius)
  if (start === end) return state
  return removeRangeIfValid(client, state, start, end)
}

async function removeRangeIfValid(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState,
  start: number,
  end: number
): Promise<EditingState> {
  const candidate = removeRange(state, start, end)
  const validation = await client.validateWorkspace({
    workspace: workspaceFor(candidate.source)
  })
  return validation.valid ? candidate : state
}

async function keepCandidateIfValid(
  client: ReturnType<typeof createTinymistSidecarClient>,
  previous: EditingState,
  candidate: EditingState
): Promise<EditingState> {
  const validation = await client.validateWorkspace({
    workspace: workspaceFor(candidate.source)
  })
  return validation.valid ? candidate : previous
}

async function pointTarget(
  client: ReturnType<typeof createTinymistSidecarClient>,
  state: EditingState
): Promise<DocumentTarget | null> {
  return client.documentTargetForSourceOffset({
    workspace: workspaceFor(state.source),
    filePath: mainFilePath,
    offset: state.caret,
    context: {
      selectedStartOffset: state.caret,
      selectedEndOffset: state.caret,
      originStartOffset: state.caret,
      originEndOffset: state.caret,
      direction: 'right',
      intent: 'point'
    }
  })
}

function inlineRawAtCaret(
  target: DocumentTarget | null,
  caret: number
): DocumentInlineMarkup | null {
  return target?.inlineMarkups?.find((markup) =>
    markup.kind === 'raw' &&
    markup.contentRange.start.offset <= caret &&
    caret <= markup.contentRange.end.offset
  ) ?? null
}

function inlineMarkupMarkerRangeForDeletion(
  target: DocumentTarget | null,
  start: number,
  end: number
): DocumentInlineMarkup['range'] | null {
  for (const markup of target?.inlineMarkups ?? []) {
    for (const markerRange of [
      markup.openingMarkerRange,
      markup.closingMarkerRange
    ]) {
      if (
        markerRange.start.offset === start &&
        markerRange.end.offset === end
      ) {
        return markerRange
      }
    }
  }
  return null
}

function progressiveKindForTypedText(
  text: string
): DocumentProgressiveInputKind | null {
  if (text.startsWith('*')) return 'strong'
  if (text.startsWith('_')) return 'emph'
  if (text.startsWith('`')) return 'raw'
  if (text.startsWith('\\')) return 'escape'
  return text.length === 1 ? documentMarkerInputKind(text) : null
}

function insertAtCaret(state: EditingState, text: string): EditingState {
  return {
    source:
      state.source.slice(0, state.caret) +
      text +
      state.source.slice(state.caret),
    caret: state.caret + text.length
  }
}

function removeRange(
  state: EditingState,
  start: number,
  end: number
): EditingState {
  return {
    source: state.source.slice(0, start) + state.source.slice(end),
    caret: start
  }
}

function applyPlan(
  state: EditingState,
  requestedStart: number,
  requestedEnd: number,
  plan: SourceEditPlan
): EditingState {
  const start = plan.replaceStartOffset ?? requestedStart
  const end = plan.replaceEndOffset ?? requestedEnd
  const selectionOffset = plan.selectionOffset ?? plan.replacement.length
  return {
    source:
      state.source.slice(0, start) +
      plan.replacement +
      state.source.slice(end),
    caret: start + selectionOffset
  }
}

function applyCommandPlan(
  state: EditingState,
  plan: SourceCommandPlan
): EditingState {
  let source = state.source
  for (const edit of [...plan.edits].sort(
    (left, right) => right.startOffset - left.startOffset
  )) {
    source =
      source.slice(0, edit.startOffset) +
      edit.replacement +
      source.slice(edit.endOffset)
  }
  return { source, caret: plan.selectionEndOffset }
}

function previousCodePointOffset(source: string, offset: number): number {
  if (offset <= 0) return 0
  const previous = source.charCodeAt(offset - 1)
  return previous >= 0xdc00 &&
    previous <= 0xdfff &&
    offset >= 2 &&
    source.charCodeAt(offset - 2) >= 0xd800 &&
    source.charCodeAt(offset - 2) <= 0xdbff
    ? offset - 2
    : offset - 1
}

function nextCodePointOffset(source: string, offset: number): number {
  if (offset >= source.length) return source.length
  const point = source.codePointAt(offset)
  return offset + (point !== undefined && point > 0xffff ? 2 : 1)
}

function walkCodePoints(source: string, offset: number, count: number): number {
  let current = offset
  for (let index = 0; index < Math.abs(count); index += 1) {
    if (count < 0) {
      if (current === 0) break
      current = previousCodePointOffset(source, current)
    } else {
      if (current === source.length) break
      const point = source.codePointAt(current)
      current += point !== undefined && point > 0xffff ? 2 : 1
    }
  }
  return current
}

async function expectValid(
  client: ReturnType<typeof createTinymistSidecarClient>,
  source: string,
  seed: number,
  step: number,
  trace: readonly string[]
): Promise<void> {
  const validation = await client.validateWorkspace({
    workspace: workspaceFor(source)
  })
  expect(
    validation,
    `invalid Document edit for seed ${seed.toString(16)} at step ${step}\n` +
    `${trace.join('\n')}\n--- source ---\n${source}`
  ).toEqual({ valid: true })
}

function workspaceFor(source: string) {
  return createWorkspaceState({
    rootPath: '/workspace',
    mainFilePath,
    files: { [mainFilePath]: source }
  })
}

function xorshift32(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state ^= state << 13
    state ^= state >>> 17
    state ^= state << 5
    return state >>> 0
  }
}

interface EditingState {
  source: string
  caret: number
}
