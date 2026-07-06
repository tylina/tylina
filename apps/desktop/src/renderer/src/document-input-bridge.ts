export type DocumentInputBridgeNonComposingInputAction =
  | {
      action: 'insert-text'
      text: string
    }
  | {
      action: 'commit-composition'
      text: string
    }
  | {
      action: 'cancel-composition'
    }
  | {
      action: 'dedupe-composition-commit'
    }
  | {
      action: 'ignore-active-composition-input'
    }
  | {
      action: 'ignore'
    }

export function resolveDocumentInputBridgeNonComposingInput({
  inputType,
  eventData,
  currentValue,
  compositionActive = false,
  compositionJustEnded,
  compositionCommitText
}: {
  inputType: string
  eventData: string
  currentValue: string
  compositionActive?: boolean
  compositionJustEnded: boolean
  compositionCommitText: string | null
  hasSourceSelection: boolean
}): DocumentInputBridgeNonComposingInputAction {
  const isExplicitCompositionInput = inputType.toLowerCase().includes('composition')

  if (compositionActive && !compositionJustEnded && !isExplicitCompositionInput) {
    return { action: 'ignore-active-composition-input' }
  }

  const text = extractDocumentInputBridgeText({
    eventData,
    currentValue: stripStaleCompositionCommitPrefix({
      currentValue,
      compositionJustEnded,
      compositionCommitText,
      isExplicitCompositionInput
    }),
    preferEventData:
      isExplicitCompositionInput ||
      (compositionJustEnded && eventData !== compositionCommitText)
  })
  const isCommitEcho =
    compositionJustEnded &&
    compositionCommitText !== null &&
    text === compositionCommitText

  if (!text) {
    return isExplicitCompositionInput ? { action: 'cancel-composition' } : { action: 'ignore' }
  }

  if (isCommitEcho || (isExplicitCompositionInput && compositionCommitText !== null)) {
    return { action: 'dedupe-composition-commit' }
  }

  if (isExplicitCompositionInput) {
    return {
      action: 'commit-composition',
      text
    }
  }

  return {
    action: 'insert-text',
    text
  }
}

function stripStaleCompositionCommitPrefix({
  currentValue,
  compositionJustEnded,
  compositionCommitText,
  isExplicitCompositionInput
}: {
  currentValue: string
  compositionJustEnded: boolean
  compositionCommitText: string | null
  isExplicitCompositionInput: boolean
}): string {
  if (
    !compositionJustEnded ||
    isExplicitCompositionInput ||
    !compositionCommitText ||
    !currentValue.startsWith(compositionCommitText) ||
    currentValue === compositionCommitText
  ) {
    return currentValue
  }

  return currentValue.slice(compositionCommitText.length)
}

function extractDocumentInputBridgeText({
  eventData,
  currentValue,
  preferEventData
}: {
  eventData: string
  currentValue: string
  preferEventData: boolean
}): string {
  return preferEventData && eventData ? eventData : currentValue || eventData
}
