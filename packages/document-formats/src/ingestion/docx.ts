import { OfficeArchive } from './archive'
import {
  attribute,
  childrenNamed,
  descendantsNamed,
  elementChildren,
  firstChildNamed,
  firstDescendantNamed,
  readRelationships,
  readXml,
  relationshipKind,
  safeOfficeLinkTarget,
  type PackageRelationship,
  type XmlElement
} from './xml'
import {
  escapeMarkdownInline,
  finalizeMarkdown,
  markdownTable,
  normalizeInlineText
} from './markdown'
import {
  OfficeResourceCollector,
  type SourceIngestionResource
} from './resources'
import type { SourceIngestionWarning } from './index'

const DOCUMENT_PART = 'word/document.xml'

export interface DocxIngestion {
  markdown: string
  resources: SourceIngestionResource[]
  warnings: SourceIngestionWarning[]
}

export function ingestDocx(archive: OfficeArchive): DocxIngestion {
  const document = readXml(archive, DOCUMENT_PART)
  const body = firstDescendantNamed(document, 'body')
  if (!body) throw new Error('The DOCX document has no WordprocessingML body')
  const relationships = readRelationships(archive, DOCUMENT_PART)
  const outlineByStyle = readStyleOutlines(archive)
  const resourceCollector = new OfficeResourceCollector(archive)
  const counters = {
    equations: 0,
    preservedMath: 0,
    preservedCharts: 0,
    preservedObjects: 0
  }
  const blocks: string[] = []

  for (const child of elementChildren(body)) {
    if (child.localName === 'p') {
      const paragraph = wordParagraph(
        child,
        relationships,
        outlineByStyle,
        resourceCollector,
        counters
      )
      if (paragraph) blocks.push(paragraph)
    } else if (child.localName === 'tbl') {
      const table = wordTable(child)
      if (table) blocks.push(table)
    } else if (child.localName === 'oMath' || child.localName === 'oMathPara') {
      blocks.push(...wordMathLinks(child, resourceCollector, counters))
    } else if (child.localName === 'object') {
      const object = wordObjectLink(child, relationships, resourceCollector)
      if (object) {
        blocks.push(object)
        counters.preservedObjects += 1
      }
    }
  }

  const imageObjects = descendantsNamed(body, 'blip').length +
    descendantsNamed(body, 'imagedata').length
  const omittedDrawings = Math.max(0, imageObjects - resourceCollector.imageOccurrences)
  const warnings: SourceIngestionWarning[] = []
  if (omittedDrawings > 0) {
    warnings.push({
      code: 'docx-media-omitted',
      message: `${omittedDrawings} Word drawing or image object(s) were not copied into Markdown.`,
      part: DOCUMENT_PART,
      count: omittedDrawings
    })
  }
  const embeddedObjects = descendantsNamed(body, 'object').length
  if (counters.preservedObjects > 0) {
    warnings.push({
      code: 'docx-embedded-object-preserved',
      message: `${counters.preservedObjects} embedded Word object(s) were preserved as inert binary resources and were not executed.`,
      part: DOCUMENT_PART,
      count: counters.preservedObjects
    })
  }
  const omittedObjects = Math.max(0, embeddedObjects - counters.preservedObjects)
  if (omittedObjects > 0) {
    warnings.push({
      code: 'docx-embedded-object-omitted',
      message: `${omittedObjects} embedded Word object(s) were not executed or copied.`,
      part: DOCUMENT_PART,
      count: omittedObjects
    })
  }
  const mathObjects = countMathObjects(body)
  if (counters.preservedMath > 0) {
    warnings.push({
      code: 'docx-math-preserved',
      message: `${counters.preservedMath} Word equation object(s) were preserved as original Office Math XML fragments.`,
      part: DOCUMENT_PART,
      count: counters.preservedMath
    })
  }
  const omittedMath = Math.max(0, mathObjects - counters.preservedMath)
  if (omittedMath > 0) {
    warnings.push({
      code: 'docx-math-omitted',
      message: `${omittedMath} Word equation object(s) could not be represented losslessly in Markdown.`,
      part: DOCUMENT_PART,
      count: omittedMath
    })
  }
  const chartObjects = descendantsNamed(body, 'chart').length
  if (counters.preservedCharts > 0) {
    warnings.push({
      code: 'docx-chart-preserved',
      message: `${counters.preservedCharts} Word chart part(s) were preserved as original OOXML chart resources.`,
      part: DOCUMENT_PART,
      count: counters.preservedCharts
    })
  }
  const omittedCharts = Math.max(0, chartObjects - counters.preservedCharts)
  if (omittedCharts > 0) {
    warnings.push({
      code: 'docx-chart-omitted',
      message: `${omittedCharts} Word chart part(s) had no readable package relationship.`,
      part: DOCUMENT_PART,
      count: omittedCharts
    })
  }
  const relatedContent = [...relationships.values()]
    .map((relationship) => relationshipKind(relationship.type))
    .filter((kind) => ['comments', 'endnotes', 'footer', 'footnotes', 'header'].includes(kind))
  if (relatedContent.length > 0) {
    warnings.push({
      code: 'docx-related-content-omitted',
      message: `${relatedContent.length} Word header, footer, note, or comment part(s) were outside the imported body.`,
      part: DOCUMENT_PART,
      count: relatedContent.length
    })
  }
  return {
    markdown: finalizeMarkdown(blocks),
    resources: resourceCollector.resources,
    warnings
  }
}

