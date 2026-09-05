import { describe, expect, test } from 'vitest'

import {
  applySourceLensPreviewDraft,
  applyRenderedSvgPages,
  createInitialEditorState,
  markEditorCompileFailed
} from '../../../../../../packages/editor/src/editor/state'
import type { SourceLensDraft } from '../../../../../../packages/editor/src/source-lens/model'
import {
  applySourceLensTextInput,
  canCommitSourceLensDraftValue,
  createSourceLensBackspaceKeyIntent,
  createSourceLensFinishDisposition,
  createSourceLensEnterKeyIntent,
  createSourceLensDraftSessionKey,
  hasSourceLensPreviewDraftForValue,
  hasSuccessfulSourceLensPreviewDraftForValue,
  shouldAutoTriggerSourceLensSuggest,
  shouldFinishSourceLensOnBoundaryArrow,
  shouldPublishSourceLensLocalValue,
  shouldRequestSourceLensBoundaryFinishAfterArrow
} from '../../../../../../packages/editor/src/source-lens/model'

import { createSourceRangeForOffsets } from './helpers'

describe('source lens session boundary', () => {
  test('commits only the exact current draft after its successful preview compile', () => {
    const source = 'Alpha $x$ Beta\n'
    const state = createInitialEditorState(source)
    const mathStart = source.indexOf('$x$')
    const draft: SourceLensDraft = {
      sessionId: 7,
      range: createSourceRangeForOffsets(state, mathStart, mathStart + '$x$'.length),
      value: '$x + y$',
      originalValue: '$x$',
      anchorBoxes: [],
      sourceRevision: state.workspace.sourceRevision,
      triggerKind: 'inline-math'
    }
    const compiling = applySourceLensPreviewDraft(state, {
      sessionId: 7,
      range: draft.range,
      replacement: draft.value
    })

    expect(hasSourceLensPreviewDraftForValue({ state: compiling, draft })).toBe(true)
    expect(hasSuccessfulSourceLensPreviewDraftForValue({ state: compiling, draft })).toBe(
      false
    )
    expect(createSourceLensFinishDisposition({ state: compiling, draft })).toBe('wait')
    expect(
      canCommitSourceLensDraftValue({
        draft,
        hasSuccessfulPreviewDraft: false
      })
    ).toBe(false)

    const successful = applyRenderedSvgPages(compiling, [{
      pageIndex: 0,
      pageSize: { width: 595, height: 842 },
      svg: '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
    }])
    expect(hasSuccessfulSourceLensPreviewDraftForValue({ state: successful, draft })).toBe(
      true
    )
    expect(createSourceLensFinishDisposition({ state: successful, draft })).toBe('commit')

    const newerDraft = { ...draft, value: '$x + y + z$' }
    expect(hasSourceLensPreviewDraftForValue({ state: successful, draft: newerDraft })).toBe(
      false
    )
    expect(createSourceLensFinishDisposition({ state: successful, draft: newerDraft })).toBe(
      'preview-and-wait'
    )
    expect(hasSourceLensPreviewDraftForValue({
      state: successful,
      draft: { ...draft, sessionId: 8 }
    })).toBe(false)
  })

  test('cancels an attempted finish when the exact current draft compile failed', () => {
    const source = 'Alpha $x$ Beta\n'
    const state = createInitialEditorState(source)
    const mathStart = source.indexOf('$x$')
    const draft: SourceLensDraft = {
      sessionId: 3,
      range: createSourceRangeForOffsets(state, mathStart, mathStart + '$x$'.length),
      value: '$x +$',
      originalValue: '$x$',
      anchorBoxes: [],
      sourceRevision: state.workspace.sourceRevision,
      triggerKind: 'inline-math'
    }
    const failed = markEditorCompileFailed(
      applySourceLensPreviewDraft(state, {
        sessionId: 3,
        range: draft.range,
        replacement: draft.value
      }),
      'failed to compile draft'
    )

    expect(hasSourceLensPreviewDraftForValue({ state: failed, draft })).toBe(true)
    expect(hasSuccessfulSourceLensPreviewDraftForValue({ state: failed, draft })).toBe(false)
    expect(createSourceLensFinishDisposition({ state: failed, draft })).toBe('cancel')
  })

  test('publishes changing Monaco values during IME without duplicating the final value', () => {
    expect(
      shouldPublishSourceLensLocalValue({
        applyingExternalChange: false,
        modelValue: '中',
        lastPublishedValue: ''
      })
    ).toBe(true)
    expect(
      shouldPublishSourceLensLocalValue({
        applyingExternalChange: false,
        modelValue: '中文',
        lastPublishedValue: '中'
      })
    ).toBe(true)
    expect(
      shouldPublishSourceLensLocalValue({
        applyingExternalChange: false,
        modelValue: '中文',
        lastPublishedValue: '中文'
      })
    ).toBe(false)
    expect(
      shouldPublishSourceLensLocalValue({
        applyingExternalChange: true,
        modelValue: 'external',
        lastPublishedValue: '中文'
      })
    ).toBe(false)
  })

  test('keeps source lens editor sessions stable while editing one draft', () => {
    const source = 'Alpha $x$ Beta\n'
    const rendered = applyRenderedSvgPages(createInitialEditorState(source), [
      {
        pageIndex: 0,
        pageSize: { width: 595, height: 842 },
        svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Alpha x Beta</text></svg>'
      }
    ])
    const mathStart = source.indexOf('$x$')
    const mathEnd = mathStart + '$x$'.length
    const range = createSourceRangeForOffsets(rendered, mathStart, mathEnd)
    const draft: SourceLensDraft = {
      range,
      value: '$x$',
      originalValue: '$x$',
      anchorBoxes: [{ pageIndex: 0, x: 120, y: 96, width: 12, height: 16 }],
      sourceRevision: rendered.workspace.sourceRevision,
      triggerKind: 'inline-math'
    }

    expect(createSourceLensDraftSessionKey({ ...draft, value: '$xy$' })).toBe(
      createSourceLensDraftSessionKey({ ...draft, languageVersion: 2 })
    )
    expect(createSourceLensDraftSessionKey({
      ...draft,
      range: createSourceRangeForOffsets(rendered, mathStart + 1, mathEnd)
    })).not.toBe(createSourceLensDraftSessionKey(draft))
    expect(createSourceLensDraftSessionKey({
      ...draft,
      sourceRevision: rendered.workspace.sourceRevision + 1
    })).not.toBe(createSourceLensDraftSessionKey(draft))
    expect(createSourceLensDraftSessionKey({ ...draft, sessionId: 1 })).not.toBe(
      createSourceLensDraftSessionKey({ ...draft, sessionId: 2 })
    )
  })

  test('auto-triggers Monaco suggestions only for semantic trigger lenses', () => {
    expect(shouldAutoTriggerSourceLensSuggest('code')).toBe(true)
    expect(shouldAutoTriggerSourceLensSuggest('reference')).toBe(true)
    expect(shouldAutoTriggerSourceLensSuggest('inline-math')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest('label')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest('invisible-source')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest('provider-coarse')).toBe(false)
    expect(shouldAutoTriggerSourceLensSuggest(undefined)).toBe(false)
  })

  test('finishes the source lens only when arrow keys leave a collapsed text boundary', () => {
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 0, end: 0 },
        key: 'ArrowLeft'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 3, end: 3 },
        key: 'ArrowLeft'
      })
    ).toBe(false)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 0, end: 2 },
        key: 'ArrowLeft'
      })
    ).toBe(false)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 10, end: 10 },
        key: 'ArrowRight'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 2, end: 2 },
        key: 'ArrowUp'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 8, end: 8 },
        key: 'ArrowUp'
      })
    ).toBe(false)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: 'alpha\nbeta',
        selection: { start: 8, end: 8 },
        key: 'ArrowDown'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: '$x$',
        selection: { start: 1, end: 1 },
        key: 'ArrowUp'
      })
    ).toBe(true)
    expect(
      shouldFinishSourceLensOnBoundaryArrow({
        value: '$x$',
        selection: { start: 1, end: 1 },
        key: 'ArrowDown'
      })
    ).toBe(true)
  })

  test('lets Monaco handle source lens arrow editing before requesting a boundary finish', () => {
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 1, end: 1 },
        afterSelection: { start: 2, end: 2 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false
      })
    ).toBe(false)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 3, end: 3 },
        afterSelection: { start: 3, end: 3 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false
      })
    ).toBe(true)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 0, end: 3 },
        afterSelection: { start: 3, end: 3 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false
      })
    ).toBe(false)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 3, end: 3 },
        afterSelection: { start: 3, end: 3 },
        key: 'ArrowRight',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: true,
        suggestWidgetVisible: false
      })
    ).toBe(false)
    expect(
      shouldRequestSourceLensBoundaryFinishAfterArrow({
        value: '$x$',
        beforeSelection: { start: 1, end: 1 },
        afterSelection: { start: 1, end: 1 },
        key: 'ArrowUp',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: true
      })
    ).toBe(false)
  })

  test('inserts a newline into the source lens draft at the current selection', () => {
    expect(
      applySourceLensTextInput({
        value: '#set text(size: 12pt)',
        selection: { start: 1, end: 1 },
        text: '\n'
      })
    ).toEqual({
      value: '#\nset text(size: 12pt)',
      selection: { start: 2, end: 2 }
    })

    expect(
      applySourceLensTextInput({
        value: '@old-label',
        selection: { start: 1, end: 'old'.length + 1 },
        text: '\n'
      })
    ).toEqual({
      value: '@\n-label',
      selection: { start: 2, end: 2 }
    })
  })

  test('routes platform line commands without reviving the old page-break shortcut', () => {
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false,
        platform: 'mac'
      })
    ).toBe('commit')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: true,
        platform: 'mac'
      })
    ).toBeNull()
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: true,
        shiftKey: false,
        suggestWidgetVisible: false,
        platform: 'mac'
      })
    ).toBe('insert-line-after')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: true,
        suggestWidgetVisible: false,
        platform: 'mac'
      })
    ).toBe('insert-newline')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: false,
        metaKey: true,
        shiftKey: true,
        suggestWidgetVisible: false,
        platform: 'mac'
      })
    ).toBe('insert-line-before')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false,
        platform: 'other'
      })
    ).toBe('insert-line-after')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: true,
        suggestWidgetVisible: false,
        platform: 'other'
      })
    ).toBe('insert-line-before')
    expect(
      createSourceLensEnterKeyIntent({
        key: 'Enter',
        altKey: false,
        ctrlKey: true,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false,
        platform: 'mac'
      })
    ).toBeNull()
    expect(
      createSourceLensEnterKeyIntent({
        key: 'a',
        altKey: false,
        ctrlKey: false,
        metaKey: false,
        shiftKey: false,
        suggestWidgetVisible: false,
        platform: 'mac'
      })
    ).toBeNull()
  })

  test('treats Backspace at a collapsed left boundary as a finish', () => {
    expect(
      createSourceLensBackspaceKeyIntent({
        key: 'Backspace',
        value: '',
        selection: { start: 0, end: 0 }
      })
    ).toBe('finish-left')
    expect(
      createSourceLensBackspaceKeyIntent({
        key: 'Backspace',
        value: '$x$',
        selection: { start: 0, end: 0 }
      })
    ).toBe('finish-left')
    expect(
      createSourceLensBackspaceKeyIntent({
        key: 'Backspace',
        value: '$x$',
        selection: { start: 0, end: 3 }
      })
    ).toBeNull()
    expect(
      createSourceLensBackspaceKeyIntent({
        key: 'Backspace',
        value: '$x$',
        selection: { start: 1, end: 1 }
      })
    ).toBeNull()
    expect(
      createSourceLensBackspaceKeyIntent({
        key: 'Delete',
        value: '',
        selection: { start: 0, end: 0 }
      })
    ).toBeNull()
  })
})
