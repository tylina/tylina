import type { KeyboardEvent } from 'react'
import type { SourceCommandKind } from '@tylina/document-intelligence'

import type { DocumentEnterBehavior } from '@tylina/editor-host/editor-settings'
import type { SourceCommandFallback } from '../editor/source-command'
import type { DocumentTargetResolutionController } from './use-document-target-resolution'
import {
  createDocumentInlineStyleShortcut,
  createDocumentNavigationShortcut,
  isDocumentEnterKeyEvent,
  isDocumentInsertLineBelowShortcut,
  isDocumentWordDeletionShortcut,
  isExpandSelectionShortcut,
  isNativeCompositionKeyEvent,
  isRedoShortcut,
  isSelectAllShortcut,
  isShrinkSelectionShortcut,
  isSourceLensKeyboardEventTarget,
  isUndoShortcut,
  type KeyboardShortcutPlatform
} from './keyboard-shortcuts'
import { isPendingAnchoredSourceLensTriggerKey } from '../source-lens/app-bridge'
import { isNativeSourceHandoffKey } from '../source-lens/input-handoff'

export interface DocumentKeyboardControls {
  platform: KeyboardShortcutPlatform
  selectionKind: DocumentKeyboardSelectionKind
  documentEnterBehavior: DocumentEnterBehavior
  hasSourceLens: boolean
  history(direction: 'undo' | 'redo'): void
  sourceCommands: {
    execute(command: SourceCommandKind, fallback?: SourceCommandFallback): unknown
    insertLineBelow(text: '\n' | '\n\n'): unknown
    insertBreak(kind: 'line' | 'paragraph'): unknown
    insertText(text: string): unknown
    isInlineRawInputActive(): boolean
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
    cancel(): void
    handlePendingKey(
      event: KeyboardEvent<HTMLElement>,
      platform: KeyboardShortcutPlatform
    ): 'prevent-default' | 'allow-native' | null
    openPendingTrigger(key: '$' | '#' | '@'): boolean
    insertQueuedText(text: string): boolean
    openLabelTrigger(): boolean
    openDocumentTarget(): boolean
    openSelection(): void
  }
  expandSelection(): unknown
  shrinkSelection(): unknown
  selectAll(): unknown
  dismissInlineMarkupSource?(): boolean
}

