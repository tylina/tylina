import type { EditorSettingsApi } from '@tylina/editor-host/editor-settings'

import { useAutomaticPreambleEntry } from './automatic-preamble-entry'
import { useDocumentBlockControlMode } from './document-block-controls'
import { useDocumentEnterBehavior } from './document-enter-behavior'
import { useExternalEditAnimationMode } from './external-edit-animation'
import { useMathConversionPreference } from './math-conversion'
import { useSmoothCaretAnimation } from './smooth-caret-animation'
import { useWhitespaceHintDisplay } from './whitespace-hints'

export function useAppEditingPreferences(editorSettings?: EditorSettingsApi) {
  const mathConversion = useMathConversionPreference(editorSettings)
  return {
    whitespaceHintDisplay: useWhitespaceHintDisplay(editorSettings),
    documentBlockControlMode: useDocumentBlockControlMode(editorSettings),
    documentEnterBehavior: useDocumentEnterBehavior(editorSettings),
    smoothCaretAnimationEnabled: useSmoothCaretAnimation(editorSettings),
    automaticPreambleEntryEnabled: useAutomaticPreambleEntry(editorSettings),
    externalEditAnimationMode: useExternalEditAnimationMode(editorSettings),
    mathConversionMode: mathConversion.mode,
    setMathConversionMode: mathConversion.setMode
  }
}
