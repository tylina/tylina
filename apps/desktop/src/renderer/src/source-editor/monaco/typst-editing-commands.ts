import type { SourceCommandKind, SourceCommandPlan } from '@tylina/document-intelligence'
import * as monaco from 'monaco-editor/esm/vs/editor/editor.api.js'

import type { TylinaApi } from '../../../../shared/document-intelligence'

type PrepareSourceCommand = TylinaApi['documentIntelligence']['prepareSourceCommand']

interface PendingEnter {
  decorationId: string
  offsetFromDecorationStart: number
}

export function registerTypstEditingCommands({
  editor,
  model,
  prepareSourceCommand,
  continueListOnEnter = true,
  continueListOnShiftEnter = false,
  pageBreakShortcut = true
}: {
  editor: monaco.editor.IStandaloneCodeEditor
  model: monaco.editor.ITextModel
  prepareSourceCommand: PrepareSourceCommand | undefined
  continueListOnEnter?: boolean
  continueListOnShiftEnter?: boolean
  pageBreakShortcut?: boolean
}): monaco.IDisposable[] {
  if (!prepareSourceCommand) return []

  let disposed = false
  let composing = false
  let plainEnterPending = false
  let normalizeAfterEdit = false
  const pendingEnters: PendingEnter[] = []
  const trackedCommandDecorations = new Set<string>()
  let processingEnter = false

  const removeEnter = (pending: PendingEnter): void => {
    model.deltaDecorations([pending.decorationId], [])
    const index = pendingEnters.indexOf(pending)
    if (index >= 0) pendingEnters.splice(index, 1)
  }

  const processPendingEnters = async (): Promise<void> => {
    if (processingEnter || disposed) return
    processingEnter = true
    try {
      while (!disposed && pendingEnters.length > 0) {
        const pending = pendingEnters[0]
        const tracked = model.getDecorationRange(pending.decorationId)
        if (!tracked) {
          removeEnter(pending)
          continue
        }
        const offset = Math.min(
          model.getValueLength(),
          model.getOffsetAt(tracked.getStartPosition()) + pending.offsetFromDecorationStart
        )
        const source = model.getValue()
        const plan = await prepareSourceCommand({
          source,
          startOffset: offset,
          endOffset: offset,
          command: 'continueList'
        }).catch(() => null)
        if (disposed) return
        const currentTracked = model.getDecorationRange(pending.decorationId)
        if (
          model.getValue() !== source ||
          !currentTracked ||
          Math.min(
            model.getValueLength(),
            model.getOffsetAt(currentTracked.getStartPosition()) +
              pending.offsetFromDecorationStart
          ) !== offset
        ) {
          continue
        }
        removeEnter(pending)
        if (plan) applySourceCommandPlan(editor, model, source, plan, false)
      }
    } finally {
      processingEnter = false
    }
  }

  const enqueueEnterAtCaret = (): void => {
    const selection = editor.getSelection()
    if (!selection || !selection.isEmpty()) return
    const position = selection.getPosition()
    if (position.lineNumber <= 1) return
    const previousLineEnd = new monaco.Position(
      position.lineNumber - 1,
      model.getLineMaxColumn(position.lineNumber - 1)
    )
    const decorationId = model.deltaDecorations([], [{
      range: monaco.Range.fromPositions(previousLineEnd, position),
      options: {
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
      }
    }])[0]
    pendingEnters.push({
      decorationId,
      offsetFromDecorationStart:
        model.getOffsetAt(position) - model.getOffsetAt(previousLineEnd)
    })
    void processPendingEnters()
  }

  const runTrackedCommand = async (
    command: SourceCommandKind,
    fallback?: (
      startOffset: number,
      endOffset: number
    ) => SourceCommandPlan | null,
    applyPlanSelection = false
  ): Promise<void> => {
    const selection = editor.getSelection()
    if (!selection) return
    const decorationId = model.deltaDecorations([], [{
      range: selection,
      options: {
        stickiness: monaco.editor.TrackedRangeStickiness.NeverGrowsWhenTypingAtEdges
      }
    }])[0]
    trackedCommandDecorations.add(decorationId)
    try {
      while (!disposed && trackedCommandDecorations.has(decorationId)) {
        const range = model.getDecorationRange(decorationId)
        if (!range) return
        const source = model.getValue()
        const startOffset = model.getOffsetAt(range.getStartPosition())
        const endOffset = model.getOffsetAt(range.getEndPosition())
        const plan = await prepareSourceCommand({
          source,
          startOffset,
          endOffset,
          command
        }).catch(() => null)
        if (disposed || !trackedCommandDecorations.has(decorationId)) return
        const currentRange = model.getDecorationRange(decorationId)
        if (!currentRange) return
        if (
          model.getValue() !== source ||
          model.getOffsetAt(currentRange.getStartPosition()) !== startOffset ||
          model.getOffsetAt(currentRange.getEndPosition()) !== endOffset
        ) {
          continue
        }
        trackedCommandDecorations.delete(decorationId)
        model.deltaDecorations([decorationId], [])
        const resolvedPlan = plan ?? fallback?.(startOffset, endOffset) ?? null
        if (resolvedPlan) {
          applySourceCommandPlan(editor, model, source, resolvedPlan, applyPlanSelection)
        }
        return
      }
    } finally {
      if (trackedCommandDecorations.delete(decorationId)) {
        model.deltaDecorations([decorationId], [])
      }
    }
  }

  const normalizeOrderedLists = (): void => {
    void runTrackedCommand('normalizeOrderedLists')
  }

  const disposables: monaco.IDisposable[] = [
    ...(pageBreakShortcut ? [editor.addAction({
      id: 'tylina.typst.insert-line-after-or-page-break',
      label: 'Insert list item or page break',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter],
      run: () => runTrackedCommand('insertLineAfterOrPageBreak')
    })] : []),
    editor.addAction({
      id: 'tylina.typst.indent-lines',
      label: 'Indent lines',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.BracketRight],
      keybindingContext: '!suggestWidgetVisible',
      run: () => runTrackedCommand('indentLines')
    }),
    editor.addAction({
      id: 'tylina.typst.outdent-lines',
      label: 'Outdent lines',
      keybindings: [monaco.KeyMod.CtrlCmd | monaco.KeyCode.BracketLeft],
      keybindingContext: '!suggestWidgetVisible',
      run: () => runTrackedCommand('outdentLines')
    }),
    editor.onDidCompositionStart(() => {
      composing = true
      plainEnterPending = false
    }),
    editor.onDidCompositionEnd(() => {
      composing = false
    }),
    editor.onKeyDown((event) => {
      if (composing || event.browserEvent.isComposing) return

      const pairedMarkerCommand = createPairedMarkerCommand(event.browserEvent.key)
      const selection = editor.getSelection()
      if (
        pairedMarkerCommand &&
        selection &&
        !selection.isEmpty() &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !isSuggestWidgetVisible(editor)
      ) {
        event.preventDefault()
        event.stopPropagation()
        void runTrackedCommand(pairedMarkerCommand, undefined, true)
        return
      }

      if (
        event.keyCode === monaco.KeyCode.Enter &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        (
          (continueListOnEnter && !event.shiftKey) ||
          (continueListOnShiftEnter && event.shiftKey)
        ) &&
        !isSuggestWidgetVisible(editor)
      ) {
        plainEnterPending = true
        return
      }

      if (
        event.keyCode === monaco.KeyCode.Tab &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey &&
        !isSuggestWidgetVisible(editor)
      ) {
        event.preventDefault()
        event.stopPropagation()
        const indent = !event.shiftKey
        void runTrackedCommand(
          indent ? 'indentList' : 'outdentList',
          (start, end) => createFallbackTabIndentPlan(model, start, end, indent)
        )
        return
      }

      if (
        event.altKey &&
        (event.keyCode === monaco.KeyCode.UpArrow ||
          event.keyCode === monaco.KeyCode.DownArrow)
      ) {
        normalizeAfterEdit = true
      }
    }),
    editor.onDidChangeModelContent((event) => {
      if (plainEnterPending) {
        plainEnterPending = false
        if (event.changes.some((change) => change.text.includes('\n'))) {
          queueMicrotask(enqueueEnterAtCaret)
        }
      }
      if (normalizeAfterEdit) {
        normalizeAfterEdit = false
        queueMicrotask(normalizeOrderedLists)
      }
    })
  ]

  return [{
    dispose() {
      disposed = true
      for (const disposable of disposables) disposable.dispose()
      for (const pending of [...pendingEnters]) removeEnter(pending)
      for (const decorationId of trackedCommandDecorations) {
        model.deltaDecorations([decorationId], [])
      }
      trackedCommandDecorations.clear()
    }
  }]
}

