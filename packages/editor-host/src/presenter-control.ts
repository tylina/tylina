/** Public commands use one-based physical pages and a controller-owned operation identity. */
export type PresenterControlRequest =
  | { action: 'state' }
  | { action: 'start'; page?: number }
  | { action: 'stop'; operationId: string }
  | { action: 'jump'; operationId: string; page: number }
export const PRESENTER_CONTROL_STAGES = ['unavailable', 'idle', 'user-action-required', 'preparing', 'active', 'error'] as const
export interface PresenterControlState {
  stage: typeof PRESENTER_CONTROL_STAGES[number]
  operationId: string | null
  page: number | null
  pageCount: number | null
  audienceFullscreen: boolean | null
  message: string | null
}
export type PresenterControl = (request: PresenterControlRequest, signal?: AbortSignal) => Promise<PresenterControlState>
const page = (value: unknown): value is number => Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 1000
const identity = (value: unknown): value is string => typeof value === 'string' && value.length > 0 && value.length <= 128
export function normalizePresenterControlRequest(value: unknown): PresenterControlRequest | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as Record<string, unknown>
  const keys = Object.keys(v)
  if (v.action === 'state' && keys.length === 1) return { action: 'state' }
  if (v.action === 'start' && keys.every((key) => key === 'action' || key === 'page') && (v.page === undefined || page(v.page))) {
    return v.page === undefined ? { action: 'start' } : { action: 'start', page: v.page }
  }
  if (!identity(v.operationId)) return null
  if (v.action === 'stop' && keys.every((key) => key === 'action' || key === 'operationId')) return { action: 'stop', operationId: v.operationId }
  if (v.action === 'jump' && page(v.page) && keys.every((key) => ['action', 'operationId', 'page'].includes(key))) {
    return { action: 'jump', operationId: v.operationId, page: v.page }
  }
  return null
}
export function normalizePresenterControlState(value: unknown): PresenterControlState | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const v = value as PresenterControlState
  if (!PRESENTER_CONTROL_STAGES.includes(v.stage) || (v.message !== null && (typeof v.message !== 'string' || v.message.length > 8192))) return null
  if (v.stage === 'unavailable' || v.stage === 'idle') {
    if (v.operationId !== null) return null
  } else if (!identity(v.operationId)) return null
  if (v.stage === 'active') {
    if (!page(v.page) || !page(v.pageCount) || v.page > v.pageCount || typeof v.audienceFullscreen !== 'boolean') return null
  } else if (v.page !== null || v.pageCount !== null || v.audienceFullscreen !== null) return null
  return { stage: v.stage, operationId: v.operationId, page: v.page, pageCount: v.pageCount,
    audienceFullscreen: v.audienceFullscreen, message: v.message }
}
