import type { InsertMarkupCommand } from '../../../shared/editor-commands'
import { translate, type AppLocale, type TranslationKey } from '../../../shared/locale'

export type QuickInsertCategory = 'text' | 'structure' | 'visual'
export type QuickInsertGroupCategory = QuickInsertCategory | 'suggested'
export type QuickInsertInvocation = 'general' | 'blank-line'
export type QuickInsertIcon =
  | 'text'
  | 'list'
  | 'math'
  | 'table'
  | 'diagram'
  | 'code'
  | 'link'
  | 'settings'

export type QuickInsertAction =
  | { kind: 'markup'; command: InsertMarkupCommand }
  | {
      kind: 'tool'
      tool: 'math' | 'table' | 'mermaid' | 'quiver' | 'document-setup'
    }
  | { kind: 'symbols' }

export interface QuickInsertItem {
  id: string
  label: string
  category: QuickInsertCategory
  categoryLabel: string
  suggestedCategoryLabel: string
  icon: QuickInsertIcon
  searchText: string
  action: QuickInsertAction
}

export interface QuickInsertGroup {
  category: QuickInsertGroupCategory
  label: string
  items: QuickInsertItem[]
}

interface QuickInsertSpec {
  id: string
  labelKey: TranslationKey
  category: QuickInsertCategory
  icon: QuickInsertIcon
  keywords: string
  action: QuickInsertAction
}

const CATEGORY_KEYS: Record<QuickInsertCategory, TranslationKey> = {
  text: 'quickInsert.categoryText',
  structure: 'quickInsert.categoryStructure',
  visual: 'quickInsert.categoryVisual'
}

const BLANK_LINE_SUGGESTED_IDS = [
  'heading-1',
  'bullet-list',
  'numbered-list',
  'quote',
  'block-math',
  'visual-formula',
  'visual-table',
  'mermaid'
] as const

const SPECS: readonly QuickInsertSpec[] = [
  markup('strong', 'menu.strongEmphasis', 'strong bold 粗体 加粗', 'text', 'text', 'strong-emphasis'),
  markup('emphasis', 'menu.emphasis', 'emphasis italic 斜体 强调', 'text', 'text', 'emphasis'),
  markup('raw', 'menu.rawText', 'raw inline code 行内代码 原始文本', 'text', 'code', 'raw-text'),
  markup('link', 'menu.link', 'link url hyperlink 链接', 'text', 'link', 'link'),
  markup('label', 'menu.label', 'label anchor 标签 锚点', 'text', 'link', 'label'),
  markup('reference', 'menu.reference', 'reference ref 引用', 'text', 'link', 'reference'),
  ...([1, 2, 3, 4, 5, 6] as const).map((level): QuickInsertSpec => ({
    id: `heading-${level}`,
    labelKey: `quickInsert.heading${level}`,
    category: 'structure',
    icon: 'text',
    keywords: `heading h${level} title 标题 ${level}级标题`,
    action: { kind: 'markup', command: `heading-${level}` }
  })),
  markup('bullet-list', 'menu.bulletList', 'bullet unordered list 项目符号 无序列表', 'structure', 'list', 'bullet-list'),
  markup('numbered-list', 'menu.numberedList', 'numbered ordered enum list 编号 有序列表', 'structure', 'list', 'numbered-list'),
  markup('term-list', 'menu.termList', 'term definition list 术语 定义列表', 'structure', 'list', 'term-list'),
  markup('quote', 'menu.quote', 'quote blockquote 引用 块引用', 'structure', 'text', 'quote'),
  markup('footnote', 'menu.footnote', 'footnote note 脚注', 'structure', 'text', 'footnote'),
  markup('paragraph-break', 'menu.paragraphBreak', 'paragraph break 段落 分隔', 'structure', 'text', 'paragraph-break'),
  markup('line-break', 'menu.lineBreak', 'line break newline 换行', 'structure', 'text', 'line-break'),
  markup('inline-math', 'menu.inlineMath', 'inline math formula 行内 公式', 'structure', 'math', 'inline-math'),
  markup('block-math', 'menu.blockMath', 'display block math formula 块级 独立 公式', 'structure', 'math', 'block-math'),
  markup('outline', 'menu.outline', 'outline contents toc 目录 大纲', 'structure', 'list', 'outline'),
  tool('visual-formula', 'menu.visualFormula', 'mathlive visual formula 公式 可视化', 'math', 'math'),
  tool('visual-table', 'menu.visualTable', 'table grid spreadsheet 表格 三线表', 'table', 'table'),
  tool('mermaid', 'menu.mermaidDiagram', 'mermaid flowchart sequence diagram 流程图 时序图', 'diagram', 'mermaid'),
  tool('quiver', 'menu.commutativeDiagram', 'quiver fletcher commutative diagram 交换图', 'diagram', 'quiver'),
  tool('document-setup', 'menu.documentSetup', 'page document setup margin font 页面 文档设置 页边距', 'settings', 'document-setup'),
  {
    id: 'symbols',
    labelKey: 'menu.symbols',
    category: 'visual',
    icon: 'math',
    keywords: 'symbol picker sym 符号 字符',
    action: { kind: 'symbols' }
  }
]

