import { XMLSerializer } from '@xmldom/xmldom'
import { zipSync } from 'fflate'

import { OfficeArchive, relationshipPartName } from './archive'
import { escapeMarkdownInline } from './markdown'
import {
  readRelationships,
  relationshipKind,
  type PackageRelationship
} from './xml'
import type { XmlElement } from './xml'

export const MAX_SOURCE_INGESTION_RESOURCES = 31
export const MAX_SOURCE_INGESTION_RESOURCE_BYTES = 32 * 1024 * 1024
const OOXML_BUNDLE_MTIME = new Date('1980-01-01T00:00:00.000Z')

export type SourceIngestionResourceKind = 'image' | 'data' | 'other'

/**
 * A package-owned byte resource. The opaque reference exists only between
 * ingestion and host-side path allocation; it is never canonical source.
 */
export interface SourceIngestionResource {
  id: string
  reference: string
  sourcePart: string
  suggestedName: string
  mimeType: string
  kind: SourceIngestionResourceKind
  bytes: Uint8Array<ArrayBuffer>
}

const IMAGE_MIME_TYPES = new Map([
  ['avif', 'image/avif'],
  ['bmp', 'image/bmp'],
  ['gif', 'image/gif'],
  ['jpeg', 'image/jpeg'],
  ['jpg', 'image/jpeg'],
  ['png', 'image/png'],
  ['svg', 'image/svg+xml'],
  ['webp', 'image/webp']
])

export class OfficeResourceCollector {
  readonly #archive: OfficeArchive
  readonly #resources: SourceIngestionResource[] = []
  readonly #resourceByPart = new Map<string, SourceIngestionResource>()
  #resourceBytes = 0
  #imageOccurrences = 0

  constructor(archive: OfficeArchive) {
    this.#archive = archive
  }

  get resources(): SourceIngestionResource[] {
    return [...this.#resources]
  }

  get resourceBytes(): number {
    return this.#resourceBytes
  }

  get imageOccurrences(): number {
    return this.#imageOccurrences
  }

  imageMarkdown(
    relationship: PackageRelationship | undefined,
    alternativeText: string | null
  ): string | null {
    if (
      !relationship ||
      relationship.external ||
      relationshipKind(relationship.type) !== 'image' ||
      !this.#archive.has(relationship.target)
    ) return null
    const mimeType = imageMimeType(relationship.target)
    if (!mimeType) return null
    const resource = this.#resourceByPart.get(relationship.target) ??
      this.#addImage(relationship.target, mimeType)
    if (!resource) return null
    this.#imageOccurrences += 1
    const label = escapeMarkdownInline(
      alternativeText?.trim() || fileStem(resource.suggestedName) || 'Imported image'
    )
    return `![${label}](${resource.reference})`
  }

  packagePartLink(
    relationship: PackageRelationship | undefined,
    options: {
      relationshipKind: string
      label: string
      kind: Exclude<SourceIngestionResourceKind, 'image'>
      mimeType: string
      forceBinaryExtension?: boolean
    }
  ): string | null {
    if (
      !relationship ||
      relationship.external ||
      relationshipKind(relationship.type) !== options.relationshipKind ||
      !this.#archive.has(relationship.target)
    ) return null
    const originalName = fileName(relationship.target)
    const suggestedName = options.forceBinaryExtension
      ? `${fileStem(originalName) || 'embedded-object'}.bin`
      : originalName
    const resource = this.#resourceByPart.get(relationship.target) ??
      this.#addResource({
        key: relationship.target,
        sourcePart: relationship.target,
        suggestedName,
        mimeType: options.mimeType,
        kind: options.kind,
        bytes: this.#archive.read(relationship.target)
      })
    return resource
      ? `[${escapeMarkdownInline(options.label)}](${resource.reference})`
      : null
  }

  chartBundleLink(
    relationship: PackageRelationship | undefined,
    label: string
  ): string | null {
    if (
      !relationship ||
      relationship.external ||
      relationshipKind(relationship.type) !== 'chart' ||
      !this.#archive.has(relationship.target)
    ) return null
    const key = `chart-bundle:${relationship.target}`
    const existing = this.#resourceByPart.get(key)
    const bytes = existing ? null : createRelatedPartArchive(this.#archive, relationship.target)
    const resource = existing ?? (bytes
      ? this.#addResource({
          key,
          sourcePart: relationship.target,
          suggestedName: `${fileStem(fileName(relationship.target)) || 'chart'}.ooxml-chart.zip`,
          mimeType: 'application/zip',
          kind: 'data',
          bytes
        })
      : null)
    return resource
      ? `[${escapeMarkdownInline(label)}](${resource.reference})`
      : null
  }

  xmlFragmentLink(
    element: XmlElement,
    options: {
      sourcePart: string
      fragment: string
      suggestedName: string
      label: string
    }
  ): string | null {
    const source = new XMLSerializer().serializeToString(element)
    const resource = this.#addResource({
      key: `${options.sourcePart}#${options.fragment}`,
      sourcePart: `${options.sourcePart}#${options.fragment}`,
      suggestedName: options.suggestedName,
      mimeType: 'application/xml',
      kind: 'data',
      bytes: new TextEncoder().encode(source)
    })
    return resource
      ? `[${escapeMarkdownInline(options.label)}](${resource.reference})`
      : null
  }

  #addImage(sourcePart: string, mimeType: string): SourceIngestionResource | null {
    if (this.#resources.length >= MAX_SOURCE_INGESTION_RESOURCES) return null
    const bytes = this.#archive.read(sourcePart)
    if (
      bytes.byteLength === 0 ||
      this.#resourceBytes + bytes.byteLength > MAX_SOURCE_INGESTION_RESOURCE_BYTES
    ) return null
    return this.#addResource({
      key: sourcePart,
      sourcePart,
      suggestedName: fileName(sourcePart),
      mimeType,
      kind: 'image',
      bytes
    })
  }

  #addResource({
    key,
    sourcePart,
    suggestedName,
    mimeType,
    kind,
    bytes
  }: {
    key: string
    sourcePart: string
    suggestedName: string
    mimeType: string
    kind: SourceIngestionResourceKind
    bytes: Uint8Array<ArrayBuffer>
  }): SourceIngestionResource | null {
    const existing = this.#resourceByPart.get(key)
    if (existing) return existing
    if (
      this.#resources.length >= MAX_SOURCE_INGESTION_RESOURCES ||
      bytes.byteLength === 0 ||
      this.#resourceBytes + bytes.byteLength > MAX_SOURCE_INGESTION_RESOURCE_BYTES
    ) return null
    const id = `resource-${this.#resources.length + 1}`
    const resource: SourceIngestionResource = {
      id,
      reference: `tylina-import-resource://${id}`,
      sourcePart,
      suggestedName,
      mimeType,
      kind,
      bytes
    }
    this.#resources.push(resource)
    this.#resourceByPart.set(key, resource)
    this.#resourceBytes += resource.bytes.byteLength
    return resource
  }
}

