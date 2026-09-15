import type { JSX } from 'react'
import IconAlertTriangle from '@tabler/icons-react/dist/esm/icons/IconAlertTriangle.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import IconScanLetterT from '@tabler/icons-react/dist/esm/icons/IconScanLetterT.mjs'
import type { AppLocale } from '@tylina/editor-host/locale'
import type {
  PdfOcrLanguage,
  PdfOcrProgress,
  SourceIngestionResult,
  SourceIngestionWarning
} from '@tylina/document-formats/ingestion'

export interface SourceDocumentOcrControl {
  languages: readonly PdfOcrLanguage[]
  pending: boolean
  progress?: PdfOcrProgress
  onLanguagesChange(languages: PdfOcrLanguage[]): void
  onRecognize(): void
}

export function SourceDocumentReport({
  ingestion,
  locale,
  ocrControl
}: {
  ingestion: SourceIngestionResult
  locale: AppLocale
  ocrControl?: SourceDocumentOcrControl
}): JSX.Element {
  const receipt = ingestion.receipt
  const unit = receipt.pageCount !== undefined
    ? quantity(receipt.pageCount, locale, 'page')
    : receipt.slideCount !== undefined
      ? quantity(receipt.slideCount, locale, 'slide')
      : receipt.sheetCount !== undefined
        ? quantity(receipt.sheetCount, locale, 'sheet')
        : null
  const summary = [
    receipt.sourceFormat.toUpperCase(),
    unit,
    locale === 'zh-CN'
      ? `${receipt.textCharacters.toLocaleString()} 个字符`
      : `${receipt.textCharacters.toLocaleString()} characters`,
    receipt.resourceCount > 0
      ? locale === 'zh-CN'
        ? `${receipt.resourceCount} 个资源`
        : `${receipt.resourceCount} resource${receipt.resourceCount === 1 ? '' : 's'}`
      : null
  ].filter(Boolean).join(' · ')
  return (
    <div
      className={`contentImportDocumentReport${receipt.requiresOcr ? ' requiresOcr' : ''}`}
      data-source-format={receipt.sourceFormat}
      title={`SHA-256 ${receipt.sourceSha256}`}
    >
      <div className="contentImportDocumentSummary">
        <IconFileDescription size={16} stroke={1.7} />
        <div>
          <strong>{receipt.sourceName}</strong>
          <span>{summary}</span>
        </div>
      </div>
      <div className="contentImportDocumentReceipt">
        <span>{formatBytes(receipt.sourceBytes, locale)}</span>
        <code title={`SHA-256 ${receipt.sourceSha256}`}>
          SHA-256 {receipt.sourceSha256.slice(0, 12)}…
        </code>
      </div>
      {receipt.ocr ? (
        <div className="contentImportOcrReceipt" title={receipt.ocr.modelVersion}>
          <IconScanLetterT size={15} stroke={1.7} />
          <span>{formatOcrReceipt(receipt.ocr, locale)}</span>
        </div>
      ) : null}
      {receipt.requiresOcr ? (
        <p>
          <IconAlertTriangle size={15} stroke={1.8} />
          <span>{locale === 'zh-CN'
            ? '部分页面没有可提取的文字层，需要 OCR 后才能导入其内容。'
            : 'Some pages have no extractable text layer and require OCR before their content can be imported.'}</span>
        </p>
      ) : null}
      {receipt.requiresOcr && ocrControl ? (
        <div className="contentImportOcrControls">
          <div>
            <select
              aria-label={locale === 'zh-CN' ? 'OCR 语言' : 'OCR languages'}
              value={ocrControl.languages.join('+')}
              disabled={ocrControl.pending}
              onChange={(event) => ocrControl.onLanguagesChange(
                parseLanguagePreset(event.currentTarget.value)
              )}
            >
              <option value="eng">English</option>
              <option value="chi_sim+eng">简体中文 + English</option>
              <option value="chi_tra+eng">繁體中文 + English</option>
              <option value="jpn+eng">日本語 + English</option>
            </select>
            <button
              type="button"
              disabled={ocrControl.pending}
              onClick={ocrControl.onRecognize}
            >
              <IconScanLetterT size={15} stroke={1.8} />
              {ocrControl.pending
                ? formatOcrProgress(ocrControl.progress, locale)
                : locale === 'zh-CN' ? '识别扫描页' : 'Recognize scanned pages'}
            </button>
          </div>
          <small>{locale === 'zh-CN'
            ? '识别在此设备上完成；内置语言模型首次使用后会由浏览器缓存。请核对公式和低置信度文字。'
            : 'Recognition stays on this device; bundled language models are cached after first use. Verify formulas and low-confidence text.'}</small>
        </div>
      ) : null}
      {ingestion.warnings.length > 0 ? (
        <details>
          <summary>{locale === 'zh-CN'
            ? `${ingestion.warnings.length} 条导入说明`
            : `${ingestion.warnings.length} import notice${ingestion.warnings.length === 1 ? '' : 's'}`}</summary>
          <ul>
            {ingestion.warnings.map((warning, index) => (
              <li key={`${warning.code}:${warning.page ?? ''}:${warning.part ?? ''}:${index}`}>
                {localizedWarning(warning, locale)}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  )
}

function formatBytes(bytes: number, locale: AppLocale): string {
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let unit = 0
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024
    unit += 1
  }
  const maximumFractionDigits = unit === 0 || value >= 100 ? 0 : value >= 10 ? 1 : 2
  return `${new Intl.NumberFormat(locale, { maximumFractionDigits }).format(value)} ${units[unit]}`
}

function localizedWarning(warning: SourceIngestionWarning, locale: AppLocale): string {
  if (locale !== 'zh-CN') return warning.message
  const count = warning.count ?? 0
  switch (warning.code) {
    case 'docx-media-omitted':
      return `${count} 个 Word 图形或图片对象未复制到 Markdown。`
    case 'docx-chart-preserved':
      return `${count} 个 Word 图表部件已作为原始 OOXML 图表资源保留。`
    case 'docx-chart-omitted':
      return `${count} 个 Word 图表部件缺少可读取的包关系，未能保留。`
    case 'docx-embedded-object-preserved':
      return `${count} 个 Word 嵌入对象已作为不可执行的二进制资源保留。`
    case 'docx-embedded-object-omitted':
      return `${count} 个 Word 嵌入对象未执行，也未复制。`
    case 'docx-math-preserved':
      return `${count} 个 Word 公式已作为原始 Office Math XML 片段保留。`
    case 'docx-math-omitted':
      return `${count} 个 Word 公式无法无损表示为 Markdown。`
    case 'docx-related-content-omitted':
      return `${count} 个页眉、页脚、脚注、尾注或批注部分不在本次正文导入范围内。`
    case 'pptx-media-omitted':
      return `${count} 个 PowerPoint 媒体对象未复制到 Markdown。`
    case 'pptx-chart-omitted':
      return `${count} 个 PowerPoint 图表未复制到 Markdown。`
    case 'pptx-chart-preserved':
      return `${count} 个 PowerPoint 图表部件已作为原始 OOXML 图表资源保留。`
    case 'pptx-diagram-omitted':
      return `${count} 个 PowerPoint 关系图未复制到 Markdown。`
    case 'pptx-math-omitted':
      return `${count} 个 PowerPoint 公式无法无损表示为 Markdown。`
    case 'pptx-math-preserved':
      return `${count} 个 PowerPoint 公式已作为原始 Office Math XML 片段保留。`
    case 'pptx-embedded-object-preserved':
      return `${count} 个 PowerPoint 嵌入对象已作为不可执行的二进制资源保留。`
    case 'pptx-embedded-object-omitted':
      return `${count} 个 PowerPoint 嵌入对象未执行，也未复制。`
    case 'xlsx-sheet-omitted':
      return `工作表“${warning.label ?? ''}”缺少可读取的文件关系。`
    case 'xlsx-drawing-omitted':
      return `${count} 个工作表图形或图表未复制到 Markdown。`
    case 'xlsx-chart-preserved':
      return `${count} 个 Excel 图表部件已作为原始 OOXML 图表资源保留。`
    case 'xlsx-embedded-object-preserved':
      return `${count} 个 Excel 嵌入对象已作为不可执行的二进制资源保留。`
    case 'xlsx-comments-omitted':
      return `${count} 个工作表批注部分未复制到 Markdown。`
    case 'xlsx-rows-truncated':
      return `超过 ${warning.limit ?? 0} 行的工作表数据已省略。`
    case 'xlsx-columns-truncated':
      return `超过 ${warning.limit ?? 0} 列的工作表数据已省略。`
    case 'pdf-page-without-text':
      return `PDF 第 ${warning.page ?? '?'} 页没有可提取或可识别的文字。`
    case 'pdf-ocr-required':
      return `${count} 个 PDF 页面仍需 OCR 或人工转写。`
    case 'pdf-page-ocr-recognized':
      return `PDF 第 ${warning.page ?? '?'} 页已在本机通过 ${warning.provider ?? 'OCR'} 识别${formatConfidence(warning.confidence, locale)}。`
    case 'pdf-ocr-low-confidence':
      return `PDF 第 ${warning.page ?? '?'} 页的 OCR 置信度为 ${warning.confidence ?? '?'}%；请核对识别文字。`
    case 'pdf-ocr-empty':
      return `OCR 未在 PDF 第 ${warning.page ?? '?'} 页找到可读文字。`
    case 'pdf-ocr-page-failed':
      return `PDF 第 ${warning.page ?? '?'} 页 OCR 失败：${warning.message.replace(/^.*?: /u, '')}`
    case 'pdf-ocr-provider-failed':
      return `OCR 无法启动：${warning.message.replace(/^.*?: /u, '')}`
    case 'pdf-ocr-page-budget-exceeded':
      return `PDF 第 ${warning.page ?? '?'} 页因达到 ${warning.limit ?? '?'} 页 OCR 上限而未识别。`
    case 'pdf-ocr-pixel-budget-exceeded':
      return `PDF 第 ${warning.page ?? '?'} 页因达到 OCR 像素预算而未识别。`
    default:
      return warning.message
  }
}

function parseLanguagePreset(value: string): PdfOcrLanguage[] {
  if (value === 'chi_sim+eng') return ['chi_sim', 'eng']
  if (value === 'chi_tra+eng') return ['chi_tra', 'eng']
  if (value === 'jpn+eng') return ['jpn', 'eng']
  return ['eng']
}

function formatOcrProgress(progress: PdfOcrProgress | undefined, locale: AppLocale): string {
  if (!progress) return locale === 'zh-CN' ? '正在准备 OCR…' : 'Preparing OCR…'
  const percent = `${Math.round(progress.progress * 100)}%`
  if (progress.phase === 'model') {
    return locale === 'zh-CN' ? `载入模型 ${percent}` : `Loading model ${percent}`
  }
  return locale === 'zh-CN'
    ? `识别第 ${progress.page ?? '?'} 页 ${percent}`
    : `Page ${progress.page ?? '?'} · ${percent}`
}

function formatOcrReceipt(
  ocr: NonNullable<SourceIngestionResult['receipt']['ocr']>,
  locale: AppLocale
): string {
  const confidence = ocr.averageConfidence === undefined
    ? ''
    : locale === 'zh-CN'
      ? ` · 平均置信度 ${ocr.averageConfidence}%`
      : ` · ${ocr.averageConfidence}% average confidence`
  return locale === 'zh-CN'
    ? `OCR：${ocr.provider} ${ocr.providerVersion} · ${ocr.recognizedPages}/${ocr.attemptedPages} 页 · ${ocr.languages.join(' + ')}${confidence}`
    : `OCR: ${ocr.provider} ${ocr.providerVersion} · ${ocr.recognizedPages}/${ocr.attemptedPages} pages · ${ocr.languages.join(' + ')}${confidence}`
}

function formatConfidence(confidence: number | undefined, locale: AppLocale): string {
  if (confidence === undefined) return ''
  return locale === 'zh-CN' ? `，置信度 ${confidence}%` : ` at ${confidence}% confidence`
}

function quantity(
  count: number,
  locale: AppLocale,
  kind: 'page' | 'slide' | 'sheet'
): string {
  if (locale === 'zh-CN') {
    return `${count} ${kind === 'page' ? '页' : kind === 'slide' ? '张幻灯片' : '个工作表'}`
  }
  return `${count} ${kind}${count === 1 ? '' : 's'}`
}
