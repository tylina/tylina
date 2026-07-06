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
      action: 'ignore'
    }

export function resolveDocumentInputBridgeNonComposingInput({
  inputType,
  eventData,
  currentValue,
  compositionJustEnded,
  compositionCommitText,
  compositionPreeditText = null
}: {
  inputType: string
  eventData: string
  currentValue: string
  compositionJustEnded: boolean
  compositionCommitText: string | null
  compositionPreeditText?: string | null
  hasSourceSelection: boolean
}): DocumentInputBridgeNonComposingInputAction {
  const isExplicitCompositionInput = inputType.toLowerCase().includes('composition')
  const stalePreeditStrippedValue = stripStaleCompositionPreeditPrefix({
    currentValue,
    compositionJustEnded,
    compositionPreeditText
  })
  const text = extractDocumentInputBridgeText({
    eventData,
    currentValue: stripStaleCompositionCommitPrefix({
      currentValue: stalePreeditStrippedValue,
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

function stripStaleCompositionPreeditPrefix({
  currentValue,
  compositionJustEnded,
  compositionPreeditText
}: {
  currentValue: string
  compositionJustEnded: boolean
  compositionPreeditText: string | null
}): string {
  if (
    !compositionJustEnded ||
    !compositionPreeditText ||
    !currentValue.startsWith(compositionPreeditText) ||
    currentValue === compositionPreeditText
  ) {
    return currentValue
  }

  return currentValue.slice(compositionPreeditText.length)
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
