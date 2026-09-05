import type { TemplateCatalogPackage } from '@tylina/editor-host/template-gallery'

export const TEMPLATE_INSPECTION_SECTIONS = [
  'documentation',
  'manifest',
  'entrypoint',
  'files',
  'thumbnail'
] as const
export type TemplateInspectionSection =
  (typeof TEMPLATE_INSPECTION_SECTIONS)[number]


export interface TemplateInspectionRequest {
  spec: string
  include: TemplateInspectionSection[]
}

export interface TemplateInspectionText {
  path: string
  mediaType: 'text/markdown' | 'text/plain' | 'application/toml' | 'text/x-typst'
  bytes: number
  sha256: string
  content: string
  truncated: boolean
}

export interface TemplateInspectionImage {
  path?: string
  url?: string
  mimeType: string
  bytes: number
  sha256: string
  base64: string
}

export interface TemplateInspectionFiles {
  paths: string[]
  truncated: boolean
}

export interface TemplateInspectionSuccess {
  available: true
  template: TemplateCatalogPackage
  documentation?: TemplateInspectionText | null
  manifest?: TemplateInspectionText | null
  entrypoint?: TemplateInspectionText
  files?: TemplateInspectionFiles
  thumbnail?: TemplateInspectionImage | null
}

export interface TemplateInspectionFailure {
  available: false
  spec: string
  error: string
}

export type TemplateInspectionResult =
  | TemplateInspectionSuccess
  | TemplateInspectionFailure

export interface TemplateMaterializationRequest {
  spec: string
  workspaceRootPath: string
  destination?: string
}

export interface TemplateMaterializationSuccess {
  available: true
  template: Pick<TemplateCatalogPackage, 'source' | 'spec' | 'name' | 'version'>
  destination: string
  entrypoint: string
  relocated: boolean
  createdFiles: string[]
  unchangedFiles: string[]
  avoidedConflicts: string[]
}

export interface TemplateMaterializationFailure {
  available: false
  spec: string
  error: string
  conflicts?: string[]
}

export type TemplateMaterializationResult =
  | TemplateMaterializationSuccess
  | TemplateMaterializationFailure
