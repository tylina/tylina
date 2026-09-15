import { DOMParser } from '@xmldom/xmldom'
import type {
  Document as XmlDocument,
  Element as XmlElement,
  Node as XmlNode
} from '@xmldom/xmldom'

import {
  OfficeArchive,
  relationshipPartName,
  resolvePartTarget
} from './archive'

export type { XmlDocument, XmlElement, XmlNode }

export interface PackageRelationship {
  id: string
  type: string
  target: string
  external: boolean
}

export function parseXml(source: string, partName: string): XmlDocument {
  if (source.toUpperCase().includes('<!DOCTYPE')) {
    throw new Error(`DOCTYPE is not allowed in OOXML part: ${partName}`)
  }
  try {
    return new DOMParser({
      onError(level, message) {
        if (level !== 'warning') throw new Error(message)
      }
    }).parseFromString(source, 'application/xml')
  } catch (error) {
    throw new Error(
      `Failed to parse OOXML part ${partName}: ${error instanceof Error ? error.message : String(error)}`
    )
  }
}

export function readXml(archive: OfficeArchive, partName: string): XmlDocument {
  return parseXml(archive.readText(partName), partName)
}

export function elementChildren(node: XmlNode): XmlElement[] {
  const result: XmlElement[] = []
  for (let child = node.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === 1) result.push(child as XmlElement)
  }
  return result
}

export function childrenNamed(node: XmlNode, localName: string): XmlElement[] {
  return elementChildren(node).filter((element) => element.localName === localName)
}

export function firstChildNamed(
  node: XmlNode,
  localName: string
): XmlElement | null {
  return elementChildren(node).find((element) => element.localName === localName) ?? null
}

export function descendantsNamed(node: XmlNode, localName: string): XmlElement[] {
  const result: XmlElement[] = []
  const visit = (current: XmlNode): void => {
    for (const child of elementChildren(current)) {
      if (child.localName === localName) result.push(child)
      visit(child)
    }
  }
  visit(node)
  return result
}

export function firstDescendantNamed(
  node: XmlNode,
  localName: string
): XmlElement | null {
  for (const child of elementChildren(node)) {
    if (child.localName === localName) return child
    const nested = firstDescendantNamed(child, localName)
    if (nested) return nested
  }
  return null
}

export function attribute(element: XmlElement, localName: string): string | null {
  for (let index = 0; index < element.attributes.length; index += 1) {
    const item = element.attributes.item(index)
    if (item?.localName === localName) return item.value
  }
  return null
}

export function readRelationships(
  archive: OfficeArchive,
  sourcePart: string
): Map<string, PackageRelationship> {
  const relationshipsPart = relationshipPartName(sourcePart)
  const source = archive.readOptionalText(relationshipsPart)
  if (source === null) return new Map()
  const document = parseXml(source, relationshipsPart)
  const relationships = new Map<string, PackageRelationship>()
  for (const element of descendantsNamed(document, 'Relationship')) {
    const id = attribute(element, 'Id')
    const type = attribute(element, 'Type')
    const rawTarget = attribute(element, 'Target')
    if (!id || !type || !rawTarget) continue
    const external = attribute(element, 'TargetMode') === 'External'
    const target = external ? rawTarget : resolvePartTarget(sourcePart, rawTarget)
    if (relationships.has(id)) {
      throw new Error(`The OOXML relationship part contains a duplicate Id: ${id}`)
    }
    relationships.set(id, { id, type, target, external })
  }
  return relationships
}

export function relationshipKind(type: string): string {
  const separator = type.lastIndexOf('/')
  return separator < 0 ? type : type.slice(separator + 1)
}

export function safeOfficeLinkTarget(
  value: string | null,
  allowFragment = false
): string | null {
  if (!value) return null
  if (allowFragment && value.startsWith('#')) {
    const fragment = new URL(value, 'https://document.invalid/').hash
    return fragment || null
  }
  try {
    const url = new URL(value)
    if (
      !['http:', 'https:', 'mailto:'].includes(url.protocol) ||
      url.username ||
      url.password
    ) return null
    return url.toString().replaceAll('(', '%28').replaceAll(')', '%29')
  } catch {
    return null
  }
}
