export const typstSvgStyleScopeClass = 'typstIncrementalSvgStyleScope'

const scopedStyleAttribute = 'data-tylina-style-scope'

export function scopeTypstSvgStyles(svg: SVGElement): void {
  for (const style of svg.querySelectorAll('style')) {
    if (style.getAttribute(scopedStyleAttribute) === 'preview') {
      continue
    }

    if (style.textContent) {
      style.textContent =
        `@scope (.${typstSvgStyleScopeClass}) {\n${style.textContent}\n}`
    }
    style.setAttribute(scopedStyleAttribute, 'preview')
  }
}