function createPairedMarkerCommand(key: string): SourceCommandKind | null {
  return key === '*'
    ? 'toggleStrong'
    : key === '_'
      ? 'toggleEmphasis'
      : key === '`'
        ? 'toggleRaw'
        : null
}

export function applySourceCommandPlan(
  editor: monaco.editor.IStandaloneCodeEditor,
  model: monaco.editor.ITextModel,
  expectedSource: string,
  plan: SourceCommandPlan,
  applySelection: boolean
): boolean {
  if (model.getValue() !== expectedSource || !isValidPlan(plan, expectedSource.length)) {
    return false
  }
  const preservedSelection = applySelection ? null : editor.getSelection()
  const preservedStart = preservedSelection
    ? model.getOffsetAt(preservedSelection.getStartPosition())
    : null
  const preservedEnd = preservedSelection
    ? model.getOffsetAt(preservedSelection.getEndPosition())
    : null
  const edits = plan.edits.map((edit) => ({
    range: monaco.Range.fromPositions(
      model.getPositionAt(edit.startOffset),
      model.getPositionAt(edit.endOffset)
    ),
    text: edit.replacement,
    forceMoveMarkers: true
  }))
  if (applySelection) editor.pushUndoStop()
  if (!editor.executeEdits('tylina.typst-editing', edits)) return false
  if (applySelection) {
    editor.setSelection(monaco.Selection.fromPositions(
      model.getPositionAt(plan.selectionStartOffset),
      model.getPositionAt(plan.selectionEndOffset)
    ))
    editor.pushUndoStop()
  } else if (preservedStart !== null && preservedEnd !== null) {
    const collapsed = preservedStart === preservedEnd
    editor.setSelection(monaco.Selection.fromPositions(
      model.getPositionAt(transformOffsetForEdits(
        preservedStart,
        plan.edits,
        collapsed ? 'right' : 'left'
      )),
      model.getPositionAt(transformOffsetForEdits(preservedEnd, plan.edits, 'right'))
    ))
  }
  return true
}

