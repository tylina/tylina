import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'
import {
  TYPST_PREVIEW_PACKAGE_INDEX_URL
} from '@tylina/templates/catalog'
import type { TemplateCatalogSnapshot } from '@tylina/templates/catalog'
import type {
  TemplateMaterializationRequest,
  TemplateMaterializationResult
} from '@tylina/templates/inspection'
import type {
  TemplateInspectionRequest,
  TemplateInspectionResult,
  TemplateInspectionSection,
  TemplateInspectionText
} from '@tylina/templates/inspection'

export const TYLINA_MCP_TEMPLATE_SOURCE = 'tylina-template-registry' as const
export const DEFAULT_MCP_TEMPLATE_LIMIT = 20
export const MAX_MCP_TEMPLATE_LIMIT = 50
export const MAX_MCP_TEMPLATE_QUERY_LENGTH = 256
export const MAX_MCP_TEMPLATE_FILTER_LENGTH = 128
export const MAX_MCP_TEMPLATE_DESTINATION_LENGTH = 4_096

const MAX_MCP_TEMPLATE_ERROR_LENGTH = 2_048
export const MAX_MCP_TEMPLATE_SPEC_LENGTH = 512
const MAX_MCP_TEMPLATE_NAMESPACE_LENGTH = 128
const MAX_MCP_TEMPLATE_NAME_LENGTH = 256
const MAX_MCP_TEMPLATE_VERSION_LENGTH = 128
const MAX_MCP_TEMPLATE_AUTHOR_COUNT = 16
const MAX_MCP_TEMPLATE_AUTHOR_LENGTH = 256
const MAX_MCP_TEMPLATE_LICENSE_LENGTH = 256
const MAX_MCP_TEMPLATE_DESCRIPTION_LENGTH = 512
const MAX_MCP_TEMPLATE_REPOSITORY_LENGTH = 2_048
const MAX_MCP_TEMPLATE_KEYWORD_COUNT = 32
const MAX_MCP_TEMPLATE_KEYWORD_LENGTH = 128
const MAX_MCP_TEMPLATE_CATEGORY_COUNT = 32
const MAX_MCP_TEMPLATE_CATEGORY_LENGTH = 128
const MAX_MCP_TEMPLATE_DISCIPLINE_COUNT = 32
const MAX_MCP_TEMPLATE_DISCIPLINE_LENGTH = 128
const MAX_MCP_TEMPLATE_PATH_LENGTH = 1_024
const MAX_MCP_TEMPLATE_THUMBNAIL_URL_LENGTH = 2_048

export type LoadTemplateCatalog = () => Promise<TemplateCatalogPackage[] | TemplateCatalogSnapshot>

export interface TylinaMcpTemplateListRequest {
  query?: string
  category?: string
  discipline?: string
  offset: number
  limit: number
}

export interface TylinaMcpTemplateSummary {
  source: TemplateCatalogPackage['source']
  spec: string
  namespace: string
  name: string
  version: string
  authors: string[]
  license: string
  description: string
  repository: string
  keywords: string[]
  categories: string[]
  disciplines: string[]
  updatedAt: number | null
  template: {
    path: string
    entrypoint: string
  }
  thumbnailUrl: string | null
  metadataTruncated?: true
}

export interface TylinaMcpTemplateList {
  available: true
  source: typeof TYLINA_MCP_TEMPLATE_SOURCE
  sourceUrl: typeof TYPST_PREVIEW_PACKAGE_INDEX_URL
  catalogCount: number
  matchedCount: number
  offset: number
  limit: number
  returnedCount: number
  nextOffset?: number
  templates: TylinaMcpTemplateSummary[]
  unavailableSources?: TemplateCatalogPackage['source'][]
}

export interface TylinaMcpTemplateListFailure {
  available: false
  source: typeof TYLINA_MCP_TEMPLATE_SOURCE
  sourceUrl: typeof TYPST_PREVIEW_PACKAGE_INDEX_URL
  error: string
}

export type TylinaMcpTemplateListResult =
  | TylinaMcpTemplateList
  | TylinaMcpTemplateListFailure

export interface TylinaMcpTemplateInspectRequest {
  spec: string
  include: TemplateInspectionSection[]
}

export interface TylinaMcpTemplateInspection {
  available: true
  template: TylinaMcpTemplateSummary
  documentation?: TemplateInspectionText | null
  manifest?: TemplateInspectionText | null
  entrypoint?: TemplateInspectionText
  files?: {
    paths: string[]
    truncated: boolean
  }
  thumbnail?: {
    path?: string
    url?: string
    mimeType: string
    bytes: number
    sha256: string
    base64: string
  } | null
}

export interface TylinaMcpTemplateInspectionFailure {
  available: false
  spec: string
  error: string
}

