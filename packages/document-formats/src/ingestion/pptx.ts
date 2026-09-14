import { OfficeArchive } from './archive'
import {
  attribute,
  childrenNamed,
  descendantsNamed,
  elementChildren,
  firstDescendantNamed,
  readRelationships,
  readXml,
  relationshipKind,
  safeOfficeLinkTarget,
  type PackageRelationship,
  type XmlElement,
  type XmlNode
} from './xml'
import {
  escapeMarkdownInline,
  finalizeMarkdown,
  markdownTable,
  normalizeInlineText
} from './markdown'
import type { SourceIngestionWarning } from './index'

const PRESENTATION_PART = 'ppt/presentation.xml'

export interface PptxIngestion {
  markdown: string
  warnings: SourceIngestionWarning[]
  slideCount: number
}

export function ingestPptx(archive: OfficeArchive): PptxIngestion {
  const presentation = readXml(archive, PRESENTATION_PART)
  const relationships = readRelationships(archive, PRESENTATION_PART)
  const slideIds = firstDescendantNamed(presentation, 'sldIdLst')
  const slideParts = slideIds
    ? childrenNamed(slideIds, 'sldId').map((slideId) => {
        const id = attribute(slideId, 'id')
        const relationship = id ? relationships.get(id) : null
        if (!relationship || relationshipKind(relationship.type) !== 'slide') {
          throw new Error(`The PPTX slide relationship is missing: ${id ?? '(no id)'}`)
        }
        return relationship.target
      })
    : []
  if (slideParts.length === 0) throw new Error('The PPTX presentation has no slides')

  const warnings: SourceIngestionWarning[] = []
  const blocks: string[] = []
  let omittedMedia = 0
  let omittedCharts = 0
  let omittedDiagrams = 0
  let omittedMath = 0
  let omittedObjects = 0

  slideParts.forEach((partName, index) => {
    const slide = readXml(archive, partName)
    const relationshipsForSlide = readRelationships(archive, partName)
    const shapes = descendantsNamed(slide, 'sp')
    const titleShape = shapes.find(isTitleShape) ?? null
    const title = titleShape ? drawingText(titleShape, relationshipsForSlide) : ''
    blocks.push(`## Slide ${index + 1}${title ? `: ${title}` : ''}`)

    for (const shape of shapes) {
      if (shape === titleShape) continue
      const text = drawingText(shape, relationshipsForSlide)
      if (text) blocks.push(text)
    }
    for (const table of descendantsNamed(slide, 'tbl')) {
      const markdown = drawingTable(table)
      if (markdown) blocks.push(markdown)
    }

    const notesPart = [...relationshipsForSlide.values()].find((relationship) =>
      relationshipKind(relationship.type) === 'notesSlide')?.target
    if (notesPart && archive.has(notesPart)) {
      const notes = notesText(archive, notesPart)
      if (notes) blocks.push(`### Speaker Notes\n\n${notes}`)
    }

    omittedMedia += descendantsNamed(slide, 'pic').length
    omittedMedia += [...relationshipsForSlide.values()].filter((relationship) =>
      ['audio', 'video', 'media'].includes(relationshipKind(relationship.type))).length
    omittedCharts += descendantsNamed(slide, 'chart').length
    omittedDiagrams += descendantsNamed(slide, 'relIds').length
    omittedMath += countMathObjects(slide)
    omittedObjects += descendantsNamed(slide, 'oleObj').length
  })

  if (omittedMedia > 0) {
    warnings.push({
      code: 'pptx-media-omitted',
      message: `${omittedMedia} PowerPoint media object(s) were not copied into Markdown.`,
      count: omittedMedia
    })
  }
  if (omittedCharts > 0) {
    warnings.push({
      code: 'pptx-chart-omitted',
      message: `${omittedCharts} PowerPoint chart object(s) were not copied into Markdown.`,
      count: omittedCharts
    })
  }
  if (omittedDiagrams > 0) {
    warnings.push({
      code: 'pptx-diagram-omitted',
      message: `${omittedDiagrams} PowerPoint diagram object(s) were not copied into Markdown.`,
      count: omittedDiagrams
    })
  }
  if (omittedMath > 0) {
    warnings.push({
      code: 'pptx-math-omitted',
      message: `${omittedMath} PowerPoint equation object(s) could not be represented losslessly in Markdown.`,
      count: omittedMath
    })
  }
  if (omittedObjects > 0) {
    warnings.push({
      code: 'pptx-embedded-object-omitted',
      message: `${omittedObjects} embedded PowerPoint object(s) were not executed or copied.`,
      count: omittedObjects
    })
  }
  return {
    markdown: finalizeMarkdown(blocks),
    warnings,
    slideCount: slideParts.length
  }
}

