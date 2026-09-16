import { strToU8, unzipSync, zipSync } from 'fflate'
import { describe, expect, test } from 'vitest'

import { ingestSourceDocument } from '../src/ingestion/index'
import { ingestPdf, type PdfOcrProvider } from '../src/ingestion/pdf'

describe('portable source document ingestion', () => {
  test('extracts semantic Word paragraphs and tables from OOXML', async () => {
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('word/document.xml'),
      'word/_rels/document.xml.rels': relationships([
        ['rIdLink', 'hyperlink', 'https://example.com/project', true],
        ['rIdCredentialLink', 'hyperlink', 'https://user:secret@example.com/private', true],
        ['rIdFootnotes', 'footnotes', 'footnotes.xml']
      ]),
      'word/document.xml': `<?xml version="1.0"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
          xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
          <w:body>
            <w:p><w:pPr><w:outlineLvl w:val="0"/></w:pPr><w:r><w:t>Research Plan</w:t></w:r></w:p>
            <w:p><w:r><w:t>Evidence before claims.</w:t></w:r></w:p>
            <w:p><w:hyperlink r:id="rIdLink"><w:r><w:t>Project</w:t></w:r></w:hyperlink></w:p>
            <w:p><w:hyperlink r:id="rIdCredentialLink"><w:r><w:t>Private link</w:t></w:r></w:hyperlink></w:p>
            <w:p><w:r><w:instrText>HYPERLINK "https://field.invalid"</w:instrText></w:r><w:r><w:t>Visible field</w:t></w:r></w:p>
            <m:oMath><m:r><m:t>x + 1</m:t></m:r></m:oMath>
            <w:tbl>
              <w:tr><w:tc><w:p><w:r><w:t>Source</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Status</w:t></w:r></w:p></w:tc></w:tr>
              <w:tr><w:tc><w:p><w:r><w:t>Paper A</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Read</w:t></w:r></w:p></w:tc></w:tr>
            </w:tbl>
          </w:body>
        </w:document>`
    })

    const result = await ingestSourceDocument({ name: 'plan.docx', bytes })

    expect(result.markdown).toContain('# Research Plan')
    expect(result.markdown).toContain('Evidence before claims.')
    expect(result.markdown).toContain('[Project](https://example.com/project)')
    expect(result.markdown).toContain('Private link')
    expect(result.markdown).not.toContain('user:secret')
    expect(result.markdown).toContain('Visible field')
    expect(result.markdown).not.toContain('field.invalid')
    expect(result.markdown).toContain('| Source | Status |')
    expect(result.markdown).toContain('| Paper A | Read |')
    expect(result.receipt).toMatchObject({
      sourceFormat: 'docx',
      sourceBytes: bytes.byteLength,
      requiresOcr: false
    })
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'docx-math-preserved' }))
    expect(result.markdown).toContain('[Office equation source](')
    expect(result.resources).toEqual([expect.objectContaining({
      sourcePart: 'word/document.xml#equation-1',
      suggestedName: 'equation-1.omml.xml',
      kind: 'data',
      mimeType: 'application/xml'
    })])
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'docx-related-content-omitted'
    }))
  })

  test('extracts relationship-owned Word images as bounded import resources', async () => {
    const image = tinyPng()
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('word/document.xml'),
      'word/_rels/document.xml.rels': relationships([
        ['rIdImage', 'image', 'media/evidence.png']
      ]),
      'word/media/evidence.png': image,
      'word/document.xml': `<?xml version="1.0"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"
          xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <w:body><w:p><w:r><w:t>Evidence</w:t></w:r><w:r><w:drawing>
            <wp:inline><wp:docPr name="Figure 1" descr="Measured result"/>
              <a:graphic><a:graphicData><pic:pic><pic:blipFill>
                <a:blip r:embed="rIdImage"/>
              </pic:blipFill></pic:pic></a:graphicData></a:graphic>
            </wp:inline>
          </w:drawing></w:r></w:p></w:body>
        </w:document>`
    })

    const result = await ingestSourceDocument({ name: 'evidence.docx', bytes })

    expect(result.markdown).toContain('![Measured result](tylina-import-resource://resource-1)')
    expect(result.resources).toEqual([expect.objectContaining({
      id: 'resource-1',
      reference: 'tylina-import-resource://resource-1',
      sourcePart: 'word/media/evidence.png',
      suggestedName: 'evidence.png',
      mimeType: 'image/png',
      kind: 'image',
      bytes: image
    })])
    expect(result.receipt).toMatchObject({ resourceCount: 1, resourceBytes: image.byteLength })
    expect(result.warnings).not.toContainEqual(expect.objectContaining({
      code: 'docx-media-omitted'
    }))
  })

  test('preserves Word table images and equations in their cells', async () => {
    const image = tinyPng()
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('word/document.xml'),
      'word/_rels/document.xml.rels': relationships([
        ['rIdImage', 'image', 'media/table.png']
      ]),
      'word/media/table.png': image,
      'word/document.xml': `<?xml version="1.0"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"
          xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"
          xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <w:body><w:tbl><w:tr><w:tc><w:p>
            <w:r><w:t>Evidence </w:t><w:drawing><wp:inline>
              <wp:docPr name="Table figure" descr="Table figure"/>
              <a:graphic><a:graphicData><pic:pic><pic:blipFill>
                <a:blip r:embed="rIdImage"/>
              </pic:blipFill></pic:pic></a:graphicData></a:graphic>
            </wp:inline></w:drawing></w:r>
            <m:oMath><m:r><m:t>x + 1</m:t></m:r></m:oMath>
          </w:p></w:tc></w:tr></w:tbl></w:body>
        </w:document>`
    })

    const result = await ingestSourceDocument({ name: 'table-resources.docx', bytes })

    expect(result.markdown).toContain(
      '![Table figure](tylina-import-resource://resource-1)'
    )
    expect(result.markdown).toContain(
      '[Office equation source](tylina-import-resource://resource-2)'
    )
    expect(result.resources).toEqual([
      expect.objectContaining({ sourcePart: 'word/media/table.png', bytes: image }),
      expect.objectContaining({
        sourcePart: 'word/document.xml#equation-1',
        suggestedName: 'equation-1.omml.xml'
      })
    ])
    expect(result.warnings).not.toContainEqual(expect.objectContaining({
      code: 'docx-media-omitted'
    }))
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'docx-math-preserved'
    }))
  })

  test('preserves Word chart parts and embedded objects without executing them', async () => {
    const embedded = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])
    const chartWorkbook = Uint8Array.from([0x50, 0x4b, 0x03, 0x04])
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('word/document.xml'),
      'word/_rels/document.xml.rels': relationships([
        ['rIdChart', 'chart', 'charts/chart1.xml'],
        ['rIdObject', 'oleObject', 'embeddings/object1.bin']
      ]),
      'word/charts/chart1.xml': '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>',
      'word/charts/_rels/chart1.xml.rels': relationships([
        ['rIdStyle', 'chartStyle', 'style1.xml'],
        ['rIdWorkbook', 'package', '../embeddings/chart-data.xlsx']
      ]),
      'word/charts/style1.xml': '<cs:chartStyle xmlns:cs="http://schemas.microsoft.com/office/drawing/2012/chartStyle"/>',
      'word/embeddings/chart-data.xlsx': chartWorkbook,
      'word/embeddings/object1.bin': embedded,
      'word/document.xml': `<?xml version="1.0"?>
        <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"
          xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
          xmlns:o="urn:schemas-microsoft-com:office:office"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <w:body>
            <w:p><w:r><w:drawing><c:chart r:id="rIdChart"/></w:drawing></w:r></w:p>
            <w:p><w:r><w:object><o:OLEObject r:id="rIdObject"/></w:object></w:r></w:p>
          </w:body>
        </w:document>`
    })

    const result = await ingestSourceDocument({ name: 'objects.docx', bytes })

    expect(result.markdown).toContain('[Word chart source bundle](')
    expect(result.markdown).toContain('[Embedded Word object](')
    expect(result.resources).toEqual([
      expect.objectContaining({
        sourcePart: 'word/charts/chart1.xml',
        suggestedName: 'chart1.ooxml-chart.zip',
        mimeType: 'application/zip',
        kind: 'data'
      }),
      expect.objectContaining({
        sourcePart: 'word/embeddings/object1.bin',
        suggestedName: 'object1.bin',
        kind: 'other',
        bytes: embedded
      })
    ])
    expect(Object.keys(unzipSync(result.resources[0].bytes)).sort()).toEqual([
      'word/charts/_rels/chart1.xml.rels',
      'word/charts/chart1.xml',
      'word/charts/style1.xml',
      'word/embeddings/chart-data.xlsx'
    ])
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'docx-chart-preserved'
    }))
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'docx-embedded-object-preserved'
    }))
  })

  test('extracts slide order, tables, notes, and reports omitted media', async () => {
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('ppt/presentation.xml'),
      'ppt/presentation.xml': `<?xml version="1.0"?>
        <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst><p:sldId r:id="rId2"/><p:sldId r:id="rId1"/></p:sldIdLst>
        </p:presentation>`,
      'ppt/_rels/presentation.xml.rels': relationships([
        ['rId1', 'slide', 'slides/slide1.xml'],
        ['rId2', 'slide', '/ppt/slides/slide2.xml']
      ]),
      'ppt/slides/slide1.xml': slideXml('Second', false),
      'ppt/slides/slide2.xml': slideXml('First', true, true),
      'ppt/slides/_rels/slide2.xml.rels': relationships([
        ['rId9', 'notesSlide', '../notesSlides/notesSlide1.xml'],
        ['rId10', 'hyperlink', 'https://example.com/slides', true]
      ]),
      'ppt/notesSlides/notesSlide1.xml': `<?xml version="1.0"?>
        <p:notes xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
          <p:cSld><p:spTree><p:sp><p:txBody><a:p><a:r><a:t>Verify the evidence.</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld>
        </p:notes>`
    })

    const result = await ingestSourceDocument({ name: 'brief.pptx', bytes })

    expect(result.markdown.indexOf('## Slide 1: First')).toBeLessThan(
      result.markdown.indexOf('## Slide 2: Second')
    )
    expect(result.markdown).toContain('### Speaker Notes')
    expect(result.markdown).toContain('Verify the evidence.')
    expect(result.markdown).toContain('[Body text](https://example.com/slides)')
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'pptx-media-omitted' }))
    expect(result.warnings).toContainEqual(expect.objectContaining({ code: 'pptx-math-preserved' }))
    expect(result.markdown).toContain('[Office equation source](')
    expect(result.receipt.slideCount).toBe(2)
  })

  test('extracts slide pictures through their explicit image relationship', async () => {
    const image = tinyPng()
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('ppt/presentation.xml'),
      'ppt/presentation.xml': `<?xml version="1.0"?>
        <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst><p:sldId r:id="rId1"/></p:sldIdLst>
        </p:presentation>`,
      'ppt/_rels/presentation.xml.rels': relationships([
        ['rId1', 'slide', 'slides/slide1.xml']
      ]),
      'ppt/slides/slide1.xml': `<?xml version="1.0"?>
        <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:cSld><p:spTree><p:pic>
            <p:nvPicPr><p:cNvPr name="Experiment" descr="Microscope image"/></p:nvPicPr>
            <p:blipFill><a:blip r:embed="rIdImage"/></p:blipFill>
          </p:pic></p:spTree></p:cSld>
        </p:sld>`,
      'ppt/slides/_rels/slide1.xml.rels': relationships([
        ['rIdImage', 'image', '../media/microscope.png']
      ]),
      'ppt/media/microscope.png': image
    })

    const result = await ingestSourceDocument({ name: 'slides.pptx', bytes })

    expect(result.markdown).toContain('![Microscope image](tylina-import-resource://resource-1)')
    expect(result.resources).toEqual([expect.objectContaining({
      sourcePart: 'ppt/media/microscope.png',
      mimeType: 'image/png',
      bytes: image
    })])
    expect(result.warnings).not.toContainEqual(expect.objectContaining({
      code: 'pptx-media-omitted'
    }))
  })

  test('preserves PowerPoint chart parts and embedded objects as inert resources', async () => {
    const embedded = Uint8Array.from([0x50, 0x4b, 0x03, 0x04])
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('ppt/presentation.xml'),
      'ppt/presentation.xml': `<?xml version="1.0"?>
        <p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:sldIdLst><p:sldId r:id="rId1"/></p:sldIdLst>
        </p:presentation>`,
      'ppt/_rels/presentation.xml.rels': relationships([
        ['rId1', 'slide', 'slides/slide1.xml']
      ]),
      'ppt/slides/slide1.xml': `<?xml version="1.0"?>
        <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <p:cSld><p:spTree>
            <p:graphicFrame><a:graphic><a:graphicData><c:chart r:id="rIdChart"/></a:graphicData></a:graphic></p:graphicFrame>
            <p:graphicFrame><a:graphic><a:graphicData><p:oleObj r:id="rIdObject"/></a:graphicData></a:graphic></p:graphicFrame>
          </p:spTree></p:cSld>
        </p:sld>`,
      'ppt/slides/_rels/slide1.xml.rels': relationships([
        ['rIdChart', 'chart', '../charts/chart1.xml'],
        ['rIdObject', 'oleObject', '../embeddings/object1.bin']
      ]),
      'ppt/charts/chart1.xml': '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>',
      'ppt/embeddings/object1.bin': embedded
    })

    const result = await ingestSourceDocument({ name: 'objects.pptx', bytes })

    expect(result.markdown).toContain('[PowerPoint chart source bundle](')
    expect(result.markdown).toContain('[Embedded PowerPoint object](')
    expect(result.resources).toEqual([
      expect.objectContaining({
        sourcePart: 'ppt/charts/chart1.xml',
        suggestedName: 'chart1.ooxml-chart.zip',
        mimeType: 'application/zip',
        kind: 'data'
      }),
      expect.objectContaining({
        sourcePart: 'ppt/embeddings/object1.bin', kind: 'other', bytes: embedded
      })
    ])
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'pptx-chart-preserved'
    }))
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'pptx-embedded-object-preserved'
    }))
  })

  test('extracts workbook sheets, shared strings, values, and formulas', async () => {
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('xl/workbook.xml'),
      'xl/workbook.xml': `<?xml version="1.0"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets><sheet name="Results" r:id="rId1"/></sheets>
        </workbook>`,
      'xl/_rels/workbook.xml.rels': relationships([
        ['rId1', 'worksheet', 'worksheets/sheet1.xml'],
        ['rId2', 'sharedStrings', 'sharedStrings.xml']
      ]),
      'xl/worksheets/_rels/sheet1.xml.rels': relationships([
        ['rIdLink', 'hyperlink', 'https://example.com/results', true],
        ['rIdDrawing', 'drawing', '../drawings/drawing1.xml']
      ]),
      'xl/sharedStrings.xml': `<?xml version="1.0"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><t>Metric</t></si><si><t>Value</t></si><si><t>Accuracy</t></si></sst>`,
      'xl/worksheets/sheet1.xml': `<?xml version="1.0"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheetData>
            <row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row>
            <row r="2"><c r="A2" t="s"><v>2</v></c><c r="B2"><f>IF(A2="&#96;",9/10,0)</f><v>0.9</v></c></row>
          </sheetData>
          <hyperlinks><hyperlink ref="A2" r:id="rIdLink"/></hyperlinks>
          <drawing r:id="rIdDrawing"/>
        </worksheet>`
    })

    const result = await ingestSourceDocument({ name: 'results.xlsx', bytes })

    expect(result.markdown).toContain('## Results')
    expect(result.markdown).toContain('| Metric | Value |')
    expect(result.markdown).toContain('| [Accuracy](https://example.com/results) | 0.9 |')
    expect(result.markdown).toContain('`` B2 = IF(A2="`",9/10,0) ``')
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'xlsx-drawing-omitted'
    }))
    expect(result.receipt.sheetCount).toBe(1)
  })

  test('extracts worksheet drawing pictures and keeps them with their sheet', async () => {
    const image = tinyPng()
    const embedded = Uint8Array.from([0xd0, 0xcf, 0x11, 0xe0])
    const bytes = officeArchive({
      '[Content_Types].xml': contentTypes('xl/workbook.xml'),
      'xl/workbook.xml': `<?xml version="1.0"?>
        <workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheets><sheet name="Observations" r:id="rId1"/></sheets>
        </workbook>`,
      'xl/_rels/workbook.xml.rels': relationships([
        ['rId1', 'worksheet', 'worksheets/sheet1.xml']
      ]),
      'xl/worksheets/sheet1.xml': `<?xml version="1.0"?>
        <worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <sheetData/><drawing r:id="rIdDrawing"/>
          <oleObjects><oleObject r:id="rIdObject"/></oleObjects>
        </worksheet>`,
      'xl/worksheets/_rels/sheet1.xml.rels': relationships([
        ['rIdDrawing', 'drawing', '../drawings/drawing1.xml'],
        ['rIdObject', 'oleObject', '../embeddings/object1.bin']
      ]),
      'xl/drawings/drawing1.xml': `<?xml version="1.0"?>
        <xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing"
          xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
          xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
          <xdr:oneCellAnchor><xdr:pic>
            <xdr:nvPicPr><xdr:cNvPr name="Plot" descr="Observed values"/></xdr:nvPicPr>
            <xdr:blipFill><a:blip r:embed="rIdImage"/></xdr:blipFill>
          </xdr:pic><xdr:clientData/></xdr:oneCellAnchor>
          <xdr:oneCellAnchor><xdr:graphicFrame><a:graphic><a:graphicData>
            <c:chart xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" r:id="rIdChart"/>
          </a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:oneCellAnchor>
        </xdr:wsDr>`,
      'xl/drawings/_rels/drawing1.xml.rels': relationships([
        ['rIdImage', 'image', '../media/observations.png'],
        ['rIdChart', 'chart', '../charts/chart1.xml']
      ]),
      'xl/media/observations.png': image,
      'xl/charts/chart1.xml': '<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart"/>',
      'xl/embeddings/object1.bin': embedded
    })

    const result = await ingestSourceDocument({ name: 'observations.xlsx', bytes })

    expect(result.markdown).toContain('## Observations')
    expect(result.markdown).toContain('![Observed values](tylina-import-resource://resource-1)')
    expect(result.markdown).toContain('[Excel chart source bundle](')
    expect(result.markdown).toContain('[Embedded Excel object](')
    expect(result.resources).toEqual([
      expect.objectContaining({
        sourcePart: 'xl/media/observations.png',
        mimeType: 'image/png',
        bytes: image
      }),
      expect.objectContaining({
        sourcePart: 'xl/charts/chart1.xml',
        suggestedName: 'chart1.ooxml-chart.zip',
        mimeType: 'application/zip',
        kind: 'data'
      }),
      expect.objectContaining({
        sourcePart: 'xl/embeddings/object1.bin', kind: 'other', bytes: embedded
      })
    ])
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'xlsx-chart-preserved'
    }))
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'xlsx-embedded-object-preserved'
    }))
    expect(result.warnings).not.toContainEqual(expect.objectContaining({
      code: 'xlsx-drawing-omitted'
    }))
  })

  test('extracts PDF text without claiming OCR and flags image-only pages', async () => {
    const text = await ingestSourceDocument({
      name: 'paper.pdf',
      bytes: createPdf('Evidence survives PDF extraction.')
    })
    expect(text.markdown).toContain('Evidence survives PDF extraction.')
    expect(text.receipt).toMatchObject({ pageCount: 1, requiresOcr: false })

    const scan = await ingestSourceDocument({
      name: 'scan.pdf',
      bytes: createPdf('')
    })
    expect(scan.markdown).toBe('')
    expect(scan.receipt.requiresOcr).toBe(true)
    expect(scan.warnings).toContainEqual(expect.objectContaining({ code: 'pdf-ocr-required' }))
  })

  test('keeps text from a mixed PDF while identifying the exact page that needs OCR', async () => {
    const mixed = await ingestSourceDocument({
      name: 'mixed.pdf',
      bytes: createPdfPages(['Readable evidence.', ''])
    })

    expect(mixed.markdown).toContain('## Page 1')
    expect(mixed.markdown).toContain('Readable evidence.')
    expect(mixed.receipt).toMatchObject({ pageCount: 2, requiresOcr: true })
    expect(mixed.warnings).toContainEqual(expect.objectContaining({
      code: 'pdf-page-without-text',
      page: 2
    }))
  })

  test('OCRs only missing PDF pages, preserves page order, and records provenance', async () => {
    const recognized: number[] = []
    const provider: PdfOcrProvider = {
      provider: 'test-ocr',
      providerVersion: '1.0.0',
      async recognize(_image, context) {
        recognized.push(context.page)
        return { text: 'Recovered scan text.', confidence: 91 }
      },
      async terminate() {}
    }

    const result = await ingestPdf(createPdfPages(['Readable evidence.', '']), {
      ocr: { mode: 'missing-pages', languages: ['eng'] }
    }, {
      createOcrProvider: async () => provider
    })

    expect(recognized).toEqual([2])
    expect(result.markdown.indexOf('Readable evidence.')).toBeLessThan(
      result.markdown.indexOf('Recovered scan text.')
    )
    expect(result.requiresOcr).toBe(false)
    expect(result.ocr).toEqual({
      provider: 'test-ocr',
      providerVersion: '1.0.0',
      languages: ['eng'],
      rasterPpi: 144,
      attemptedPages: 1,
      recognizedPages: 1,
      averageConfidence: 91
    })
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'pdf-page-ocr-recognized',
      page: 2,
      confidence: 91
    }))
    expect(result.warnings).not.toContainEqual(expect.objectContaining({
      code: 'pdf-ocr-required'
    }))
  })

  test('bounds OCR work and continues to report pages left unresolved', async () => {
    let calls = 0
    const provider: PdfOcrProvider = {
      provider: 'test-ocr',
      providerVersion: '1.0.0',
      async recognize() {
        calls += 1
        return { text: 'One recovered page.', confidence: 80 }
      },
      async terminate() {}
    }

    const result = await ingestPdf(createPdfPages(['', '']), {
      ocr: { mode: 'missing-pages', languages: ['eng'], maxPages: 1 }
    }, {
      createOcrProvider: async () => provider
    })

    expect(calls).toBe(1)
    expect(result.requiresOcr).toBe(true)
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'pdf-ocr-page-budget-exceeded',
      page: 2,
      limit: 1
    }))
    expect(result.warnings).toContainEqual(expect.objectContaining({
      code: 'pdf-ocr-required',
      count: 1
    }))
  })

  test('rejects unsupported input and expanded OOXML beyond its budget', async () => {
    await expect(ingestSourceDocument({
      name: 'legacy.doc',
      bytes: new Uint8Array([1, 2, 3])
    })).rejects.toThrow('Unsupported source document format')

    const oversized = officeArchive({
      '[Content_Types].xml': contentTypes('word/document.xml'),
      'word/document.xml': `<w:document xmlns:w="x"><w:body>${'x'.repeat(17 * 1024 * 1024)}</w:body></w:document>`
    })
    await expect(ingestSourceDocument({ name: 'large.docx', bytes: oversized }))
      .rejects.toThrow('entry exceeds')
  })
})