export type TylinaMcpTemplateInspectionResult =
  | TylinaMcpTemplateInspection
  | TylinaMcpTemplateInspectionFailure

export interface TylinaMcpTemplateMaterializeRequest {
  spec: string
  destination?: string
}

export type TylinaMcpTemplateMaterializationResult = TemplateMaterializationResult

export type MaterializeTemplate = (
  request: TemplateMaterializationRequest
) => Promise<TemplateMaterializationResult>

export type InspectTemplate = (
  request: TemplateInspectionRequest
) => Promise<TemplateInspectionResult>

export async function listTylinaMcpTemplates({
  loadCatalog,
  request
}: {
  loadCatalog: LoadTemplateCatalog
  request: TylinaMcpTemplateListRequest
}): Promise<TylinaMcpTemplateListResult> {
  requireTemplateListRequest(request)
  let snapshot: TemplateCatalogPackage[] | TemplateCatalogSnapshot
  try {
    snapshot = await loadCatalog()
  } catch (error) {
    return {
      available: false,
      source: TYLINA_MCP_TEMPLATE_SOURCE,
      sourceUrl: TYPST_PREVIEW_PACKAGE_INDEX_URL,
      error: boundedText(formatError(error), MAX_MCP_TEMPLATE_ERROR_LENGTH)
    }
  }

  const catalog = Array.isArray(snapshot) ? snapshot : snapshot.templates
  const unavailableSources = Array.isArray(snapshot) ? [] : snapshot.unavailableSources
  const query = normalizeFilter(request.query)
  const category = normalizeFilter(request.category)
  const discipline = normalizeFilter(request.discipline)
  const summaries = catalog
    .map(createTemplateSummary)
    .sort((left, right) =>
      left.name.localeCompare(right.name, 'en') ||
      left.spec.localeCompare(right.spec, 'en')
    )
  const matched = summaries.filter((template) =>
    matchesTemplate({ template, query, category, discipline })
  )
  const templates = matched.slice(
    request.offset,
    request.offset + request.limit
  )
  const nextOffset = request.offset + templates.length

  return {
    available: true,
    source: TYLINA_MCP_TEMPLATE_SOURCE,
    sourceUrl: TYPST_PREVIEW_PACKAGE_INDEX_URL,
    catalogCount: summaries.length,
    matchedCount: matched.length,
    offset: request.offset,
    limit: request.limit,
    returnedCount: templates.length,
    ...(nextOffset < matched.length ? { nextOffset } : {}),
    templates,
    ...(unavailableSources.length ? { unavailableSources } : {})
  }
}

export async function inspectTylinaMcpTemplate({
  inspectTemplate,
  request
}: {
  inspectTemplate: InspectTemplate
  request: TylinaMcpTemplateInspectRequest
}): Promise<TylinaMcpTemplateInspectionResult> {
  let result: TemplateInspectionResult
  try {
    result = await inspectTemplate(request)
  } catch (error) {
    return {
      available: false,
      spec: boundedText(request.spec, MAX_MCP_TEMPLATE_SPEC_LENGTH),
      error: boundedText(formatError(error), MAX_MCP_TEMPLATE_ERROR_LENGTH)
    }
  }
  if (!result.available) {
    return {
      available: false,
      spec: boundedText(result.spec, MAX_MCP_TEMPLATE_SPEC_LENGTH),
      error: boundedText(result.error, MAX_MCP_TEMPLATE_ERROR_LENGTH)
    }
  }
  return {
    ...result,
    template: createTemplateSummary(result.template)
  }
}

function requireTemplateListRequest(
  request: TylinaMcpTemplateListRequest
): void {
  if (!Number.isInteger(request.offset) || request.offset < 0) {
    throw new Error('Tylina MCP template offset must be a non-negative integer')
  }
  if (
    !Number.isInteger(request.limit) ||
    request.limit < 1 ||
    request.limit > MAX_MCP_TEMPLATE_LIMIT
  ) {
    throw new Error(
      `Tylina MCP template limit must be between 1 and ${MAX_MCP_TEMPLATE_LIMIT}`
    )
  }
  requireOptionalStringLength(
    request.query,
    MAX_MCP_TEMPLATE_QUERY_LENGTH,
    'query'
  )
  requireOptionalStringLength(
    request.category,
    MAX_MCP_TEMPLATE_FILTER_LENGTH,
    'category'
  )
  requireOptionalStringLength(
    request.discipline,
    MAX_MCP_TEMPLATE_FILTER_LENGTH,
    'discipline'
  )
}

function requireOptionalStringLength(
  value: string | undefined,
  maxLength: number,
  name: string
): void {
  if (
    value !== undefined &&
    (value.trim().length < 1 || value.length > maxLength)
  ) {
    throw new Error(
      `Tylina MCP template ${name} must contain between 1 and ${maxLength} characters`
    )
  }
}

