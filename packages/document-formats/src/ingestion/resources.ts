import { XMLSerializer } from '@xmldom/xmldom'

import { OfficeArchive } from './archive'
import { escapeMarkdownInline } from './markdown'
import {
  relationshipKind,
  type PackageRelationship
} from './xml'
import type { XmlElement } from './xml'

export const MAX_SOURCE_INGESTION_RESOURCES = 31
export const MAX_SOURCE_INGESTION_RESOURCE_BYTES = 32 * 1024 * 1024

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
    bytes: Uint8Array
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
      bytes: bytes.slice()
    }
    this.#resources.push(resource)
    this.#resourceByPart.set(key, resource)
    this.#resourceBytes += resource.bytes.byteLength
    return resource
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
