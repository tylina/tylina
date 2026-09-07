import { isCanonicalVirtualWorkspaceRelativePath } from './virtual-workspace-path'

export interface TylinaEditorContext {
  mainFile: string | null
  activeFile: string | null
  mode: 'document' | 'split' | 'source'
  surface: 'document' | 'source' | 'lens' | 'preamble'
  revision: number
  selectionStatus: 'available' | 'none' | 'unavailable'
  selection: {
    file: string
    kind: 'source' | 'draft'
    /** Zero-based UTF-16 offsets; end is exclusive. Draft offsets belong only to the transient editor. */
    start: number
    end: number
    text: string
    truncated: boolean
    sourceSha256: string | null
  } | null
}

export function normalizeEditorContext(value: unknown): TylinaEditorContext | null {
  if (!value || typeof value !== 'object') return null
  const c = value as Record<string, unknown>
  const path = (v: unknown) => typeof v === 'string' && v.length <= 8192 && isCanonicalVirtualWorkspaceRelativePath(v)
  const integer = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
  if (!(c.mainFile === null || path(c.mainFile)) || !(c.activeFile === null || path(c.activeFile)) ||
    !['document', 'split', 'source'].includes(String(c.mode)) ||
    !['document', 'source', 'lens', 'preamble'].includes(String(c.surface)) || !integer(c.revision) ||
    !['available', 'none', 'unavailable'].includes(String(c.selectionStatus))) return null
  let selection: TylinaEditorContext['selection'] = null
  if (c.selection !== null) {
    if (!c.selection || typeof c.selection !== 'object') return null
    const s = c.selection as Record<string, unknown>
    if (!path(s.file) || !['source', 'draft'].includes(String(s.kind)) || !integer(s.start) || !integer(s.end) ||
      s.end < s.start || typeof s.text !== 'string' || s.text.length > 32768 || typeof s.truncated !== 'boolean' ||
      (s.truncated ? s.text.length >= s.end - s.start : s.text.length !== s.end - s.start) ||
      !(s.sourceSha256 === null || (typeof s.sourceSha256 === 'string' && /^[a-f0-9]{64}$/.test(s.sourceSha256))) ||
      (s.kind === 'source' && s.sourceSha256 === null) || (s.kind === 'draft' && s.sourceSha256 !== null)) return null
    selection = { file: s.file as string, kind: s.kind as 'source' | 'draft', start: s.start, end: s.end,
      text: s.text, truncated: s.truncated, sourceSha256: s.sourceSha256 as string | null }
  }
  if ((c.selectionStatus === 'available') !== (selection !== null)) return null
  return { mainFile: c.mainFile as string | null, activeFile: c.activeFile as string | null,
    mode: c.mode as TylinaEditorContext['mode'], surface: c.surface as TylinaEditorContext['surface'],
    revision: c.revision, selectionStatus: c.selectionStatus as TylinaEditorContext['selectionStatus'], selection }
}
