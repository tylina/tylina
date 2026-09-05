import type {
  Element as HastElement,
  Nodes as HastNode,
  Parents as HastParent
} from 'hast'
import type {
  Image as MdastImage,
  Nodes as MdastNode,
  Parents as MdastParent,
  Root as MdastRoot,
  Text as MdastText
} from 'mdast'
import { fromHtml } from 'hast-util-from-html'
import { toHtml } from 'hast-util-to-html'
import { toMdast, type Handle as HastElementHandler } from 'hast-util-to-mdast'
import { MathMLToLaTeX } from 'mathml-to-latex'
import { gfmToMarkdown } from 'mdast-util-gfm'
import {
  mathToMarkdown,
  type InlineMath as MdastInlineMath,
  type Math as MdastMath
} from 'mdast-util-math'
import { toMarkdown } from 'mdast-util-to-markdown'

export type HtmlToMarkdownFidelity = 'lossless' | 'degraded' | 'unsupported'

export type HtmlToMarkdownDiagnosticCode =
  | 'hidden-content-without-semantic-equivalent'
  | 'invalid-math-display'
  | 'missing-tex-annotation'
  | 'office-math-source-unavailable'
  | 'table-span'
  | 'unsupported-html-semantics'

export interface HtmlToMarkdownDiagnostic {
  code: HtmlToMarkdownDiagnosticCode
  fidelity: Exclude<HtmlToMarkdownFidelity, 'lossless'>
  message: string
  offset?: number
}

export interface HtmlMarkdownImage {
  source: string
  alt: string
  title?: string
}

export interface PreparedHtmlToMarkdown {
  fidelity: HtmlToMarkdownFidelity
  diagnostics: readonly HtmlToMarkdownDiagnostic[]
  extractedMathCount: number
  hasRichSemantics: boolean
  sourceCodeOnly: boolean
  images: readonly HtmlMarkdownImage[]
  tree: MdastRoot
}

export interface HtmlToMarkdownResult {
  markdown: string
  fidelity: HtmlToMarkdownFidelity
  diagnostics: readonly HtmlToMarkdownDiagnostic[]
  extractedMathCount: number
  hasRichSemantics: boolean
  sourceCodeOnly: boolean
  images: readonly HtmlMarkdownImage[]
}

export function prepareHtmlToMarkdown(html: string): PreparedHtmlToMarkdown {
  const tree = fromHtml(html, { fragment: true })
  const diagnostics: HtmlToMarkdownDiagnostic[] = []
  removeHiddenPresentation(tree, diagnostics)
  const inspection = inspectHtmlTree(tree, diagnostics)

  let extractedMathCount = 0
  const handleMath: HastElementHandler = (state, element) => {
    const latex = readMathLatex(element)
    if (latex === null) return undefined
    extractedMathCount += 1
    const result: MdastInlineMath | MdastMath = isDisplayMath(element)
      ? { type: 'math', value: latex }
      : { type: 'inlineMath', value: latex }
    state.patch(element, result)
    return result
  }
  const markdownTree = toMdast(tree, {
    document: true,
    handlers: { math: handleMath }
  }) as MdastRoot
  const images = collectMarkdownImages(markdownTree)

  return {
    fidelity: highestFidelity(diagnostics),
    diagnostics,
    extractedMathCount,
    hasRichSemantics: inspection.hasRichSemantics || images.length > 0,
    sourceCodeOnly: isSourceCodeOnly(tree),
    images,
    tree: markdownTree
  }
}

export function finishHtmlToMarkdown(
  prepared: PreparedHtmlToMarkdown,
  imagePaths: readonly (string | null)[] = prepared.images.map((image) => image.source)
): HtmlToMarkdownResult {
  const tree = structuredClone(prepared.tree)
  rewriteMarkdownImages(tree, imagePaths)
  return {
    markdown: toMarkdown(tree, {
      extensions: [gfmToMarkdown(), mathToMarkdown()]
    }),
    fidelity: prepared.fidelity,
    diagnostics: prepared.diagnostics,
    extractedMathCount: prepared.extractedMathCount,
    hasRichSemantics: prepared.hasRichSemantics,
    sourceCodeOnly: prepared.sourceCodeOnly,
    images: prepared.images
  }
}

export function convertHtmlToMarkdown(html: string): HtmlToMarkdownResult {
  return finishHtmlToMarkdown(prepareHtmlToMarkdown(html))
}

interface HtmlInspection {
  hasRichSemantics: boolean
}