function officeArchive(
  files: Record<string, string | Uint8Array<ArrayBuffer>>
): Uint8Array<ArrayBuffer> {
  return zipSync(Object.fromEntries(Object.entries(files).map(([name, value]) => [
    name,
    typeof value === 'string' ? strToU8(value) : value
  ])), { level: 6 })
}

function tinyPng(): Uint8Array<ArrayBuffer> {
  return Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
    0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01
  ])
}

function contentTypes(main: string): string {
  return `<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/${main}" ContentType="application/xml"/></Types>`
}

function relationships(entries: Array<[string, string, string, boolean?]>): string {
  return `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries.map(([id, type, target, external]) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`
}

function slideXml(title: string, picture: boolean, math = false): string {
  return `<?xml version="1.0"?>
    <p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"
      xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"
      xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"
      xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math">
      <p:cSld><p:spTree>
        <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>
        <p:sp><p:spPr><a:xfrm><a:off x="0" y="100"/></a:xfrm></p:spPr><p:txBody><a:p><a:r><a:rPr><a:hlinkClick r:id="rId10"/></a:rPr><a:t>Body text</a:t></a:r></a:p></p:txBody></p:sp>
        ${picture ? '<p:pic><p:nvPicPr/><p:blipFill/></p:pic>' : ''}
        ${math ? '<m:oMath><m:r><m:t>x + 1</m:t></m:r></m:oMath>' : ''}
      </p:spTree></p:cSld>
    </p:sld>`
}

