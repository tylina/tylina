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
  compositionCommitText
}: {
  inputType: string
  eventData: string
  currentValue: string
  compositionJustEnded: boolean
  compositionCommitText: string | null
  hasSourceSelection: boolean
}): DocumentInputBridgeNonComposingInputAction {
  const isExplicitCompositionInput = inputType.toLowerCase().includes('composition')
  const text = extractDocumentInputBridgeText({
    eventData,
    currentValue,
    preferEventData: isExplicitCompositionInput || compositionJustEnded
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