function inspectHtmlTree(
  root: HastParent,
  diagnostics: HtmlToMarkdownDiagnostic[]
): HtmlInspection {
  let hasRichSemantics = false
  visitHast(root, (element) => {
    if (RICH_HTML_ELEMENTS.has(element.tagName)) hasRichSemantics = true
    if (element.tagName === 'math' && readMathLatex(element) === null) {
      diagnostics.push(createDiagnostic(
        'missing-tex-annotation',
        'unsupported',
        'MathML could not be converted to TeX.',
        element
      ))
    }
    if (
      element.tagName === 'math' &&
      element.properties.display !== undefined &&
      element.properties.display !== 'inline' &&
      element.properties.display !== 'block'
    ) {
      diagnostics.push(createDiagnostic(
        'invalid-math-display',
        'unsupported',
        'MathML display must be inline or block.',
        element
      ))
    }
    if (element.tagName === 'm:omath' || element.tagName === 'm:omathpara') {
      diagnostics.push(createDiagnostic(
        'office-math-source-unavailable',
        'unsupported',
        'Office MathML requires a dedicated semantic converter.',
        element
      ))
    }
    if (
      (element.tagName === 'td' || element.tagName === 'th') &&
      (numericProperty(element, 'rowSpan') > 1 || numericProperty(element, 'colSpan') > 1)
    ) {
      diagnostics.push(createDiagnostic(
        'table-span',
        'degraded',
        'Markdown tables cannot preserve rowSpan or colSpan.',
        element
      ))
    }
    if (DEGRADED_HTML_ELEMENTS.has(element.tagName)) {
      diagnostics.push(createDiagnostic(
        'unsupported-html-semantics',
        'degraded',
        `Markdown cannot preserve the semantics of <${element.tagName}>.`,
        element
      ))
    }
    if (UNSUPPORTED_HTML_ELEMENTS.has(element.tagName)) {
      diagnostics.push(createDiagnostic(
        'unsupported-html-semantics',
        'unsupported',
        `Rich paste cannot preserve <${element.tagName}> content.`,
        element
      ))
    }
  })
  return { hasRichSemantics }
}

function removeHiddenPresentation(
  parent: HastParent,
  diagnostics: HtmlToMarkdownDiagnostic[]
): void {
  const hasSemanticMath = parent.children.some((child) => containsAnnotatedMath(child))
  const visibleChildren: HastNode[] = []
  for (const child of parent.children) {
    if (child.type === 'element' && isAriaHidden(child)) {
      if (hasMeaningfulContent(child) && !hasSemanticMath) {
        diagnostics.push(createDiagnostic(
          'hidden-content-without-semantic-equivalent',
          'unsupported',
          'Hidden rendered content has no standard semantic equivalent.',
          child
        ))
      }
      continue
    }
    if ('children' in child) removeHiddenPresentation(child, diagnostics)
    visibleChildren.push(child)
  }
  const children = parent.children as HastNode[]
  children.splice(0, children.length, ...visibleChildren)
}

function readMathLatex(math: HastElement): string | null {
  const cached = mathLatexCache.get(math)
  if (cached !== undefined) return cached
  const annotated = readMathTexAnnotation(math)
  if (annotated !== null) {
    mathLatexCache.set(math, annotated)
    return annotated
  }
  try {
    const latex = MathMLToLaTeX.convert(toHtml(math)).trim()
    const result = latex || null
    mathLatexCache.set(math, result)
    return result
  } catch {
    mathLatexCache.set(math, null)
    return null
  }
}

function readMathTexAnnotation(math: HastElement): string | null {
  for (const child of math.children) {
    if (child.type !== 'element' || child.tagName !== 'semantics') continue
    const values: string[] = []
    for (const semanticChild of child.children) {
      if (
        semanticChild.type === 'element' &&
        semanticChild.tagName === 'annotation' &&
        String(semanticChild.properties.encoding ?? '').toLowerCase() === 'application/x-tex'
      ) {
        values.push(textContent(semanticChild))
      }
    }
    if (values.length === 0) return null
    const first = values[0]
    return values.every((value) => value === first) ? first : null
  }
  return null
}

function isDisplayMath(math: HastElement): boolean {
  return math.properties.display === 'block'
}

function containsAnnotatedMath(node: HastNode): boolean {
  if (node.type === 'element' && node.tagName === 'math') {
    return readMathLatex(node) !== null
  }
  return 'children' in node && node.children.some((child) => containsAnnotatedMath(child))
}

function hasMeaningfulContent(node: HastNode): boolean {
  if (node.type === 'text') return node.value.trim().length > 0
  if (node.type === 'element' && MEANINGFUL_EMPTY_ELEMENTS.has(node.tagName)) return true
  return 'children' in node && node.children.some((child) => hasMeaningfulContent(child))
}