function createPdf(text: string): Uint8Array<ArrayBuffer> {
  return createPdfPages([text])
}

function createPdfPages(texts: readonly string[]): Uint8Array<ArrayBuffer> {
  const fontObject = 3 + texts.length * 2
  const pageObjects = texts.map((_, index) => 3 + index * 2)
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pageObjects.map((id) => `${id} 0 R`).join(' ')}] /Count ${texts.length} >>`
  ]
  for (let index = 0; index < texts.length; index += 1) {
    const escaped = texts[index]
      .replaceAll('\\', '\\\\')
      .replaceAll('(', '\\(')
      .replaceAll(')', '\\)')
    const stream = `BT /F1 12 Tf 72 720 Td (${escaped}) Tj ET`
    const contentObject = pageObjects[index] + 1
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${fontObject} 0 R >> >> /Contents ${contentObject} 0 R >>`,
      `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`
    )
  }
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let source = '%PDF-1.4\n'
  const offsets = [0]
  for (let index = 0; index < objects.length; index += 1) {
    offsets.push(new TextEncoder().encode(source).byteLength)
    source += `${index + 1} 0 obj\n${objects[index]}\nendobj\n`
  }
  const xref = new TextEncoder().encode(source).byteLength
  source += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  source += offsets.slice(1).map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  source += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return new TextEncoder().encode(source)
}