function createRelatedPartArchive(
  archive: OfficeArchive,
  rootPart: string
): Uint8Array<ArrayBuffer> | null {
  const queued = [rootPart]
  const traversed = new Set<string>()
  const parts = new Map<string, Uint8Array<ArrayBuffer>>()
  let expandedBytes = 0

  const include = (partName: string): boolean => {
    if (parts.has(partName)) return true
    if (
      parts.size >= MAX_SOURCE_INGESTION_RESOURCES ||
      !archive.has(partName)
    ) return false
    const bytes = archive.read(partName)
    if (
      bytes.byteLength === 0 ||
      expandedBytes + bytes.byteLength > MAX_SOURCE_INGESTION_RESOURCE_BYTES
    ) return false
    parts.set(partName, bytes)
    expandedBytes += bytes.byteLength
    return true
  }

  try {
    while (queued.length > 0) {
      const partName = queued.shift()
      if (!partName || traversed.has(partName)) continue
      traversed.add(partName)
      if (!include(partName)) return null
      const relationshipsPart = relationshipPartName(partName)
      if (!archive.has(relationshipsPart)) continue
      if (!include(relationshipsPart)) return null
      for (const relationship of readRelationships(archive, partName).values()) {
        if (relationship.external) continue
        if (!archive.has(relationship.target)) return null
        queued.push(relationship.target)
      }
    }
    const files = Object.fromEntries([...parts.entries()].sort(([left], [right]) =>
      left < right ? -1 : left > right ? 1 : 0
    ))
    return zipSync(files, { level: 6, mtime: OOXML_BUNDLE_MTIME }) as Uint8Array<ArrayBuffer>
  } catch {
    return null
  }
}

function imageMimeType(partName: string): string | null {
  const name = fileName(partName)
  const separator = name.lastIndexOf('.')
  if (separator < 0) return null
  return IMAGE_MIME_TYPES.get(name.slice(separator + 1).toLowerCase()) ?? null
}

function fileName(partName: string): string {
  const url = new URL(partName, 'https://ooxml.invalid/package/')
  const segments = url.pathname.split('/')
  return segments[segments.length - 1] || 'resource'
}

function fileStem(name: string): string {
  const separator = name.lastIndexOf('.')
  return separator > 0 ? name.slice(0, separator) : name
}
