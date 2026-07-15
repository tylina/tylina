import { describe, expect, test } from 'vitest'

import {
  convertHtmlToMarkdown,
  finishHtmlToMarkdown,
  prepareHtmlToMarkdown
} from '../../../src/renderer/src/clipboard/html-to-markdown'

describe('semantic HTML to Markdown conversion', () => {
  test('extracts ChatGPT inline and display TeX without duplicating the visual KaTeX tree', () => {
    const result = convertHtmlToMarkdown(`
      <h2>Equations</h2>
      <p>Energy <span><span><math xmlns="http://www.w3.org/1998/Math/MathML">
              <semantics>
                <mrow><mi>E</mi><mo>=</mo><mi>m</mi><msup><mi>c</mi><mn>2</mn></msup></mrow>
                <annotation encoding="application/x-tex">E = mc^2</annotation>
              </semantics>
            </math></span><span aria-hidden="true"><span>VISUAL INLINE DUPLICATE</span><svg><path></path></svg></span></span>.</p>
      <span>
        <span>
          <math xmlns="http://www.w3.org/1998/Math/MathML" display="block">
            <semantics>
              <mrow><mi>x</mi><mo>=</mo><mfrac><mi>a</mi><mi>b</mi></mfrac></mrow>
              <annotation encoding="application/x-tex">x=\\frac{a}{b}</annotation>
            </semantics>
          </math>
        </span>
        <span aria-hidden="true">VISUAL DISPLAY DUPLICATE</span>
      </span>
    `)

    expect(result.fidelity).toBe('lossless')
    expect(result.extractedMathCount).toBe(2)
    expect(result.markdown).toContain('Energy $E = mc^2$.')
    expect(result.markdown).toContain('$$\nx=\\frac{a}{b}\n$$')
    expect(result.markdown).not.toContain('VISUAL INLINE DUPLICATE')
    expect(result.markdown).not.toContain('VISUAL DISPLAY DUPLICATE')
  })

  test('rejects rendered-only hidden math instead of inventing TeX from KaTeX layout', () => {
    const result = convertHtmlToMarkdown(`
      <p>Pythagoras:
        <span><span><span aria-hidden="true"><span>a</span><span>2</span><span>+</span><span>b</span><span>2</span></span></span></span>
      </p>
    `)

    expect(result.fidelity).toBe('unsupported')
    expect(result.extractedMathCount).toBe(0)
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'hidden-content-without-semantic-equivalent' })
    ]))
    expect(result.markdown).not.toContain('a2+b2')
  })

  test('converts a semantic HTML table through GFM table nodes', () => {
    const result = convertHtmlToMarkdown(`
      <table>
        <thead><tr><th align="left">Name</th><th align="right">Value</th></tr></thead>
        <tbody>
          <tr><td><strong>Alpha</strong></td><td><a href="https://example.com/a">1</a></td></tr>
          <tr><td>Beta</td><td>2</td></tr>
        </tbody>
      </table>
    `)

    expect(result.fidelity).toBe('lossless')
    expect(result.markdown).toContain('| Name')
    expect(result.markdown).toContain('| :---')
    expect(result.markdown).toContain('---: |')
    expect(result.markdown).toContain('**Alpha**')
    expect(result.markdown).toContain('[1](https://example.com/a)')
  })

  test('reports table spans that GFM cannot preserve', () => {
    const result = convertHtmlToMarkdown(`
      <table><tr><th>Group</th><th>Value</th></tr><tr><td rowspan="2">A</td><td>1</td></tr><tr><td>2</td></tr></table>
    `)

    expect(result.fidelity).toBe('degraded')
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'table-span', fidelity: 'degraded' })
    ]))
  })

  test('does not flatten Word OMML into fake plain-text math', () => {
    const result = convertHtmlToMarkdown(`
      <p>Equation <m:oMath><m:r><m:t>x</m:t></m:r></m:oMath></p>
    `)

    expect(result.fidelity).toBe('unsupported')
    expect(result.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: 'office-math-source-unavailable' })
    ]))
  })

  test('preserves headings, nested lists, quotes, links, and fenced code', () => {
    const result = convertHtmlToMarkdown(`
      <h1>Guide</h1>
      <blockquote><p>Read <a href="https://typst.app">Typst</a>.</p></blockquote>
      <ul><li>First<ol><li>Nested</li></ol></li></ul>
      <pre><code class="language-typst">#let x = 1\n#x</code></pre>
    `)

    expect(result.fidelity).toBe('lossless')
    expect(result.markdown).toContain('# Guide')
    expect(result.markdown).toContain('> Read [Typst](https://typst.app).')
    expect(result.markdown).toContain('* First')
    expect(result.markdown).toContain('1. Nested')
    expect(result.markdown).toContain('```typst\n#let x = 1\n#x\n```')
  })

  test('rewrites imported images and skips failed images while keeping alt text', () => {
    const prepared = prepareHtmlToMarkdown(`
      <p>Before <img src="https://example.com/one.png" alt="Diagram"> middle <img src="https://example.com/two.png" alt="Missing"> after.</p>
    `)
    const result = finishHtmlToMarkdown(prepared, ['assets/one.png', null])

    expect(prepared.images).toEqual([
      { source: 'https://example.com/one.png', alt: 'Diagram' },
      { source: 'https://example.com/two.png', alt: 'Missing' }
    ])
    expect(result.markdown).toContain('![Diagram](assets/one.png)')
    expect(result.markdown).toContain('middle Missing after.')
    expect(result.markdown).not.toContain('two.png')
  })

  test('does not treat styling-only spans and line breaks as rich semantics', () => {
    const result = convertHtmlToMarkdown('<div><span style="color:red">plain</span><br><span>text</span></div>')

    expect(result.fidelity).toBe('lossless')
    expect(result.hasRichSemantics).toBe(false)
  })
})
