import type { JSX } from 'react'
import IconAlertTriangle from '@tabler/icons-react/dist/esm/icons/IconAlertTriangle.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import type { AppLocale } from '@tylina/editor-host/locale'
import type {
  SourceIngestionResult,
  SourceIngestionWarning
} from '@tylina/document-formats/ingestion'

export function SourceDocumentReport({
  ingestion,
  locale
}: {
  ingestion: SourceIngestionResult
  locale: AppLocale
}): JSX.Element {
  const receipt = ingestion.receipt
  const unit = receipt.pageCount !== undefined
    ? quantity(receipt.pageCount, locale, 'page')
    : receipt.slideCount !== undefined
      ? quantity(receipt.slideCount, locale, 'slide')
      : receipt.sheetCount !== undefined
        ? quantity(receipt.sheetCount, locale, 'sheet')
        : null
  const summary = [receipt.sourceFormat.toUpperCase(), unit, locale === 'zh-CN'
    ? `${receipt.textCharacters.toLocaleString()} 个字符`
    : `${receipt.textCharacters.toLocaleString()} characters`].filter(Boolean).join(' · ')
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
      {receipt.requiresOcr ? (
        <p>
          <IconAlertTriangle size={15} stroke={1.8} />
          <span>{locale === 'zh-CN'
            ? '部分页面没有可提取的文字层，需要 OCR 后才能导入其内容。'
            : 'Some pages have no extractable text layer and require OCR before their content can be imported.'}</span>
        </p>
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
    case 'docx-embedded-object-omitted':
      return `${count} 个 Word 嵌入对象未执行，也未复制。`
    case 'docx-math-omitted':
      return `${count} 个 Word 公式无法无损表示为 Markdown。`
    case 'docx-related-content-omitted':
      return `${count} 个页眉、页脚、脚注、尾注或批注部分不在本次正文导入范围内。`
    case 'pptx-media-omitted':
      return `${count} 个 PowerPoint 媒体对象未复制到 Markdown。`
    case 'pptx-chart-omitted':
      return `${count} 个 PowerPoint 图表未复制到 Markdown。`
    case 'pptx-diagram-omitted':
      return `${count} 个 PowerPoint 关系图未复制到 Markdown。`
    case 'pptx-math-omitted':
      return `${count} 个 PowerPoint 公式无法无损表示为 Markdown。`
    case 'pptx-embedded-object-omitted':
      return `${count} 个 PowerPoint 嵌入对象未执行，也未复制。`
    case 'xlsx-sheet-omitted':
      return `工作表“${warning.label ?? ''}”缺少可读取的文件关系。`
    case 'xlsx-drawing-omitted':
      return `${count} 个工作表图形或图表未复制到 Markdown。`
    case 'xlsx-comments-omitted':
      return `${count} 个工作表批注部分未复制到 Markdown。`
    case 'xlsx-rows-truncated':
      return `超过 ${warning.limit ?? 0} 行的工作表数据已省略。`
    case 'xlsx-columns-truncated':
      return `超过 ${warning.limit ?? 0} 列的工作表数据已省略。`
    case 'pdf-page-without-text':
      return `PDF 第 ${warning.page ?? '?'} 页没有可提取的文字层。`
    case 'pdf-ocr-required':
      return `${count} 个 PDF 页面需要另行进行 OCR。`
    default:
      return warning.message
  }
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
