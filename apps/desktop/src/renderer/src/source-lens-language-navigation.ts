import {
  isLspRange,
  isRecord,
  localizeSourceLensLspRange,
  localizeSourceLensWorkspaceEdit,
  type SourceLensLanguageContext
} from './source-lens-language-context'

export function localizeSourceLensDefinitionResponse({
  context,
  lensUri,
  response
}: {
  context: SourceLensLanguageContext
  lensUri: string
  response: unknown
}): unknown[] {
  const targets = Array.isArray(response)
    ? response
    : isRecord(response)
      ? [response]
      : []
  return targets.flatMap((target) => {
    const localizedTarget = localizeSourceLensDefinitionTarget({
      context,
      lensUri,
      target
    })
    return localizedTarget ? [localizedTarget] : []
  })
}

export function localizeSourceLensReferenceLocationsResponse({
  context,
  lensUri,
  response
}: {
  context: SourceLensLanguageContext
  lensUri: string
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((location) => {
    const localizedLocation = localizeSourceLensLocation({
      context,
      lensUri,
      location
    })
    return localizedLocation ? [localizedLocation] : []
  })
}

export function localizeSourceLensDocumentSymbolsResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown[] {
  if (!Array.isArray(response)) {
    return []
  }

  return response.flatMap((symbol) =>
    localizeSourceLensDocumentSymbol({
      context,
      symbol
    })
  )
}

export function localizeSourceLensPrepareRenameResponse({
  context,
  response
}: {
  context: SourceLensLanguageContext
  response: unknown
}): unknown | null {
  if (isRecord(response) && isLspRange(response.range)) {
    const range = localizeSourceLensLspRange({
      context,
      range: response.range
    })
    return range ? { ...response, range } : null
  }

  if (isLspRange(response)) {
    return localizeSourceLensLspRange({
      context,
      range: response
    })
  }

  return null
}

export function localizeSourceLensRenameWorkspaceEdit({
  context,
  lensUri,
  edit
}: {
  context: SourceLensLanguageContext
  lensUri: string
  edit: unknown
}): Record<string, unknown> | null {
  return localizeSourceLensWorkspaceEdit({ context, lensUri, edit })
}

function localizeSourceLensDefinitionTarget({
  context,
  lensUri,
  target
}: {
  context: SourceLensLanguageContext
  lensUri: string
  target: unknown
}): Record<string, unknown> | null {
  if (!isRecord(target)) {
    return null
  }

  if (typeof target.targetUri === 'string') {
    if (target.targetUri !== context.document.uri || !isLspRange(target.targetRange)) {
      return null
    }

    const targetRange = localizeSourceLensLspRange({
      context,
      range: target.targetRange
    })
    if (!targetRange) {
      return null
    }

    const localized: Record<string, unknown> = {
      ...target,
      targetUri: lensUri,
      targetRange
    }
    localizeSourceLensOptionalTargetRange({
      context,
      source: target,
      target: localized,
      key: 'targetSelectionRange'
    })
    localizeSourceLensOptionalTargetRange({
      context,
      source: target,
      target: localized,
      key: 'originSelectionRange'
    })
    return localized
  }

  return localizeSourceLensLocation({ context, lensUri, location: target })
}

function localizeSourceLensDocumentSymbol({
  context,
  symbol
}: {
  context: SourceLensLanguageContext
  symbol: unknown
}): Record<string, unknown>[] {
  if (!isRecord(symbol)) {
    return []
  }

  const children = Array.isArray(symbol.children)
    ? symbol.children.flatMap((child) =>
        localizeSourceLensDocumentSymbol({
          context,
          symbol: child
        })
      )
    : []

  if (!isLspRange(symbol.range) || !isLspRange(symbol.selectionRange)) {
    return children
  }

  const range = localizeSourceLensLspRange({
    context,
    range: symbol.range
  })
  const selectionRange = localizeSourceLensLspRange({
    context,
    range: symbol.selectionRange
  })
  if (!range || !selectionRange) {
    return children
  }

  const localized: Record<string, unknown> = {
    ...symbol,
    range,
    selectionRange
  }
  if (children.length > 0) {
    localized.children = children
  } else {
    delete localized.children
  }
  return [localized]
}

function localizeSourceLensLocation({
  context,
  lensUri,
  location
}: {
  context: SourceLensLanguageContext
  lensUri: string
  location: unknown
}): Record<string, unknown> | null {
  if (!isRecord(location) || location.uri !== context.document.uri || !isLspRange(location.range)) {
    return null
  }

  const range = localizeSourceLensLspRange({
    context,
    range: location.range
  })
  return range ? { ...location, uri: lensUri, range } : null
}

function localizeSourceLensOptionalTargetRange({
  context,
  source,
  target,
  key
}: {
  context: SourceLensLanguageContext
  source: Record<string, unknown>
  target: Record<string, unknown>
  key: string
}): void {
  const range = source[key]
  if (!isLspRange(range)) {
    delete target[key]
    return
  }

  const localizedRange = localizeSourceLensLspRange({ context, range })
  if (localizedRange) {
    target[key] = localizedRange
  } else {
    delete target[key]
  }
}