export function createQuickInsertItems(locale: AppLocale): QuickInsertItem[] {
  const alternateLocale: AppLocale = locale === 'en' ? 'zh-CN' : 'en'
  return SPECS.map((spec) => {
    const label = translate(locale, spec.labelKey)
    return {
      id: spec.id,
      label,
      category: spec.category,
      categoryLabel: translate(locale, CATEGORY_KEYS[spec.category]),
      suggestedCategoryLabel: translate(locale, 'quickInsert.categorySuggested'),
      icon: spec.icon,
      searchText: `${label} ${translate(alternateLocale, spec.labelKey)} ${spec.keywords}`.toLocaleLowerCase(),
      action: spec.action
    }
  })
}

export function createQuickInsertGroups({
  items,
  query,
  invocation
}: {
  items: readonly QuickInsertItem[]
  query: string
  invocation: QuickInsertInvocation
}): QuickInsertGroup[] {
  const filteredItems = filterQuickInsertItems(items, query)
  const hasQuery = query.trim().length > 0
  if (invocation !== 'blank-line' || hasQuery) {
    return groupItemsByCategories(filteredItems, ['structure', 'text', 'visual'])
  }

  const suggestedIds = new Set<string>(BLANK_LINE_SUGGESTED_IDS)
  const suggestedItems = BLANK_LINE_SUGGESTED_IDS.flatMap((id) => {
    const item = filteredItems.find((candidate) => candidate.id === id)
    return item ? [item] : []
  })
  const remainingItems = filteredItems.filter((item) => !suggestedIds.has(item.id))
  const groups = groupItemsByCategories(remainingItems, ['structure', 'visual', 'text'])
  if (suggestedItems.length === 0) return groups
  return [{
    category: 'suggested',
    label: suggestedItems[0].suggestedCategoryLabel,
    items: suggestedItems
  }, ...groups]
}

export function filterQuickInsertItems(
  items: readonly QuickInsertItem[],
  query: string
): QuickInsertItem[] {
  const terms = query.trim().toLocaleLowerCase().split(/\s+/u).filter(Boolean)
  if (terms.length === 0) return [...items]
  return items.filter((item) => terms.every((term) => item.searchText.includes(term)))
}

function groupItemsByCategories(
  items: readonly QuickInsertItem[],
  categories: readonly QuickInsertCategory[]
): QuickInsertGroup[] {
  return categories.flatMap((category) => {
    const categoryItems = items.filter((item) => item.category === category)
    return categoryItems.length > 0 ? [{
      category,
      label: categoryItems[0].categoryLabel,
      items: categoryItems
    }] : []
  })
}

function markup(
  id: string,
  labelKey: TranslationKey,
  keywords: string,
  category: QuickInsertCategory,
  icon: QuickInsertIcon,
  command: InsertMarkupCommand
): QuickInsertSpec {
  return { id, labelKey, keywords, category, icon, action: { kind: 'markup', command } }
}

function tool(
  id: string,
  labelKey: TranslationKey,
  keywords: string,
  icon: QuickInsertIcon,
  toolName: Extract<QuickInsertAction, { kind: 'tool' }>['tool']
): QuickInsertSpec {
  return {
    id,
    labelKey,
    keywords,
    category: 'visual',
    icon,
    action: { kind: 'tool', tool: toolName }
  }
}
