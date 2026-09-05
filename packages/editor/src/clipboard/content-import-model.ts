import {
  CONTENT_INPUT_FORMATS,
  type ContentInputFormat,
  type ContentPastePlan
} from '@tylina/document-intelligence'

export { CONTENT_INPUT_FORMATS }
export type { ContentInputFormat }

export type ContentImportCandidates = Record<ContentInputFormat, string | null>

export interface ContentPasteSession {
  filePath: string
  start: number
  end: number
  activeFormat: ContentInputFormat
  detectedFormat: ContentInputFormat
  candidates: ContentImportCandidates
  origins?: Partial<Record<ContentInputFormat, string>>
}

export function createContentImportCandidates({
  plan,
  htmlSource = null,
  texSource = plan.texSource ?? null
}: {
  plan: ContentPastePlan
  htmlSource?: string | null
  texSource?: string | null
}): ContentImportCandidates {
  return {
    plain: plan.plainSource,
    markdown: plan.markdownSource,
    typst: plan.typstSource,
    html: htmlSource,
    tex: texSource
  }
}

export function resolvePreferredContentFormat({
  plan,
  candidates,
  typstSource,
  formatHint,
  codeEditorLanguage,
  codeEditor,
  preferHtml
}: {
  plan: ContentPastePlan
  candidates: ContentImportCandidates
  typstSource?: string
  formatHint?: ContentInputFormat
  codeEditorLanguage?: string
  codeEditor: boolean
  preferHtml: boolean
}): ContentInputFormat {
  const detected = resolveDetectedContentFormat({
    plan,
    typstSource,
    formatHint,
    codeEditorLanguage,
    codeEditor,
    preferHtml
  })
  if (candidates[detected] !== null) return detected
  return CONTENT_INPUT_FORMATS.find(
    (format) => candidates[format] !== null
  ) ?? 'plain'
}

export function resolveDetectedContentFormat({
  plan,
  typstSource,
  formatHint,
  codeEditorLanguage,
  codeEditor,
  preferHtml
}: {
  plan: ContentPastePlan
  typstSource?: string
  formatHint?: ContentInputFormat
  codeEditorLanguage?: string
  codeEditor: boolean
  preferHtml: boolean
}): ContentInputFormat {
  if (typstSource !== undefined) return 'typst'
  if (formatHint) return formatHint
  if (codeEditorLanguage) {
    if (codeEditorLanguage === 'typst') return 'typst'
    if (codeEditorLanguage === 'markdown' || codeEditorLanguage === 'md') {
      return 'markdown'
    }
    if (
      codeEditorLanguage === 'tex' || codeEditorLanguage === 'latex'
    ) {
      return 'tex'
    }
    return 'plain'
  }
  if (codeEditor) return 'plain'
  if (preferHtml) return 'html'
  return plan.detectedFormat
}

export function sourceForContentFormat(
  session: Pick<ContentPasteSession, 'candidates'>,
  format: ContentInputFormat
): string | null {
  return session.candidates[format]
}
