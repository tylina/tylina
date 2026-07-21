export function parseTypstSvg(svg: string): SVGElement {
  const parsedDocument = new DOMParser().parseFromString(
    escapeSvgRawTextElementsForXml(svg.trim()),
    'image/svg+xml'
  )
  const parsedSvg = parsedDocument.documentElement
  if (!(parsedSvg instanceof SVGElement)) {
    throw new Error('Typst incremental SVG renderer did not return an SVG element')
  }
  return parsedSvg
}

export function restoreMissingLocalSvgReferences(
  rootElement: HTMLElement,
  fullSessionSvg: string,
  missingReferences: readonly string[]
): Set<string> {
  const recoverableReferences = new Set<string>()
  const targetSvg = rootElement.firstElementChild
  if (!(targetSvg instanceof SVGElement)) return recoverableReferences

  const sourceSvg = parseTypstSvg(fullSessionSvg)
  const sourceElementsById = new Map(
    [...sourceSvg.querySelectorAll('[id]')]
      .filter((element) => element.id)
      .map((element) => [element.id, element])
  )
  let targetDefinitions = targetSvg.querySelector('defs')
  if (!targetDefinitions) {
    targetDefinitions = targetSvg.ownerDocument.createElementNS(
      'http://www.w3.org/2000/svg',
      'defs'
    )
    targetSvg.prepend(targetDefinitions)
  }

  let pendingReferences = [...missingReferences]
  while (pendingReferences.length > 0) {
    let restored = false
    for (const reference of pendingReferences) {
      const sourceElement = sourceElementsById.get(reference)
      if (!sourceElement || findSvgElementById(targetSvg, reference)) continue
      recoverableReferences.add(reference)
      targetDefinitions.append(sourceElement.cloneNode(true))
      restored = true
    }
    if (!restored) return recoverableReferences
    pendingReferences = readMissingLocalSvgReferenceIds(rootElement)
  }
  return recoverableReferences
}

export function readMissingLocalSvgReferenceIds(rootElement: HTMLElement): string[] {
  const svg = rootElement.firstElementChild
  if (!(svg instanceof SVGElement)) {
    return []
  }

  const elementsById = new Map(
    [svg, ...svg.querySelectorAll('[id]')]
      .filter((element) => element.id)
      .map((element) => [element.id, element])
  )
  const missingIds = new Set<string>()
  const pendingSubtrees = [...svg.querySelectorAll('.typst-page')]
  const visitedSubtrees = new Set<Element>()
  while (pendingSubtrees.length > 0) {
    const subtree = pendingSubtrees.pop()
    if (!subtree || visitedSubtrees.has(subtree)) continue
    visitedSubtrees.add(subtree)

    for (const element of readElementsWithLocalSvgReferences(subtree)) {
      for (const attribute of [...element.attributes]) {
        const references = readLocalSvgReferenceIds(attribute.localName, attribute.value)
        for (const reference of references) {
          const referencedElement = elementsById.get(reference)
          if (referencedElement) {
            pendingSubtrees.push(referencedElement)
          } else {
            missingIds.add(reference)
          }
        }
      }
    }
  }
  return [...missingIds]
}

const localSvgReferenceSelector = [
  '[href^="#"]',
  '[clip-path*="url("]',
  '[cursor*="url("]',
  '[fill*="url("]',
  '[filter*="url("]',
  '[marker*="url("]',
  '[marker-start*="url("]',
  '[marker-mid*="url("]',
  '[marker-end*="url("]',
  '[mask*="url("]',
  '[stroke*="url("]',
  '[style*="url("]'
].join(',')

function readElementsWithLocalSvgReferences(subtree: Element): Element[] {
  const elements = subtree.matches(localSvgReferenceSelector) ? [subtree] : []
  elements.push(...subtree.querySelectorAll(localSvgReferenceSelector))
  return elements
}

function findSvgElementById(svg: SVGElement, id: string): Element | null {
  return [...svg.querySelectorAll('[id]')].find((element) => element.id === id) ?? null
}

function readLocalSvgReferenceIds(attributeName: string, value: string): string[] {
  const references: string[] = []
  const trimmedValue = value.trim()
  if (attributeName === 'href' && trimmedValue.startsWith('#')) {
    const reference = trimmedValue.slice(1)
    if (reference) references.push(reference)
  }

  let cursor = 0
  while (cursor < value.length) {
    const openIndex = value.indexOf('url(', cursor)
    if (openIndex < 0) break
    const closeIndex = value.indexOf(')', openIndex + 4)
    if (closeIndex < 0) break
    let reference = value.slice(openIndex + 4, closeIndex).trim()
    const quote = reference.at(0)
    if ((quote === '"' || quote === "'") && reference.at(-1) === quote) {
      reference = reference.slice(1, -1).trim()
    }
    if (reference.startsWith('#') && reference.length > 1) {
      references.push(reference.slice(1))
    }
    cursor = closeIndex + 1
  }
  return references
}

function escapeSvgRawTextElementsForXml(svg: string): string {
  return ['style', 'script'].reduce(escapeSvgRawTextElementForXml, svg)
}

function escapeSvgRawTextElementForXml(svg: string, tagName: string): string {
  const lowerSvg = svg.toLowerCase()
  const openToken = `<${tagName}`
  const closeToken = `</${tagName}>`
  let cursor = 0
  let result = ''

  while (cursor < svg.length) {
    const openIndex = findSvgRawTextOpenIndex(lowerSvg, openToken, cursor)
    if (openIndex < 0) {
      return result + svg.slice(cursor)
    }
    const openEnd = lowerSvg.indexOf('>', openIndex + openToken.length)
    if (openEnd < 0) {
      return svg
    }

    result += svg.slice(cursor, openEnd + 1)
    if (svg[openEnd - 1] === '/') {
      cursor = openEnd + 1
      continue
    }

    const closeIndex = lowerSvg.indexOf(closeToken, openEnd + 1)
    if (closeIndex < 0) {
      return svg
    }
    const rawText = svg.slice(openEnd + 1, closeIndex)
    const escapedText = rawText
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
    result += `${escapedText}${svg.slice(
      closeIndex,
      closeIndex + closeToken.length
    )}`
    cursor = closeIndex + closeToken.length
  }

  return result
}

function findSvgRawTextOpenIndex(
  lowerSvg: string,
  openToken: string,
  start: number
): number {
  let candidate = lowerSvg.indexOf(openToken, start)
  while (candidate >= 0) {
    const boundary = lowerSvg[candidate + openToken.length]
    if (
      boundary === '>' ||
      boundary === '/' ||
      boundary === ' ' ||
      boundary === '\t' ||
      boundary === '\r' ||
      boundary === '\n'
    ) {
      return candidate
    }
    candidate = lowerSvg.indexOf(openToken, candidate + openToken.length)
  }
  return -1
}
