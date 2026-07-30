import type { KeyboardEvent } from 'react'
import type { SourceCommandKind } from '@tylina/document-intelligence'

import type { DocumentEnterBehavior } from '../../../shared/editor-settings'
import type { DocumentTargetResolutionController } from './use-document-target-resolution'
import {
  createDocumentArrowDirection,
  createDocumentInlineStyleShortcut,
  createDocumentPrimaryArrowGranularity,
  isDocumentArrowKey,
  isDocumentEnterKeyEvent,
  isDocumentInsertLineBelowShortcut,
  isDocumentPrimaryArrowShortcut,
  isDocumentWordBackspaceShortcut,
  isExpandSelectionShortcut,
  isNativeCompositionKeyEvent,
  isRedoShortcut,
  isSelectAllShortcut,
  isShrinkSelectionShortcut,
  isSourceLensKeyboardEventTarget,
  isUndoShortcut
} from './keyboard-shortcuts'
import { isPendingAnchoredSourceLensTriggerKey } from '../source-lens/app-bridge'

export interface DocumentKeyboardControls {
  hasSourceSelection: boolean
  hasExpandedSourceSelection: boolean
  hasDocumentTextSelection: boolean
  documentEnterBehavior: DocumentEnterBehavior
  hasSourceLens: boolean
  history(direction: 'undo' | 'redo'): void
  sourceCommands: {
    execute(command: SourceCommandKind): unknown
    insertLineBelow(text: '\n' | '\n\n'): unknown
    insertSoftLineBreak(): unknown
    insertText(text: string): unknown
    isProgressiveInputActive(): boolean
    deleteProgressiveInputBackward(): boolean
  }
  targetResolution: Pick<
    DocumentTargetResolutionController,
    | 'resolveDocumentTargetMove'
    | 'resolveDocumentSelectionMove'
    | 'resolveDocumentDeletion'
    | 'resolveLabelAttachTrigger'
    | 'cancelPendingDocumentCommands'
    | 'hasPendingDocumentAction'
    | 'runAfterPendingDocumentCommands'
    | 'toggleDocumentInlineStyle'
  >
  sourceLens: {
    activationPending(): boolean
    cancel(): void
    openPendingTrigger(key: '$' | '#' | '@'): boolean
    openLabelTrigger(): boolean
    openDocumentTarget(): boolean
    openSelection(): void
  }
  expandSelection(): void
  shrinkSelection(): void
  selectAll(): void
}