function countMathObjects(container: XmlNode): number {
  const expressions = descendantsNamed(container, 'oMath').length
  const emptyParagraphs = descendantsNamed(container, 'oMathPara')
    .filter((paragraph) => descendantsNamed(paragraph, 'oMath').length === 0)
    .length
  return expressions + emptyParagraphs
}

function isTitleShape(shape: XmlElement): boolean {
  const placeholder = firstDescendantNamed(shape, 'ph')
  const type = placeholder ? attribute(placeholder, 'type') : null
  return type === 'title' || type === 'ctrTitle'
}

function drawingText(
  container: XmlElement,
  relationships: ReadonlyMap<string, PackageRelationship>
): string {
  const textBody = firstDescendantNamed(container, 'txBody')
  if (!textBody) return ''
  return childrenNamed(textBody, 'p')
    .map((paragraph) => drawingParagraph(paragraph, relationships))
    .filter(Boolean)
    .join('\n\n')
}

function drawingParagraph(
  paragraph: XmlElement,
  relationships: ReadonlyMap<string, PackageRelationship>
): string {
  const runs: string[] = []
  for (const child of elementChildren(paragraph)) {
    if (child.localName === 'r' || child.localName === 'fld') {
      const text = firstDescendantNamed(child, 't')?.textContent ?? ''
      if (text) {
        const label = escapeMarkdownInline(text)
        const properties = firstDescendantNamed(child, 'rPr')
        const hyperlink = properties ? firstDescendantNamed(properties, 'hlinkClick') : null
        const relationshipId = hyperlink ? attribute(hyperlink, 'id') : null
        const target = relationshipId ? relationships.get(relationshipId)?.target ?? null : null
        const href = safeOfficeLinkTarget(target)
        runs.push(href ? `[${label}](${href})` : label)
      }
    } else if (child.localName === 'br') {
      runs.push('  \n')
    }
  }
  const text = normalizeInlineText(runs.join(''))
  if (!text) return ''
  const properties = childrenNamed(paragraph, 'pPr')[0]
  const bullet = properties && ['buAutoNum', 'buBlip', 'buChar']
    .some((name) => descendantsNamed(properties, name).length > 0)
  return bullet ? `- ${text}` : text
}

function drawingTable(table: XmlElement): string {
  const rows = childrenNamed(table, 'tr').map((row) =>
    childrenNamed(row, 'tc').map((cell) => {
      const body = firstDescendantNamed(cell, 'txBody')
      if (!body) return ''
      return childrenNamed(body, 'p')
        .map((paragraph) => drawingParagraph(paragraph, new Map()))
        .filter(Boolean)
        .join(' / ')
    }))
  return markdownTable(rows)
}

function notesText(archive: OfficeArchive, partName: string): string {
  const notes = readXml(archive, partName)
  const relationships = readRelationships(archive, partName)
  const shapes = descendantsNamed(notes, 'sp')
  const bodyShapes = shapes.filter((shape) => {
    const placeholder = firstDescendantNamed(shape, 'ph')
    return placeholder && attribute(placeholder, 'type') === 'body'
  })
  const selected = bodyShapes.length > 0
    ? bodyShapes
    : shapes.filter((shape) => firstDescendantNamed(shape, 'ph') === null)
  return selected.map((shape) => drawingText(shape, relationships)).filter(Boolean).join('\n\n')
}