function countMathObjects(container: XmlElement): number {
  const expressions = descendantsNamed(container, 'oMath').length
  const emptyParagraphs = descendantsNamed(container, 'oMathPara')
    .filter((paragraph) => descendantsNamed(paragraph, 'oMath').length === 0)
    .length
  return expressions + emptyParagraphs
}

function wordParagraph(
  paragraph: XmlElement,
  relationships: ReadonlyMap<string, PackageRelationship>,
  outlineByStyle: ReadonlyMap<string, number>,
  resources: OfficeResourceCollector,
  counters: DocxResourceCounters
): string {
  const text = elementChildren(paragraph)
    .filter((child) => child.localName !== 'pPr')
    .map((child) => wordInline(child, relationships, resources, counters))
    .join('')
    .trim()
  if (!text) return ''
  const properties = firstChildNamed(paragraph, 'pPr')
  const outline = paragraphOutline(properties, outlineByStyle)
  if (outline !== null) return `${'#'.repeat(Math.min(6, outline + 1))} ${text}`
  if (properties && firstChildNamed(properties, 'numPr')) return `- ${text}`
  return text
}

function wordInline(
  node: XmlElement,
  relationships: ReadonlyMap<string, PackageRelationship>,
  resources: OfficeResourceCollector,
  counters: DocxResourceCounters
): string {
  if (node.localName === 'oMath' || node.localName === 'oMathPara') {
    return wordMathLinks(node, resources, counters).join(' ')
  }
  if (node.localName === 'object') {
    const object = wordObjectLink(node, relationships, resources)
    if (object) counters.preservedObjects += 1
    return object ?? ''
  }
  if (node.localName === 'drawing' || node.localName === 'pict') {
    const output: string[] = []
    const blip = firstDescendantNamed(node, 'blip') ??
      firstDescendantNamed(node, 'imagedata')
    const relationshipId = blip
      ? attribute(blip, 'embed') ?? attribute(blip, 'id')
      : null
    const properties = firstDescendantNamed(node, 'docPr')
    const alternativeText = properties
      ? attribute(properties, 'descr') ?? attribute(properties, 'title') ??
        attribute(properties, 'name')
      : null
    const image = resources.imageMarkdown(
      relationshipId ? relationships.get(relationshipId) : undefined,
      alternativeText
    )
    if (image) output.push(image)
    for (const chart of descendantsNamed(node, 'chart')) {
      const id = attribute(chart, 'id')
      const link = resources.packagePartLink(
        id ? relationships.get(id) : undefined,
        {
          relationshipKind: 'chart',
          label: 'Word chart source',
          kind: 'data',
          mimeType: 'application/vnd.openxmlformats-officedocument.drawingml.chart+xml'
        }
      )
      if (link) {
        output.push(link)
        counters.preservedCharts += 1
      }
    }
    return output.join(' ')
  }
  if (node.localName === 'hyperlink') {
    const label = elementChildren(node)
      .map((child) => wordInline(child, relationships, resources, counters))
      .join('')
    const relationshipId = attribute(node, 'id')
    const anchor = attribute(node, 'anchor')
    const target = relationshipId ? relationships.get(relationshipId)?.target : null
    const href = safeOfficeLinkTarget(target ?? (anchor ? `#${anchor}` : null), true)
    return href && label ? `[${label}](${href})` : label
  }
  if (node.localName !== 'r' && node.localName !== 'smartTag' && node.localName !== 'sdt') {
    return elementChildren(node)
      .map((child) => wordInline(child, relationships, resources, counters))
      .join('')
  }
  if (node.localName !== 'r') {
    return elementChildren(node)
      .map((child) => wordInline(child, relationships, resources, counters))
      .join('')
  }
  let value = ''
  for (const child of elementChildren(node)) {
    if (child.localName === 't') {
      value += escapeMarkdownInline(child.textContent ?? '')
    } else if (child.localName === 'tab') {
      value += ' '
    } else if (child.localName === 'br' || child.localName === 'cr') {
      value += '  \n'
    } else if (child.localName === 'drawing' || child.localName === 'pict') {
      value += wordInline(child, relationships, resources, counters)
    } else if (child.localName === 'object' || child.localName === 'oMath' ||
      child.localName === 'oMathPara') {
      value += wordInline(child, relationships, resources, counters)
    }
  }
  if (!value) return ''
  const properties = firstChildNamed(node, 'rPr')
  if (properties && firstChildNamed(properties, 'i')) value = `*${value}*`
  if (properties && firstChildNamed(properties, 'b')) value = `**${value}**`
  return value
}

