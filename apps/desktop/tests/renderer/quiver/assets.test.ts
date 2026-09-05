import { existsSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { describe, expect, test } from 'vitest'

const quiverRoot = resolve(process.cwd(), '../../packages/editor/public/quiver')

describe('bundled Quiver runtime', () => {
  test('allows the same-origin bundled editor through the renderer CSP', () => {
    const rendererIndex = readFileSync(resolve('src/renderer/index.html'), 'utf8')
    const frameSource = rendererIndex.match(/frame-src ([^;"]+)/u)?.[1] ?? ''

    expect(frameSource.split(/\s+/u)).toContain("'self'")
    expect(frameSource).toContain('https://ui.perfetto.dev')
  })

  test('contains every static asset referenced by the offline entry point', () => {
    const indexPath = resolve(quiverRoot, 'index.html')
    const index = readFileSync(indexPath, 'utf8')
    const references = [...index.matchAll(/(?:href|src)="([^"#]+)"/gu)]
      .map((match) => match[1])
      .filter((path): path is string => Boolean(path))

    expect(references.length).toBeGreaterThan(10)
    for (const reference of references) {
      expect(existsSync(resolve(dirname(indexPath), reference)), reference).toBe(true)
    }
    expect(index).toContain("connect-src 'none'")
    expect(index).not.toContain('serviceWorker')
    expect(index).not.toContain('Workbox')
  })

  test('bundles every KaTeX font and does not load the optional renderer from a CDN', () => {
    const katexCssPath = resolve(quiverRoot, 'KaTeX/katex.css')
    const katexCss = readFileSync(katexCssPath, 'utf8')
    const fontReferences = [...katexCss.matchAll(/url\(([^)]+)\)/gu)]
      .map((match) => match[1]?.replaceAll(/["']/gu, ''))
      .filter((path): path is string => Boolean(path))

    expect(fontReferences.length).toBeGreaterThan(0)
    for (const reference of fontReferences) {
      expect(existsSync(resolve(dirname(katexCssPath), reference)), reference).toBe(true)
    }

    const ui = readFileSync(resolve(quiverRoot, 'ui.mjs'), 'utf8')
    expect(ui).not.toContain('cdn.jsdelivr.net')
    expect(ui).toContain('this.data["quiver.renderer"] = "katex"')
  })

  test('uses the versioned parent-only Tylina export bridge', () => {
    const ui = readFileSync(resolve(quiverRoot, 'ui.mjs'), 'utf8')
    const index = readFileSync(resolve(quiverRoot, 'index.html'), 'utf8')

    expect(ui).toContain('e.source !== window.parent')
    expect(ui).toContain('exportTylinaFletcher(')
    expect(ui).toContain('window.tex2typst')
    expect(index).toContain('<script src="tex2typst.min.js"></script>')
    expect(ui).toContain('request.type !== "tylina:quiver-export"')
    expect(ui).toContain('type: "tylina:quiver-export-result"')
    expect(ui).toContain('type: "tylina:quiver-export-error"')
    expect(ui).toContain('type: "tylina:quiver-ready"')
    expect(readFileSync(resolve(quiverRoot, 'THIRD_PARTY_NOTICES.txt'), 'utf8'))
      .toContain('MIT License')
    expect(readFileSync(resolve(quiverRoot, 'TEX2TYPST_LICENSE.txt'), 'utf8'))
      .toContain('Apache License')
  })

  test('bundles a general TeX-to-Typst math converter for Fletcher labels', () => {
    const context = { window: {} as { tex2typst?: (source: string) => string } }
    runInNewContext(
      readFileSync(resolve(quiverRoot, 'tex2typst.min.js'), 'utf8'),
      context
    )

    expect(context.window.tex2typst?.('\\bullet')).toBe('bullet')
    expect(context.window.tex2typst?.('\\frac{a}{b}')).toBe('a/b')
  })
})