function isSourceCodeOnly(root: HastParent): boolean {
  let hasCode = false
  let hasMeaningfulContentOutsideCode = false
  const visit = (node: HastNode, insideCode: boolean): void => {
    if (node.type === 'text') {
      if (!insideCode && node.value.trim()) hasMeaningfulContentOutsideCode = true
      return
    }
    if (node.type !== 'element') return
    const nextInsideCode = insideCode || node.tagName === 'pre' || node.tagName === 'code'
    if (nextInsideCode && !insideCode) hasCode = true
    if (!nextInsideCode && MEANINGFUL_EMPTY_ELEMENTS.has(node.tagName)) {
      hasMeaningfulContentOutsideCode = true
    }
    for (const child of node.children) visit(child, nextInsideCode)
  }
  for (const child of root.children) visit(child, false)
  return hasCode && !hasMeaningfulContentOutsideCode
}

function isAriaHidden(element: HastElement): boolean {
  const value = element.properties.ariaHidden
  return value === true || value === 'true'
}

function textContent(node: HastNode): string {
  if (node.type === 'text') return node.value
  return 'children' in node
    ? node.children.map((child) => textContent(child)).join('')
    : ''
}

function numericProperty(element: HastElement, key: 'rowSpan' | 'colSpan'): number {
  const value = element.properties[key]
  return typeof value === 'number' ? value : Number(value ?? 0)
}

function collectMarkdownImages(root: MdastRoot): HtmlMarkdownImage[] {
  const images: HtmlMarkdownImage[] = []
  visitMdast(root, (node) => {
    if (node.type !== 'image') return
    images.push({
      source: node.url,
      alt: node.alt ?? '',
      ...(node.title ? { title: node.title } : {})
    })
  })
  return images
}

function rewriteMarkdownImages(
  parent: MdastParent,
  imagePaths: readonly (string | null)[]
): void {
  let imageIndex = 0
  const rewrite = (current: MdastParent): void => {
    const children: MdastNode[] = []
    for (const child of current.children) {
      if (child.type === 'image') {
        const path = imagePaths[imageIndex] ?? null
        imageIndex += 1
        if (path) {
          children.push({ ...child, url: path } satisfies MdastImage)
        } else if (child.alt) {
          children.push({ type: 'text', value: child.alt } satisfies MdastText)
        }
        continue
      }
      if ('children' in child) rewrite(child)
      children.push(child)
    }
    const currentChildren = current.children as MdastNode[]
    currentChildren.splice(0, currentChildren.length, ...children)
  }
  rewrite(parent)
}

function visitHast(parent: HastParent, visitor: (element: HastElement) => void): void {
  for (const child of parent.children) {
    if (child.type !== 'element') continue
    visitor(child)
    visitHast(child, visitor)
  }
}

function visitMdast(parent: MdastParent, visitor: (node: MdastNode) => void): void {
  for (const child of parent.children) {
    visitor(child)
    if ('children' in child) visitMdast(child, visitor)
  }
}

function createDiagnostic(
  code: HtmlToMarkdownDiagnosticCode,
  fidelity: Exclude<HtmlToMarkdownFidelity, 'lossless'>,
  message: string,
  element: HastElement
): HtmlToMarkdownDiagnostic {
  const offset = element.position?.start.offset
  return {
    code,
    fidelity,
    message,
    ...(typeof offset === 'number' ? { offset } : {})
  }
}

function highestFidelity(
  diagnostics: readonly HtmlToMarkdownDiagnostic[]
): HtmlToMarkdownFidelity {
  if (diagnostics.some((diagnostic) => diagnostic.fidelity === 'unsupported')) {
    return 'unsupported'
  }
  return diagnostics.length > 0 ? 'degraded' : 'lossless'
}

const RICH_HTML_ELEMENTS = new Set([
  'a', 'audio', 'b', 'blockquote', 'code', 'del', 'dl', 'em', 'h1', 'h2', 'h3',
  'h4', 'h5', 'h6', 'hr', 'i', 'img', 'li', 'math', 'ol', 'p', 'pre', 's',
  'strike', 'strong', 'table', 'ul', 'video'
])

const DEGRADED_HTML_ELEMENTS = new Set([
  'caption', 'details', 'figcaption', 'figure', 'mark', 'ruby', 'sub', 'summary',
  'sup', 'u'
])

const UNSUPPORTED_HTML_ELEMENTS = new Set([
  'applet', 'canvas', 'embed', 'iframe', 'object', 'svg'
])

const MEANINGFUL_EMPTY_ELEMENTS = new Set(['img', 'input', 'video', 'audio', 'canvas', 'svg'])

const mathLatexCache = new WeakMap<HastElement, string | null>()