export function routeDocumentKeyboardEvent(
  event: KeyboardEvent<HTMLElement>,
  controls: DocumentKeyboardControls
): void {
  if (event.defaultPrevented || isNativeCompositionKeyEvent(event)) {
    return
  }
  if (isSourceLensKeyboardEventTarget(event)) {
    return
  }
  if (controls.hasSourceLens) {
    if (event.key === 'Escape') {
      event.preventDefault()
      controls.sourceLens.cancel()
    } else if (controls.sourceLens.activationPending()) {
      event.preventDefault()
    }
    return
  }
  if (controls.targetResolution.hasPendingDocumentAction()) {
    event.preventDefault()
    if (event.key === 'Escape') {
      controls.targetResolution.cancelPendingDocumentCommands()
    }
    return
  }
  if (isUndoShortcut(event)) {
    event.preventDefault()
    controls.history('undo')
    return
  }
  if (isRedoShortcut(event)) {
    event.preventDefault()
    controls.history('redo')
    return
  }
  if (isSelectAllShortcut(event)) {
    event.preventDefault()
    controls.selectAll()
    return
  }
  const inlineStyle = createDocumentInlineStyleShortcut(event)
  if (inlineStyle && controls.hasSourceSelection) {
    event.preventDefault()
    controls.targetResolution.toggleDocumentInlineStyle(inlineStyle)
    return
  }
  if (isDocumentInsertLineBelowShortcut(event) && controls.hasSourceSelection) {
    event.preventDefault()
    controls.sourceCommands.insertLineBelow(
      event.shiftKey || controls.documentEnterBehavior === 'line-break'
        ? '\n'
        : '\n\n'
    )
    return
  }
  if (
    controls.hasSourceSelection &&
    isDocumentIndentShortcut(event)
  ) {
    event.preventDefault()
    controls.sourceCommands.execute(
      event.key === '[' ? 'outdentLines' : 'indentLines'
    )
    return
  }
  if (isExpandSelectionShortcut(event)) {
    event.preventDefault()
    controls.expandSelection()
    return
  }
  if (isShrinkSelectionShortcut(event)) {
    event.preventDefault()
    controls.shrinkSelection()
    return
  }
  if (isDocumentPrimaryArrowShortcut(event) && controls.hasSourceSelection) {
    event.preventDefault()
    const direction = createDocumentArrowDirection(event.key)
    const granularity = createDocumentPrimaryArrowGranularity(event.key)
    if (event.shiftKey) {
      controls.targetResolution.resolveDocumentSelectionMove(direction, granularity)
      return
    }
    controls.targetResolution.resolveDocumentTargetMove(direction, granularity)
    return
  }
  if (
    isPendingAnchoredSourceLensTriggerKey(event.key) &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !controls.sourceCommands.isProgressiveInputActive() &&
    !controls.hasSourceLens &&
    controls.sourceLens.openPendingTrigger(event.key)
  ) {
    event.preventDefault()
    return
  }
  if (isDocumentWordBackspaceShortcut(event) && controls.hasSourceSelection) {
    event.preventDefault()
    controls.targetResolution.resolveDocumentDeletion('backspace', 'word')
    return
  }
  if (
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    !controls.hasSourceSelection
  ) {
    return
  }
  if (event.key === 'Tab') {
    event.preventDefault()
    controls.sourceCommands.execute(event.shiftKey ? 'outdentList' : 'indentList')
    return
  }
  if (event.key === '<' && !controls.hasSourceLens) {
    if (controls.sourceCommands.isProgressiveInputActive()) {
      event.preventDefault()
      controls.sourceCommands.insertText(event.key)
      return
    }
    event.preventDefault()
    if (!controls.sourceLens.openLabelTrigger()) {
      controls.targetResolution.resolveLabelAttachTrigger()
    }
    return
  }
  if (event.key === 'Backspace') {
    event.preventDefault()
    if (controls.sourceCommands.deleteProgressiveInputBackward()) {
      return
    }
    controls.targetResolution.resolveDocumentDeletion('backspace')
    return
  }
  if (event.key === 'Delete') {
    event.preventDefault()
    controls.targetResolution.resolveDocumentDeletion('delete')
    return
  }
  if (isDocumentEnterKeyEvent(event)) {
    event.preventDefault()
    const shiftKey = event.shiftKey
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      routeDocumentEnter(shiftKey, controls)
    })
    return
  }
  if (isDocumentArrowKey(event.key)) {
    event.preventDefault()
    const direction = createDocumentArrowDirection(event.key)
    if (event.shiftKey) {
      controls.targetResolution.resolveDocumentSelectionMove(direction)
      return
    }
    controls.targetResolution.resolveDocumentTargetMove(direction)
    return
  }
  if (event.key === '*' || event.key === '_' || event.key === '`') {
    event.preventDefault()
    if (controls.hasExpandedSourceSelection) {
      controls.targetResolution.toggleDocumentInlineStyle(
        event.key === '*' ? 'strong' : event.key === '_' ? 'emph' : 'raw'
      )
    } else {
      controls.sourceCommands.insertText(event.key)
    }
    return
  }
  if (event.key.length === 1) {
    event.preventDefault()
    controls.sourceCommands.insertText(event.key)
  }
}

function routeDocumentEnter(
  shiftKey: boolean,
  controls: DocumentKeyboardControls
): void {
  if (controls.sourceCommands.isProgressiveInputActive()) {
    controls.sourceCommands.insertText('\n')
    return
  }
  if (shiftKey) {
    if (
      controls.hasExpandedSourceSelection &&
      !controls.hasDocumentTextSelection
    ) {
      if (!controls.sourceLens.openDocumentTarget()) {
        controls.sourceLens.openSelection()
      }
    } else {
      controls.sourceCommands.insertSoftLineBreak()
    }
    return
  }
  if (controls.sourceLens.openDocumentTarget()) {
    return
  }
  if (controls.hasExpandedSourceSelection) {
    controls.sourceLens.openSelection()
    return
  }
  controls.sourceCommands.insertText(
    controls.documentEnterBehavior === 'paragraph-break' ? '\n\n' : '\n'
  )
}

function isDocumentIndentShortcut(event: KeyboardEvent<HTMLElement>): boolean {
  return (
    !event.altKey &&
    !event.shiftKey &&
    (event.metaKey || event.ctrlKey) &&
    (event.key === '[' || event.key === ']')
  )
}
