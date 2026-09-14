import type { TinymistExportResponse } from './export'

/** Validate the untrusted result returned by Tinymist export commands. */
export function normalizeTinymistExportResponse(value: unknown): TinymistExportResponse {
  if (!isRecord(value)) {
    throw new Error('Tinymist returned no export result')
  }

  if (Array.isArray(value.items)) {
    const totalPages = asNonNegativeInteger(value.totalPages ?? value.total_pages)
    const items = value.items.map((item) => {
      if (!isRecord(item)) {
        throw new Error('Tinymist returned an invalid paged export result')
      }
      return {
        page: asNonNegativeInteger(item.page),
        path: asNullableString(item.path),
        data: asNullableString(item.data)
      }
    })
    if (items.length === 0) throw new Error('Tinymist exported no pages')
    return { totalPages, items }
  }

  return {
    path: asNullableString(value.path),
    data: asNullableString(value.data)
  }
}

function asNullableString(value: unknown): string | null {
  if (value === null || value === undefined) return null
  if (typeof value !== 'string') throw new Error('Tinymist returned invalid export data')
  return value
}

function asNonNegativeInteger(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error('Tinymist returned invalid page metadata')
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
