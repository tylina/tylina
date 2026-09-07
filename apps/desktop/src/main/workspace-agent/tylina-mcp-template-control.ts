import {
  normalizePortableRelativePath
} from '@tylina/templates/node/directory-scaffold'
import type {
  TemplateInspectionSection
} from '@tylina/templates/node/registry'
import {
  TEMPLATE_INSPECTION_SECTIONS
} from '@tylina/templates/node/registry'
import {
  MAX_MCP_TEMPLATE_DESTINATION_LENGTH,
  MAX_MCP_TEMPLATE_FILTER_LENGTH,
  MAX_MCP_TEMPLATE_LIMIT,
  MAX_MCP_TEMPLATE_QUERY_LENGTH,
  MAX_MCP_TEMPLATE_SPEC_LENGTH,
  type TylinaMcpTemplateInspectRequest,
  type TylinaMcpTemplateInspectionResult,
  type TylinaMcpTemplateListRequest,
  type TylinaMcpTemplateListResult,
  type TylinaMcpTemplateMaterializationResult,
  type TylinaMcpTemplateMaterializeRequest
} from '@tylina/agent-tools/templates'

export type TylinaMcpTemplateControlRequest =
  | ({ kind: 'list-templates' } & TylinaMcpTemplateListRequest)
  | ({ kind: 'inspect-template' } & TylinaMcpTemplateInspectRequest)
  | ({ kind: 'materialize-template' } & TylinaMcpTemplateMaterializeRequest)

export type TylinaMcpTemplateControlResult =
  | {
      kind: 'list-templates'
      result: TylinaMcpTemplateListResult
    }
  | {
      kind: 'inspect-template'
      result: TylinaMcpTemplateInspectionResult
    }
  | {
      kind: 'materialize-template'
      result: TylinaMcpTemplateMaterializationResult
    }

export function normalizeTylinaMcpTemplateControlRequest(
  candidate: Record<string, unknown>
): TylinaMcpTemplateControlRequest | null {
  if (candidate.kind === 'list-templates') {
    const query = normalizeOptionalText(candidate.query, MAX_MCP_TEMPLATE_QUERY_LENGTH)
    const category = normalizeOptionalText(
      candidate.category,
      MAX_MCP_TEMPLATE_FILTER_LENGTH
    )
    const discipline = normalizeOptionalText(
      candidate.discipline,
      MAX_MCP_TEMPLATE_FILTER_LENGTH
    )
    if (
      query === undefined ||
      category === undefined ||
      discipline === undefined ||
      !Number.isInteger(candidate.offset) ||
      (candidate.offset as number) < 0 ||
      !Number.isInteger(candidate.limit) ||
      (candidate.limit as number) < 1 ||
      (candidate.limit as number) > MAX_MCP_TEMPLATE_LIMIT
    ) return null
    return {
      kind: 'list-templates',
      ...(query === null ? {} : { query }),
      ...(category === null ? {} : { category }),
      ...(discipline === null ? {} : { discipline }),
      offset: candidate.offset as number,
      limit: candidate.limit as number
    }
  }

  if (
    candidate.kind === 'inspect-template' &&
    isTemplateSpec(candidate.spec) &&
    Array.isArray(candidate.include) &&
    candidate.include.length > 0 &&
    candidate.include.length <= TEMPLATE_INSPECTION_SECTIONS.length &&
    candidate.include.every(isTemplateInspectionSection) &&
    new Set(candidate.include).size === candidate.include.length
  ) {
    return {
      kind: 'inspect-template',
      spec: candidate.spec,
      include: candidate.include as TemplateInspectionSection[]
    }
  }

  if (candidate.kind !== 'materialize-template' || !isTemplateSpec(candidate.spec)) {
    return null
  }
  if (candidate.destination === undefined) {
    return { kind: 'materialize-template', spec: candidate.spec }
  }
  if (
    typeof candidate.destination !== 'string' ||
    candidate.destination.length > MAX_MCP_TEMPLATE_DESTINATION_LENGTH
  ) return null
  try {
    const destination = normalizePortableRelativePath(
      candidate.destination,
      'Template destination',
      { allowRoot: true }
    )
    return { kind: 'materialize-template', spec: candidate.spec, destination }
  } catch {
    return null
  }
}

export function normalizeTylinaMcpTemplateControlResult(
  value: unknown
): TylinaMcpTemplateControlResult | null {
  if (!value || typeof value !== 'object') return null
  const candidate = value as Record<string, unknown>
  if (
    candidate.kind !== 'list-templates' &&
    candidate.kind !== 'inspect-template' &&
    candidate.kind !== 'materialize-template'
  ) return null
  if (!candidate.result || typeof candidate.result !== 'object') return null
  const result = candidate.result as Record<string, unknown>
  if (typeof result.available !== 'boolean') return null
  if (candidate.kind === 'list-templates') {
    return {
      kind: 'list-templates',
      result: candidate.result as TylinaMcpTemplateListResult
    }
  }
  if (candidate.kind === 'inspect-template') {
    return {
      kind: 'inspect-template',
      result: candidate.result as TylinaMcpTemplateInspectionResult
    }
  }
  return {
    kind: 'materialize-template',
    result: candidate.result as TylinaMcpTemplateMaterializationResult
  }
}

function normalizeOptionalText(
  value: unknown,
  maximumLength: number
): string | null | undefined {
  if (value === undefined) return null
  return typeof value === 'string' &&
    value.trim().length > 0 &&
    value.length <= maximumLength
    ? value
    : undefined
}

function isTemplateSpec(value: unknown): value is string {
  return typeof value === 'string' &&
    value.length > 0 &&
    value.length <= MAX_MCP_TEMPLATE_SPEC_LENGTH
}

function isTemplateInspectionSection(
  value: unknown
): value is TemplateInspectionSection {
  return typeof value === 'string' &&
    TEMPLATE_INSPECTION_SECTIONS.some((section) => section === value)
}
