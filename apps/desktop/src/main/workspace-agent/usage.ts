import type { UsageUpdate } from '@agentclientprotocol/sdk'

import type {
  WorkspaceAgentUsage
} from '@tylina/editor-host/workspace-agent'

export function projectWorkspaceAgentUsage(
  update: UsageUpdate
): WorkspaceAgentUsage | null {
  if (!isSafeCount(update.used) || !isSafeCount(update.size)) return null
  return {
    used: update.used,
    size: update.size,
    cost: projectCost(update.cost)
  }
}

export function copyWorkspaceAgentUsage(
  usage: WorkspaceAgentUsage | null
): WorkspaceAgentUsage | null {
  return usage
    ? { ...usage, cost: usage.cost ? { ...usage.cost } : null }
    : null
}

function projectCost(
  cost: UsageUpdate['cost']
): WorkspaceAgentUsage['cost'] {
  if (
    !cost ||
    !Number.isFinite(cost.amount) ||
    cost.amount < 0 ||
    Math.abs(cost.amount) > Number.MAX_SAFE_INTEGER
  ) {
    return null
  }
  const currency = normalizeCurrency(cost.currency)
  return currency ? { amount: cost.amount, currency } : null
}

function isSafeCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0
}

function normalizeCurrency(value: string): string | null {
  const currency = value.trim().toUpperCase()
  if (currency.length !== 3) return null
  for (const character of currency) {
    if (character < 'A' || character > 'Z') return null
  }
  return currency
}
