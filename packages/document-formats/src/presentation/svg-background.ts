import {
  DOMParser,
  XMLSerializer,
  type Document as XmlDocument,
  type Element as XmlElement
} from '@xmldom/xmldom'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'

const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main'
const OFFICE_REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships'
const PACKAGE_REL_NS = 'http://schemas.openxmlformats.org/package/2006/relationships'
const PRESENTATION_NS = 'http://schemas.openxmlformats.org/presentationml/2006/main'
const SVG_BLIP_NS = 'http://schemas.microsoft.com/office/drawing/2016/SVG/main'
const CONTENT_TYPES_NS = 'http://schemas.openxmlformats.org/package/2006/content-types'
const SVG_EXTENSION_URI = '{96DAC541-7B7A-43D3-8B79-37D633B846F1}'

export interface SvgSlideBackground {
  slideNumber: number
  objectName: string
  svg: string
}

/**
 * Attach Office's native SVG extension to a PptxGenJS PNG image.
 *
 * PptxGenJS rasterizes SVG through DOM Image/Canvas APIs, which are absent in a
 * Dedicated Worker. The compiler supplies the exact non-text PNG fallback, so
 * this adapter keeps that public image object and adds the SVG relationship to
 * the generated OOXML without moving ZIP work back to the main thread.
 */
export function embedSvgSlideBackgrounds(
  pptxBytes: Uint8Array<ArrayBuffer>,
  backgrounds: readonly SvgSlideBackground[]
): Uint8Array<ArrayBuffer> {
  const files = unzipSync(pptxBytes)
  ensureSvgContentType(files)
  for (const background of backgrounds) embedSvgSlideBackground(files, background)
  return zipSync(files, { level: 6 })
}

function embedSvgSlideBackground(
  files: Record<string, Uint8Array>,
  background: SvgSlideBackground
): void {
  const slidePath = `ppt/slides/slide${background.slideNumber}.xml`
  const relsPath = `ppt/slides/_rels/slide${background.slideNumber}.xml.rels`
  const slide = parsePart(files, slidePath)
  const rels = parsePart(files, relsPath)
  const picture = findPictureByName(slide, background.objectName)
  const blip = requireOnlyElement(picture, DRAWING_NS, 'blip', slidePath)
  const pngRelationshipId = blip.getAttributeNS(OFFICE_REL_NS, 'embed')
  if (!pngRelationshipId) throw new Error(`PPTX background in ${slidePath} has no PNG relationship`)
  if (blip.getElementsByTagNameNS(DRAWING_NS, 'extLst').length > 0) {
    throw new Error(`PPTX background in ${slidePath} already has an extension list`)
  }

  const svgRelationshipId = nextRelationshipId(rels)
  const relationship = rels.createElementNS(PACKAGE_REL_NS, 'Relationship')
  relationship.setAttribute('Id', svgRelationshipId)
  relationship.setAttribute(
    'Type',
    'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image'
  )
  relationship.setAttribute('Target', `../media/tylina-background-${background.slideNumber}.svg`)
  const relationshipRoot = rels.documentElement
  if (!relationshipRoot) throw new Error(`PPTX archive contains an empty XML part: ${relsPath}`)
  relationshipRoot.appendChild(relationship)

  const extensionList = slide.createElementNS(DRAWING_NS, 'a:extLst')
  const extension = slide.createElementNS(DRAWING_NS, 'a:ext')
  extension.setAttribute('uri', SVG_EXTENSION_URI)
  const svgBlip = slide.createElementNS(SVG_BLIP_NS, 'asvg:svgBlip')
  svgBlip.setAttribute('xmlns:asvg', SVG_BLIP_NS)
  svgBlip.setAttributeNS(OFFICE_REL_NS, 'r:embed', svgRelationshipId)
  extension.appendChild(svgBlip)
  extensionList.appendChild(extension)
  blip.appendChild(extensionList)

  const serializer = new XMLSerializer()
  files[slidePath] = strToU8(serializer.serializeToString(slide))
  files[relsPath] = strToU8(serializer.serializeToString(rels))
  files[`ppt/media/tylina-background-${background.slideNumber}.svg`] = strToU8(
    background.svg
  )
}

function ensureSvgContentType(files: Record<string, Uint8Array>): void {
  const path = '[Content_Types].xml'
  const document = parsePart(files, path)
  const defaults = document.getElementsByTagNameNS(CONTENT_TYPES_NS, 'Default')
  for (let index = 0; index < defaults.length; index += 1) {
    if (defaults.item(index)?.getAttribute('Extension')?.toLocaleLowerCase() === 'svg') return
  }
  const entry = document.createElementNS(CONTENT_TYPES_NS, 'Default')
  entry.setAttribute('Extension', 'svg')
  entry.setAttribute('ContentType', 'image/svg+xml')
  const root = document.documentElement
  if (!root) throw new Error(`PPTX archive contains an empty XML part: ${path}`)
  root.appendChild(entry)
  files[path] = strToU8(new XMLSerializer().serializeToString(document))
}

function findPictureByName(document: XmlDocument, name: string): XmlElement {
  const pictures = document.getElementsByTagNameNS(PRESENTATION_NS, 'pic')
  for (let index = 0; index < pictures.length; index += 1) {
    const picture = pictures.item(index)
    if (!picture) continue
    const properties = picture.getElementsByTagNameNS(PRESENTATION_NS, 'cNvPr')
    for (let propertyIndex = 0; propertyIndex < properties.length; propertyIndex += 1) {
      if (properties.item(propertyIndex)?.getAttribute('name') === name) return picture
    }
  }
  throw new Error(`PPTX slide is missing its compiler background image: ${name}`)
}

function nextRelationshipId(document: XmlDocument): string {
  const relationships = document.getElementsByTagNameNS(PACKAGE_REL_NS, 'Relationship')
  let maximum = 0
  for (let index = 0; index < relationships.length; index += 1) {
    const id = relationships.item(index)?.getAttribute('Id') ?? ''
    if (!id.startsWith('rId')) continue
    const value = Number(id.slice(3))
    if (Number.isSafeInteger(value) && value > maximum) maximum = value
  }
  return `rId${maximum + 1}`
}

function requireOnlyElement(
  parent: XmlElement,
  namespace: string,
  localName: string,
  part: string
): XmlElement {
  const elements = parent.getElementsByTagNameNS(namespace, localName)
  if (elements.length !== 1 || !elements.item(0)) {
    throw new Error(`PPTX ${part} has an invalid ${localName} element`)
  }
  return elements.item(0)!
}

function parsePart(files: Record<string, Uint8Array>, path: string): XmlDocument {
  const bytes = files[path]
  if (!bytes) throw new Error(`PPTX archive is missing ${path}`)
  const document = new DOMParser().parseFromString(strFromU8(bytes), 'application/xml')
  if (document.getElementsByTagName('parsererror').length > 0) {
    throw new Error(`PPTX archive contains invalid XML in ${path}`)
  }
  return document
}
