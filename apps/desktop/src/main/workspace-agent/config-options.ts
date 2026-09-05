import type { SessionConfigOption } from '@agentclientprotocol/sdk'

import {
  normalizeWorkspaceAgentId,
  type WorkspaceAgentSessionConfigOption,
  type WorkspaceAgentSessionConfigSelectItem,
  type WorkspaceAgentSessionConfigValue
} from '@tylina/editor-host/workspace-agent'

const MAX_CONFIG_OPTIONS = 32
const MAX_CONFIG_VALUES = 160
const MAX_CONFIG_NAME_LENGTH = 240
const MAX_CONFIG_DESCRIPTION_LENGTH = 2_000
const MAX_CONFIG_CATEGORY_LENGTH = 120

export function projectWorkspaceAgentConfigOptions(
  options: SessionConfigOption[] | null | undefined
): WorkspaceAgentSessionConfigOption[] {
  if (!options) return []
  const result: WorkspaceAgentSessionConfigOption[] = []
  const seen = new Set<string>()
  for (const option of options.slice(0, MAX_CONFIG_OPTIONS)) {
    const id = normalizeWorkspaceAgentId(option.id)
    if (!id || seen.has(id)) continue
    const common = {
      id,
      name: normalizeConfigText(option.name, id, MAX_CONFIG_NAME_LENGTH),
      description: normalizeOptionalConfigText(
        option.description,
        MAX_CONFIG_DESCRIPTION_LENGTH
      ),
      category: normalizeOptionalConfigText(
        option.category,
        MAX_CONFIG_CATEGORY_LENGTH
      )
    }
    if (option.type === 'boolean') {
      result.push({ ...common, type: 'boolean', currentValue: option.currentValue })
      seen.add(id)
      continue
    }
    const currentValue = normalizeWorkspaceAgentId(option.currentValue)
    const projectedOptions = projectSelectItems(option.options)
    if (!currentValue || countSelectValues(projectedOptions) === 0) continue
    result.push({
      ...common,
      type: 'select',
      currentValue,
      options: projectedOptions
    })
    seen.add(id)
  }
  return result
}

export function isWorkspaceAgentConfigValueAvailable(
  option: WorkspaceAgentSessionConfigOption,
  value: string | boolean
): boolean {
  if (option.type === 'boolean') return typeof value === 'boolean'
  if (typeof value !== 'string') return false
  return option.options.some((item) =>
    item.type === 'option'
      ? item.value === value
      : item.options.some((candidate) => candidate.value === value)
  )
}

function projectSelectItems(
  options: Extract<SessionConfigOption, { type: 'select' }>['options']
): WorkspaceAgentSessionConfigSelectItem[] {
  const result: WorkspaceAgentSessionConfigSelectItem[] = []
  const seen = new Set<string>()
  let remaining = MAX_CONFIG_VALUES
  for (const item of options) {
    if (remaining <= 0) break
    if ('value' in item) {
      const option = projectSelectValue(item, seen)
      if (!option) continue
      result.push({ type: 'option', ...option })
      remaining -= 1
      continue
    }
    const id = normalizeWorkspaceAgentId(item.group)
    if (!id) continue
    const groupOptions: WorkspaceAgentSessionConfigValue[] = []
    for (const value of item.options) {
      if (remaining <= 0) break
      const option = projectSelectValue(value, seen)
      if (!option) continue
      groupOptions.push(option)
      remaining -= 1
    }
    if (groupOptions.length > 0) {
      result.push({
        type: 'group',
        id,
        name: normalizeConfigText(item.name, id, MAX_CONFIG_NAME_LENGTH),
        options: groupOptions
      })
    }
  }
  return result
}

function projectSelectValue(
  option: {
    value: string
    name: string
    description?: string | null
  },
  seen: Set<string>
): WorkspaceAgentSessionConfigValue | null {
  const value = normalizeWorkspaceAgentId(option.value)
  if (!value || seen.has(value)) return null
  seen.add(value)
  return {
    value,
    name: normalizeConfigText(option.name, value, MAX_CONFIG_NAME_LENGTH),
    description: normalizeOptionalConfigText(
      option.description,
      MAX_CONFIG_DESCRIPTION_LENGTH
    )
  }
}

function countSelectValues(
  items: WorkspaceAgentSessionConfigSelectItem[]
): number {
  return items.reduce(
    (count, item) =>
      count + (item.type === 'option' ? 1 : item.options.length),
    0
  )
}

function normalizeConfigText(
  value: unknown,
  fallback: string,
  maxLength: number
): string {
  const normalized = typeof value === 'string'
    ? value.trim().slice(0, maxLength)
    : ''
  return normalized || fallback
}

function normalizeOptionalConfigText(
  value: unknown,
  maxLength: number
): string | null {
  if (typeof value !== 'string') return null
  return value.trim().slice(0, maxLength) || null
}
