import type { AppLocale, TranslationKey } from '@tylina/editor-host/locale'
import type { WorkspaceAgentUsage } from '@tylina/editor-host/workspace-agent'

export function createUsagePresentation(usage: WorkspaceAgentUsage, locale: AppLocale,
  t: (key: TranslationKey, values?: Record<string, string | number>) => string) {
  const localeName = locale === 'zh-CN' ? 'zh-CN' : 'en-US'
  const exact = new Intl.NumberFormat(localeName)
  const compact = new Intl.NumberFormat(localeName, { notation: 'compact', maximumFractionDigits: 1 })
  if (usage.kind === 'requests') {
    return {
      title: t('agent.requestUsageTitle'), contextTitle: t('agent.latestReportedRequest'), contextSummary: usage.last.model,
      accessibleSummary: t('agent.requestUsageAccessible', { input: exact.format(usage.last.input), output: exact.format(usage.last.output),
        total: exact.format(usage.session.total) }),
      compactSummary: compact.format(usage.session.total), percentage: null, level: 'normal' as const,
      note: usage.session.complete ? null : t('agent.requestUsageIncomplete'),
      details: [
        { label: t('agent.inputTokens'), value: exact.format(usage.last.input) },
        { label: t('agent.outputTokens'), value: exact.format(usage.last.output) },
        { label: t('agent.reportedSessionTokens'), value: exact.format(usage.session.total) },
        { label: t('agent.reportedRequests'), value: `${exact.format(usage.session.reported)} / ${exact.format(usage.session.attempts)}` }
      ]
    }
  }
  const percentage = usage.size > 0 ? Math.min(100, Math.max(0, Math.round(usage.used / usage.size * 100))) : null
  const remaining = usage.size > 0 ? Math.max(0, usage.size - usage.used) : null
  const cost = usage.cost ? `${usage.cost.currency} ${new Intl.NumberFormat(localeName, {
    maximumFractionDigits: 4, minimumFractionDigits: 2
  }).format(usage.cost.amount)}` : null
  const accessibleSummary = usage.size > 0 ? t('agent.usageAccessible', {
    used: exact.format(usage.used), size: exact.format(usage.size), remaining: exact.format(remaining ?? 0)
  }) : t('agent.usageAccessibleUnknown', { used: exact.format(usage.used) })
  return {
    title: t('agent.usageTitle'), contextTitle: t('agent.contextWindow'),
    accessibleSummary: cost ? `${accessibleSummary} · ${cost}` : accessibleSummary,
    compactSummary: percentage === null ? compact.format(usage.used) : `${percentage}%`,
    contextSummary: usage.size > 0 ? `${compact.format(usage.used)} / ${compact.format(usage.size)}` : t('agent.contextWindowUnavailable'),
    level: percentage !== null && percentage >= 90 ? 'critical' as const : percentage !== null && percentage >= 75 ? 'warning' as const : 'normal' as const,
    percentage, note: null,
    details: [
      { label: t('agent.tokensUsed'), value: exact.format(usage.used) },
      ...(remaining === null ? [] : [{ label: t('agent.tokensRemaining'), value: exact.format(remaining) }]),
      ...(cost === null ? [] : [{ label: t('agent.sessionCost'), value: cost }])
    ]
  }
}