function createFallbackTabIndentPlan(
  model: monaco.editor.ITextModel,
  startOffset: number,
  endOffset: number,
  indent: boolean
): SourceCommandPlan | null {
  const source = model.getValue()
  if (startOffset < 0 || endOffset < startOffset || endOffset > source.length) return null
  if (indent && startOffset === endOffset) {
    const position = model.getPositionAt(startOffset)
    const width = 2 - ((position.column - 1) % 2)
    return {
      edits: [{
        startOffset,
        endOffset,
        replacement: ' '.repeat(width)
      }],
      selectionStartOffset: startOffset + width,
      selectionEndOffset: startOffset + width
    }
  }

  const startLine = model.getPositionAt(startOffset).lineNumber
  const endPosition = model.getPositionAt(endOffset)
  const endLine = endOffset > startOffset && endPosition.column === 1
    ? Math.max(startLine, endPosition.lineNumber - 1)
    : endPosition.lineNumber
  const edits: SourceCommandPlan['edits'] = []
  for (let lineNumber = startLine; lineNumber <= endLine; lineNumber += 1) {
    const lineStart = model.getOffsetAt({ lineNumber, column: 1 })
    if (indent) {
      edits.push({ startOffset: lineStart, endOffset: lineStart, replacement: '  ' })
      continue
    }
    const line = model.getLineContent(lineNumber)
    const remove = line.startsWith('\t')
      ? 1
      : line.startsWith('  ')
        ? 2
        : line.startsWith(' ')
          ? 1
          : 0
    if (remove > 0) {
      edits.push({ startOffset: lineStart, endOffset: lineStart + remove, replacement: '' })
    }
  }
  if (edits.length === 0) return null
  const collapsed = startOffset === endOffset
  return {
    edits,
    selectionStartOffset: transformOffsetForEdits(
      startOffset,
      edits,
      collapsed ? 'right' : 'left'
    ),
    selectionEndOffset: transformOffsetForEdits(endOffset, edits, 'right')
  }
}

function transformOffsetForEdits(
  offset: number,
  edits: SourceCommandPlan['edits'],
  affinity: 'left' | 'right'
): number {
  let delta = 0
  for (const edit of [...edits].sort((left, right) => left.startOffset - right.startOffset)) {
    if (
      offset < edit.startOffset ||
      (offset === edit.startOffset && (affinity === 'left' || edit.endOffset > edit.startOffset))
    ) break
    if (offset <= edit.endOffset) {
      return edit.startOffset + delta + (
        offset === edit.endOffset
          ? edit.replacement.length
          : Math.min(offset - edit.startOffset, edit.replacement.length)
      )
    }
    delta += edit.replacement.length - (edit.endOffset - edit.startOffset)
  }
  return offset + delta
}

function isSuggestWidgetVisible(editor: monaco.editor.IStandaloneCodeEditor): boolean {
  return Boolean(
    editor.getDomNode()?.querySelector('.suggest-widget.visible') ||
      document.querySelector('.suggest-widget.visible')
  )
}

function isValidPlan(plan: SourceCommandPlan, sourceLength: number): boolean {
  if (
    plan.selectionStartOffset < 0 ||
    plan.selectionEndOffset < plan.selectionStartOffset
  ) return false
  let previousEnd = 0
  for (const edit of [...plan.edits].sort((left, right) => left.startOffset - right.startOffset)) {
    if (
      edit.startOffset < previousEnd ||
      edit.endOffset < edit.startOffset ||
      edit.endOffset > sourceLength
    ) return false
    previousEnd = edit.endOffset
  }
  const nextLength = sourceLength + plan.edits.reduce(
    (delta, edit) => delta + edit.replacement.length - (edit.endOffset - edit.startOffset),
    0
  )
  return plan.selectionEndOffset <= nextLength
}