export type DocumentKeyboardSelectionKind =
  | 'none'
  | 'caret'
  | 'text-selection'
  | 'structure-selection'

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
  // Lens activation can occur while earlier bridge input is still in the FIFO.
  // New keys must join that same queue until it has handed off every accepted edit.
  if (controls.hasSourceLens && event.key !== 'Escape' &&
    controls.targetResolution.hasPendingDocumentAction()) {
    if (isNativeSourceHandoffKey(event, controls.platform)) return
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(
      () => undefined,
      () => controls.sourceLens.handlePendingKey(event, controls.platform)
    )
    return
  }
  const pendingSourceLensKey = controls.sourceLens.handlePendingKey(
    event,
    controls.platform
  )
  if (pendingSourceLensKey) {
    if (pendingSourceLensKey === 'prevent-default') event.preventDefault()
    return
  }
  if (controls.hasSourceLens) {
    if (event.key === 'Escape') {
      event.preventDefault()
      controls.sourceLens.cancel()
    } else {
      event.preventDefault()
      if (
        event.key.length === 1 &&
        !event.altKey &&
        !event.ctrlKey &&
        !event.metaKey
      ) {
        controls.sourceLens.insertQueuedText(event.key)
      }
    }
    return
  }
  if (
    controls.targetResolution.hasPendingDocumentAction() &&
    event.key === 'Escape'
  ) {
    event.preventDefault()
    controls.targetResolution.cancelPendingDocumentCommands()
    return
  }
  if (
    event.key === 'Escape' &&
    controls.dismissInlineMarkupSource?.()
  ) {
    event.preventDefault()
    return
  }
  const handoff = () => controls.sourceLens.handlePendingKey(event, controls.platform)
  if (isUndoShortcut(event, controls.platform)) {
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      controls.history('undo')
    }, handoff)
    return
  }
  if (isRedoShortcut(event, controls.platform)) {
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      controls.history('redo')
    }, handoff)
    return
  }
  if (isSelectAllShortcut(event, controls.platform)) {
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(controls.selectAll, handoff)
    return
  }
  const hasSourceSelection = controls.selectionKind !== 'none'
  const hasExpandedSourceSelection =
    controls.selectionKind === 'text-selection' ||
    controls.selectionKind === 'structure-selection'
  const inlineStyle = createDocumentInlineStyleShortcut(event, controls.platform)
  if (inlineStyle && hasSourceSelection) {
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(() =>
      controls.targetResolution.toggleDocumentInlineStyle(inlineStyle), handoff)
    return
  }
  if (
    isDocumentInsertLineBelowShortcut(event, controls.platform) &&
    hasSourceSelection
  ) {
    event.preventDefault()
    const text =
      event.shiftKey || controls.documentEnterBehavior === 'line-break'
        ? '\n'
        : '\n\n'
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      controls.sourceCommands.insertLineBelow(text)
    }, handoff)
    return
  }
  if (
    hasSourceSelection &&
    isDocumentIndentShortcut(event, controls.platform)
  ) {
    event.preventDefault()
    const command = event.key === '[' ? 'outdentLines' : 'indentLines'
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      controls.sourceCommands.execute(command)
    }, handoff)
    return
  }
  if (isExpandSelectionShortcut(event, controls.platform)) {
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(
      controls.expandSelection, handoff
    )
    return
  }
  if (isShrinkSelectionShortcut(event, controls.platform)) {
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(
      controls.shrinkSelection, handoff
    )
    return
  }
  const navigation = createDocumentNavigationShortcut(event, controls.platform)
  if (navigation && hasSourceSelection) {
    event.preventDefault()
    if (navigation.extendSelection) {
      controls.targetResolution.resolveDocumentSelectionMove(
        navigation.direction,
        navigation.granularity,
        handoff
      )
      return
    }
    controls.targetResolution.resolveDocumentTargetMove(
      navigation.direction,
      navigation.granularity,
      undefined, handoff
    )
    return
  }
  if (
    isPendingAnchoredSourceLensTriggerKey(event.key) &&
    !event.altKey &&
    !event.ctrlKey &&
    !event.metaKey &&
    !controls.sourceCommands.isInlineRawInputActive() &&
    !controls.hasSourceLens
  ) {
    event.preventDefault()
    const key = event.key
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      if (
        !controls.sourceCommands.isProgressiveInputActive() &&
        !controls.hasSourceLens &&
        controls.sourceLens.openPendingTrigger(key)
      ) {
        return
      }
      controls.sourceCommands.insertText(key)
    }, () => controls.sourceLens.insertQueuedText(key))
    return
  }
  if (
    isDocumentWordDeletionShortcut(event, controls.platform) &&
    hasSourceSelection
  ) {
    event.preventDefault()
    controls.targetResolution.resolveDocumentDeletion(
      event.key === 'Backspace' ? 'backspace' : 'delete',
      'word', handoff
    )
    return
  }
  if (
    event.altKey ||
    event.ctrlKey ||
    event.metaKey ||
    !hasSourceSelection
  ) {
    return
  }
  if (event.key === 'Tab') {
    event.preventDefault()
    const shiftKey = event.shiftKey
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      controls.sourceCommands.execute(
        shiftKey ? 'outdentList' : 'indentList',
        { kind: 'tab', indent: !shiftKey }
      )
    }, handoff)
    return
  }
  if (
    event.key === '<' &&
    !controls.sourceCommands.isInlineRawInputActive() &&
    !controls.hasSourceLens
  ) {
    event.preventDefault()
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      if (controls.sourceCommands.isProgressiveInputActive()) {
        controls.sourceCommands.insertText('<')
        return
      }
      if (!controls.sourceLens.openLabelTrigger()) {
        return controls.targetResolution.resolveLabelAttachTrigger()
      }
    }, () => controls.sourceLens.insertQueuedText('<'))
    return
  }
  if (event.key === 'Backspace') {
    event.preventDefault()
    if (controls.sourceCommands.deleteProgressiveInputBackward()) {
      return
    }
    controls.targetResolution.resolveDocumentDeletion('backspace', 'character', handoff)
    return
  }
  if (event.key === 'Delete') {
    event.preventDefault()
    controls.targetResolution.resolveDocumentDeletion('delete', 'character', handoff)
    return
  }
  if (isDocumentEnterKeyEvent(event)) {
    event.preventDefault()
    const shiftKey = event.shiftKey
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      routeDocumentEnter(shiftKey, controls)
    }, handoff)
    return
  }
  if (event.key === '*' || event.key === '_' || event.key === '`') {
    event.preventDefault()
    const key = event.key
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      const hasExpandedSelection =
        controls.selectionKind === 'text-selection' ||
        controls.selectionKind === 'structure-selection'
      if (hasExpandedSelection) {
        return controls.targetResolution.toggleDocumentInlineStyle(
          key === '*' ? 'strong' : key === '_' ? 'emph' : 'raw'
        )
      } else {
        controls.sourceCommands.insertText(key)
      }
    }, () => controls.sourceLens.insertQueuedText(key))
    return
  }
  if (event.key.length === 1) {
    event.preventDefault()
    const text = event.key
    controls.targetResolution.runAfterPendingDocumentCommands(() => {
      controls.sourceCommands.insertText(text)
    }, () => controls.sourceLens.insertQueuedText(text))
  }
}

function routeDocumentEnter(
  shiftKey: boolean,
  controls: DocumentKeyboardControls
): void {
  if (controls.sourceCommands.isProgressiveInputActive()) {
    controls.sourceCommands.insertBreak(
      shiftKey || controls.documentEnterBehavior === 'line-break'
        ? 'line'
        : 'paragraph'
    )
    return
  }
  if (shiftKey) {
    if (controls.selectionKind === 'caret' || controls.selectionKind === 'text-selection') {
      controls.sourceCommands.insertBreak('line')
    }
    return
  }
  if (controls.sourceLens.openDocumentTarget()) {
    return
  }
  if (
    controls.selectionKind === 'text-selection' ||
    controls.selectionKind === 'structure-selection'
  ) {
    controls.sourceLens.openSelection()
    return
  }
  controls.sourceCommands.insertBreak(
    controls.documentEnterBehavior === 'paragraph-break'
      ? 'paragraph'
      : 'line'
  )
}

function isDocumentIndentShortcut(
  event: KeyboardEvent<HTMLElement>,
  platform: KeyboardShortcutPlatform
): boolean {
  return (
    !event.shiftKey &&
    (
      platform === 'mac'
        ? event.metaKey && !event.altKey && !event.ctrlKey
        : event.ctrlKey && !event.altKey && !event.metaKey
    ) &&
    (event.key === '[' || event.key === ']')
  )
}