function matchesTemplate({
  template,
  query,
  category,
  discipline
}: {
  template: TylinaMcpTemplateSummary
  query: string
  category: string
  discipline: string
}): boolean {
  if (
    category &&
    !template.categories.some((value) => normalizeFilter(value) === category)
  ) {
    return false
  }
  if (
    discipline &&
    !template.disciplines.some((value) =>
      normalizeFilter(value) === discipline
    )
  ) {
    return false
  }
  if (!query) return true
  return [
    template.spec,
    template.name,
    template.description,
    template.repository,
    ...template.authors,
    ...template.keywords,
    ...template.categories,
    ...template.disciplines
  ].some((value) => normalizeFilter(value).includes(query))
}

export function createTemplateSummary(
  template: TemplateCatalogPackage
): TylinaMcpTemplateSummary {
  const authors = boundedStrings(
    template.authors,
    MAX_MCP_TEMPLATE_AUTHOR_COUNT,
    MAX_MCP_TEMPLATE_AUTHOR_LENGTH
  )
  const keywords = boundedStrings(
    template.keywords,
    MAX_MCP_TEMPLATE_KEYWORD_COUNT,
    MAX_MCP_TEMPLATE_KEYWORD_LENGTH
  )
  const categories = boundedStrings(
    template.categories,
    MAX_MCP_TEMPLATE_CATEGORY_COUNT,
    MAX_MCP_TEMPLATE_CATEGORY_LENGTH
  )
  const disciplines = boundedStrings(
    template.disciplines,
    MAX_MCP_TEMPLATE_DISCIPLINE_COUNT,
    MAX_MCP_TEMPLATE_DISCIPLINE_LENGTH
  )
  const values = {
    spec: boundedText(template.spec, MAX_MCP_TEMPLATE_SPEC_LENGTH),
    namespace: boundedText(
      template.namespace,
      MAX_MCP_TEMPLATE_NAMESPACE_LENGTH
    ),
    name: boundedText(template.name, MAX_MCP_TEMPLATE_NAME_LENGTH),
    version: boundedText(template.version, MAX_MCP_TEMPLATE_VERSION_LENGTH),
    license: boundedText(template.license, MAX_MCP_TEMPLATE_LICENSE_LENGTH),
    description: boundedText(
      template.description,
      MAX_MCP_TEMPLATE_DESCRIPTION_LENGTH
    ),
    repository: boundedText(
      template.repository,
      MAX_MCP_TEMPLATE_REPOSITORY_LENGTH
    ),
    path: boundedText(
      template.template.path,
      MAX_MCP_TEMPLATE_PATH_LENGTH
    ),
    entrypoint: boundedText(
      template.template.entrypoint,
      MAX_MCP_TEMPLATE_PATH_LENGTH
    ),
    thumbnailUrl: template.thumbnailUrl === null
      ? null
      : boundedText(
          template.thumbnailUrl,
          MAX_MCP_TEMPLATE_THUMBNAIL_URL_LENGTH
        )
  }
  const metadataTruncated =
    values.spec !== template.spec ||
    values.namespace !== template.namespace ||
    values.name !== template.name ||
    values.version !== template.version ||
    authors.truncated ||
    values.license !== template.license ||
    values.description !== template.description ||
    values.repository !== template.repository ||
    keywords.truncated ||
    categories.truncated ||
    disciplines.truncated ||
    values.path !== template.template.path ||
    values.entrypoint !== template.template.entrypoint ||
    values.thumbnailUrl !== template.thumbnailUrl

  return {
    source: template.source,
    spec: values.spec,
    namespace: values.namespace,
    name: values.name,
    version: values.version,
    authors: authors.values,
    license: values.license,
    description: values.description,
    repository: values.repository,
    keywords: keywords.values,
    categories: categories.values,
    disciplines: disciplines.values,
    updatedAt: Number.isFinite(template.updatedAt)
      ? template.updatedAt
      : null,
    template: {
      path: values.path,
      entrypoint: values.entrypoint
    },
    thumbnailUrl: values.thumbnailUrl,
    ...(metadataTruncated ? { metadataTruncated: true as const } : {})
  }
}

function boundedStrings(
  values: string[],
  maxItems: number,
  maxLength: number
): {
  values: string[]
  truncated: boolean
} {
  const bounded = values
    .slice(0, maxItems)
    .map((value) => boundedText(value, maxLength))
  return {
    values: bounded,
    truncated:
      bounded.length < values.length ||
      bounded.some((value, index) => value !== values[index])
  }
}

function normalizeFilter(value: string | undefined): string {
  return value?.trim().toLocaleLowerCase('en') ?? ''
}

function formatError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function boundedText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value
  let end = maxLength - 1
  const lastCodeUnit = value.charCodeAt(end - 1)
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) end -= 1
  return `${value.slice(0, end)}…`
}