interface DocxResourceCounters {
  equations: number
  preservedMath: number
  preservedCharts: number
  preservedObjects: number
}

function wordMathLinks(
  node: XmlElement,
  resources: OfficeResourceCollector,
  counters: DocxResourceCounters
): string[] {
  const expressions = node.localName === 'oMath'
    ? [node]
    : descendantsNamed(node, 'oMath')
  const selected = expressions.length > 0 ? expressions : [node]
  const links: string[] = []
  for (const expression of selected) {
    counters.equations += 1
    const number = counters.equations
    const link = resources.xmlFragmentLink(expression, {
      sourcePart: DOCUMENT_PART,
      fragment: `equation-${number}`,
      suggestedName: `equation-${number}.omml.xml`,
      label: 'Office equation source'
    })
    if (link) {
      links.push(link)
      counters.preservedMath += 1
    }
  }
  return links
}

function wordObjectLink(
  node: XmlElement,
  relationships: ReadonlyMap<string, PackageRelationship>,
  resources: OfficeResourceCollector
): string | null {
  const object = node.localName === 'OLEObject'
    ? node
    : firstDescendantNamed(node, 'OLEObject')
  const id = object ? attribute(object, 'id') : null
  return resources.packagePartLink(id ? relationships.get(id) : undefined, {
    relationshipKind: 'oleObject',
    label: 'Embedded Word object',
    kind: 'other',
    mimeType: 'application/octet-stream',
    forceBinaryExtension: true
  })
}

function wordTable(table: XmlElement): string {
  const rows = childrenNamed(table, 'tr').map((row) =>
    childrenNamed(row, 'tc').map((cell) =>
      childrenNamed(cell, 'p')
        .map((paragraph) => normalizeInlineText(visibleWordText(paragraph)))
        .filter(Boolean)
        .join(' / ')))
  return markdownTable(rows)
}

function visibleWordText(node: XmlElement): string {
  const localName = node.localName ?? ''
  if (['drawing', 'object', 'oMath', 'oMathPara', 'pict'].includes(localName)) return ''
  if (localName === 't') return node.textContent ?? ''
  return elementChildren(node).map(visibleWordText).join('')
}

function paragraphOutline(
  properties: XmlElement | null,
  outlineByStyle: ReadonlyMap<string, number>
): number | null {
  if (!properties) return null
  const direct = firstChildNamed(properties, 'outlineLvl')
  const directValue = direct ? boundedOutline(attribute(direct, 'val')) : null
  if (directValue !== null) return directValue
  const style = firstChildNamed(properties, 'pStyle')
  const styleId = style ? attribute(style, 'val') : null
  return styleId ? outlineByStyle.get(styleId) ?? null : null
}

function readStyleOutlines(archive: OfficeArchive): Map<string, number> {
  if (!archive.has('word/styles.xml')) return new Map()
  const document = readXml(archive, 'word/styles.xml')
  const styles = new Map<string, { outline: number | null; basedOn: string | null }>()
  for (const style of descendantsNamed(document, 'style')) {
    if (attribute(style, 'type') !== 'paragraph') continue
    const id = attribute(style, 'styleId')
    if (!id) continue
    const properties = firstChildNamed(style, 'pPr')
    const outlineElement = properties ? firstChildNamed(properties, 'outlineLvl') : null
    const basedOn = firstChildNamed(style, 'basedOn')
    styles.set(id, {
      outline: outlineElement ? boundedOutline(attribute(outlineElement, 'val')) : null,
      basedOn: basedOn ? attribute(basedOn, 'val') : null
    })
  }
  const resolved = new Map<string, number>()
  const resolve = (id: string, seen: Set<string>): number | null => {
    if (resolved.has(id)) return resolved.get(id) ?? null
    if (seen.has(id) || seen.size > 32) return null
    seen.add(id)
    const style = styles.get(id)
    const value = style?.outline ?? (style?.basedOn ? resolve(style.basedOn, seen) : null)
    if (value !== null && value !== undefined) resolved.set(id, value)
    return value ?? null
  }
  for (const id of styles.keys()) resolve(id, new Set())
  return resolved
}

function boundedOutline(value: string | null): number | null {
  if (value === null) return null
  const level = Number(value)
  return Number.isInteger(level) && level >= 0 && level <= 8 ? level : null
}
