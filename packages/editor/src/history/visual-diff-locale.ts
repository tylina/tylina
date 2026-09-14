import type { useI18n } from '../app/locale'
import type { WorkspaceHistoryVisualDiffUnavailableReason } from './visual-diff'

export function translateVisualDiffUnavailableReason(
  reason: WorkspaceHistoryVisualDiffUnavailableReason,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (reason === 'not-typst') return t('history.visualUnavailable.notTypst')
  if (reason === 'provider-unavailable') {
    return t('history.visualUnavailable.provider')
  }
  if (reason === 'no-visible-changes') {
    return t('history.visualUnavailable.noVisibleChanges')
  }
  return t('history.visualUnavailable.preview')
}
