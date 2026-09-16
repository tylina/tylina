import type { DocumentEvaluation } from '@tylina/document-intelligence'

import type { ExportSettings } from './model'

export async function serializeDocumentEvaluation(
  evaluation: DocumentEvaluation,
  settings: Pick<ExportSettings, 'evalFormat' | 'evalPretty'>
): Promise<string> {
  if (settings.evalFormat === 'json') {
    return JSON.stringify(evaluation.value, null, settings.evalPretty ? 2 : undefined)
  }

  const { stringify } = await import('yaml')
  return stringify(evaluation.value, { indentSeq: false })
}
