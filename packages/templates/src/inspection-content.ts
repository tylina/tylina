import { TEMPLATE_INSPECTION_SECTIONS, type TemplateInspectionRequest, type TemplateInspectionText } from '@tylina/templates/inspection'

export const MAX_INSPECTION_TEXT_BYTES = 64 * 1_024
export const MAX_INSPECTION_IMAGE_BYTES = 2 * 1_024 * 1_024
export const MAX_INSPECTION_FILES = 256
export const MAX_INSPECTION_DEPTH = 16
export const DOCUMENTATION_FILE_NAMES = ['README.md', 'README.typ', 'README', 'theme.md'] as const

export function requireInspectionRequest(request: TemplateInspectionRequest): void {
  if (!request.spec || request.spec.length > 512 || !Array.isArray(request.include) ||
    !request.include.length || request.include.length > TEMPLATE_INSPECTION_SECTIONS.length ||
    new Set(request.include).size !== request.include.length ||
    request.include.some((section) => !TEMPLATE_INSPECTION_SECTIONS.includes(section))) {
    throw new Error('Invalid template inspection request')
  }
}

export function templateInspectionText({ path, mediaType, bytes, sha256, prefix }: {
  path: string
  mediaType: TemplateInspectionText['mediaType']
  bytes: number
  sha256: string
  prefix: Uint8Array
}): TemplateInspectionText {
  const bounded = prefix.subarray(0, MAX_INSPECTION_TEXT_BYTES)
  const truncated = bytes > bounded.length
  let content: string
  try { content = new TextDecoder('utf-8', { fatal: true }).decode(bounded, { stream: truncated }) }
  catch { throw new Error('Template inspection text is not valid UTF-8') }
  return { path, mediaType, bytes, sha256, content, truncated }
}
