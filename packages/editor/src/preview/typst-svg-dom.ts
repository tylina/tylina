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

export type TypstSvgDefinitionSnapshot = SVGDefsElement[]

export function captureTypstSvgDefinitionSnapshot(
  sourceSvg: SVGElement
): TypstSvgDefinitionSnapshot {
  return readDirectSvgDefinitionGroups(sourceSvg)
    .map((group) => group.cloneNode(true) as SVGDefsElement)
}

export function synchronizeTypstSvgDefinitions(
  targetSvg: SVGElement,
  sourceGroups: TypstSvgDefinitionSnapshot
): Set<string> {
  const synchronizedIds = new Set<string>()
  const targetGroups = readDirectSvgDefinitionGroups(targetSvg)
  const targetElementsById = collectSvgDefinitionElementsById(targetGroups)

  for (const [groupIndex, sourceGroup] of sourceGroups.entries()) {
    const targetGroup = resolveTargetSvgDefinitionGroup({
      targetSvg,
      targetGroups,
      sourceGroup,
      groupIndex
    })
    for (const sourceDefinition of [...sourceGroup.children]) {
      const sourceIds = readSvgElementIds(sourceDefinition)
      if (
        sourceIds.length === 0 ||
        sourceIds.every((id) => targetElementsById.has(id))
      ) {
        continue
      }

      const existingDefinition = sourceIds
        .map((id) => targetElementsById.get(id))
        .find((element): element is Element => Boolean(element))
      const existingRoot = existingDefinition
        ? findDirectSvgDefinitionChild(targetGroup, existingDefinition)
        : null
      if (existingRoot) {
        for (const id of readSvgElementIds(existingRoot)) {
          targetElementsById.delete(id)
        }
      }

      const synchronizedDefinition = sourceDefinition.cloneNode(true) as Element
      if (existingRoot) {
        existingRoot.replaceWith(synchronizedDefinition)
      } else {
        targetGroup.append(synchronizedDefinition)
      }
      for (const element of [
        synchronizedDefinition,
        ...synchronizedDefinition.querySelectorAll('[id]')
      ]) {
        if (!element.id) continue
        targetElementsById.set(element.id, element)
        synchronizedIds.add(element.id)
      }
    }
  }

  return synchronizedIds
}

function readDirectSvgDefinitionGroups(svg: SVGElement): SVGDefsElement[] {
  return [...svg.children].filter(
    (element): element is SVGDefsElement =>
      element instanceof SVGElement && element.localName === 'defs'
  )
}

function collectSvgDefinitionElementsById(
  groups: readonly SVGDefsElement[]
): Map<string, Element> {
  return new Map(
    groups
      .flatMap((group) => [...group.querySelectorAll('[id]')])
      .filter((element) => element.id)
      .map((element) => [element.id, element])
  )
}

function collectSvgElementsById(svg: SVGElement): Map<string, Element> {
  return new Map(
    [svg, ...svg.querySelectorAll('[id]')]
      .filter((element) => element.id)
      .map((element) => [element.id, element])
  )
}

function resolveTargetSvgDefinitionGroup({
  targetSvg,
  targetGroups,
  sourceGroup,
  groupIndex
}: {
  targetSvg: SVGElement
  targetGroups: SVGDefsElement[]
  sourceGroup: SVGDefsElement
  groupIndex: number
}): SVGDefsElement {
  const className = sourceGroup.getAttribute('class')
  const existingGroup = (
    className
      ? targetGroups.find((group) => group.getAttribute('class') === className)
      : targetGroups[groupIndex]
  )
  if (existingGroup) return existingGroup

  const targetGroup = sourceGroup.cloneNode(false) as SVGDefsElement
  const firstNonDefinition = [...targetSvg.children]
    .find((element) => element.localName !== 'defs')
  targetSvg.insertBefore(targetGroup, firstNonDefinition ?? null)
  targetGroups.push(targetGroup)
  return targetGroup
}

function readSvgElementIds(element: Element): string[] {
  return [element, ...element.querySelectorAll('[id]')]
    .map((candidate) => candidate.id)
    .filter(Boolean)
}

function findDirectSvgDefinitionChild(
  group: SVGDefsElement,
  element: Element
): Element | null {
  let current: Element | null = element
  while (current) {
    if (current.parentNode === group) return current
    current = current.parentNode instanceof Element
      ? current.parentNode
      : null
  }
  return null
}

export function readMissingLocalSvgReferenceIds(rootElement: HTMLElement): string[] {
  return inspectLocalSvgReferences(rootElement).missingReferences
}

export function inspectLocalSvgReferences(rootElement: HTMLElement): {
  missingReferences: string[]
  definedIds: Set<string>
} {
  const svg = rootElement.firstElementChild
  if (!(svg instanceof SVGElement)) {
    return {
      missingReferences: [],
      definedIds: new Set()
    }
  }

  const elementsById = collectSvgElementsById(svg)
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
  return {
    missingReferences: [...missingIds],
    definedIds: new Set(elementsById.keys())
  }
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
