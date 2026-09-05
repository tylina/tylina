import type { InsertMarkupCommand } from '@tylina/editor-host/editor-commands'
import { translate, type AppLocale, type TranslationKey } from '@tylina/editor-host/locale'
import type {
  WorkspaceAgentSkillId
} from '@tylina/editor-host/workspace-agent-skills'
import {
  filterWorkspaceAgentSkills,
  type WorkspaceAgentSkillIconName
} from '../workspace-agent/skill-catalog'

export type QuickInsertCategory = 'text' | 'structure' | 'ai' | 'visual'
export type QuickInsertInvocation = 'general' | 'blank-line' | 'agent' | 'reuse'
export type QuickInsertIcon =
  | 'text'
  | 'bold'
  | 'italic'
  | 'list'
  | 'formula'
  | 'table'
  | 'theorem'
  | 'mermaid'
  | 'quiver'
  | 'code'
  | 'link'
  | 'label'
  | 'reference'
  | 'font'
  | 'package'
  | 'document-settings'
  | 'symbols'
  | 'reuse'
  | 'agent'

export type QuickInsertAction =
  | { kind: 'markup'; command: InsertMarkupCommand }
  | {
      kind: 'tool'
      tool:
        | 'math'
        | 'table'
        | 'mermaid'
        | 'quiver'
        | 'font-browser'
        | 'document-setup'
        | 'package-prefix'
        | 'theorem'
    }
  | { kind: 'symbols' }
  | { kind: 'open-reuse' }
  | { kind: 'open-agent-menu' }
  | { kind: 'agent-prompt' }
  | { kind: 'agent-skill'; skillId: WorkspaceAgentSkillId }

export interface QuickInsertItem {
  id: string
  label: string
  category: QuickInsertCategory
  categoryLabel: string
  icon: QuickInsertIcon
  skillIcon?: WorkspaceAgentSkillIconName
  description?: string
  searchText: string
  action: QuickInsertAction
}

export interface QuickInsertGroup {
  category: QuickInsertCategory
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
  ai: 'quickInsert.categoryAI',
  visual: 'quickInsert.categoryVisual'
}

const SPECS: readonly QuickInsertSpec[] = [
  markup('strong', 'menu.strongEmphasis', 'strong bold 粗体 加粗', 'text', 'bold', 'strong-emphasis'),
  markup('emphasis', 'menu.emphasis', 'emphasis italic 斜体 强调', 'text', 'italic', 'emphasis'),
  markup('raw', 'menu.rawText', 'raw inline code 行内代码 原始文本', 'text', 'code', 'raw-text'),
  markup('link', 'menu.link', 'link url hyperlink 链接', 'text', 'link', 'link'),
  markup('label', 'menu.label', 'label anchor 标签 锚点', 'text', 'label', 'label'),
  markup('reference', 'menu.reference', 'reference ref 引用', 'text', 'reference', 'reference'),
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
  markup('page-break', 'menu.pageBreak', 'page break pagebreak 分页 分页符', 'structure', 'text', 'page-break'),
  markup('inline-math', 'menu.inlineMath', 'inline math formula 行内 公式', 'structure', 'formula', 'inline-math'),
  markup('block-math', 'menu.blockMath', 'display block math formula 块级 独立 公式', 'structure', 'formula', 'block-math'),
  markup('outline', 'menu.outline', 'outline contents toc 目录 大纲', 'structure', 'list', 'outline'),
  {
    id: 'document-reuse',
    labelKey: 'menu.documentReuse',
    category: 'visual',
    icon: 'reuse',
    keywords: 'reuse repeat duplicate current document 本文 复用 再用 已有内容',
    action: { kind: 'open-reuse' }
  },
  tool('visual-formula', 'menu.visualFormula', 'mathlive visual formula 公式 可视化', 'formula', 'math'),
  {
    id: 'symbols',
    labelKey: 'menu.symbols',
    category: 'visual',
    icon: 'symbols',
    keywords: 'symbol picker sym 符号 字符',
    action: { kind: 'symbols' }
  },
  tool('visual-table', 'menu.visualTable', 'table grid spreadsheet 表格 三线表', 'table', 'table'),
  tool(
    'theorem',
    'menu.theoremBlock',
    'theorem lemma corollary definition axiom proposition proof solution note warning theorion 定理 引理 推论 定义 公理 命题 证明 解答 注记 提示 警告',
    'theorem',
    'theorem'
  ),
  tool('mermaid', 'menu.mermaidDiagram', 'mermaid flowchart sequence diagram 流程图 时序图', 'mermaid', 'mermaid'),
  tool('quiver', 'menu.commutativeDiagram', 'quiver fletcher commutative diagram 交换图', 'quiver', 'quiver'),
  tool(
    'font-settings',
    'menu.fonts',
    'font fonts settings typography typeface family text 字体 字体设置 字体家族 排版',
    'font',
    'font-browser'
  ),
  tool(
    'document-setup',
    'menu.documentSetup',
    'page document setup margin font 页面 文档设置 页边距',
    'document-settings',
    'document-setup'
  ),
  tool(
    'package-prefix',
    'menu.packagePrefix',
    'package preamble prefix import setup cheq codly zebraw theorion cetz fletcher merman lovelace 包 前置配置 前置区 导入',
    'package',
    'package-prefix'
  )
]

export function createQuickInsertItems(
  locale: AppLocale,
  {
    includeAgentSkills = false
  }: {
    includeAgentSkills?: boolean
  } = {}
): QuickInsertItem[] {
  const alternateLocale: AppLocale = locale === 'en' ? 'zh-CN' : 'en'
  const items = SPECS.map((spec) => {
    const label = translate(locale, spec.labelKey)
    return {
      id: spec.id,
      label,
      category: spec.category,
      categoryLabel: translate(locale, CATEGORY_KEYS[spec.category]),
      icon: spec.icon,
      searchText: `${label} ${translate(alternateLocale, spec.labelKey)} ${spec.keywords}`.toLocaleLowerCase(),
      action: spec.action
    }
  })
  return includeAgentSkills
    ? [...items, ...createAgentItems(locale, alternateLocale)]
    : items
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
  if (invocation === 'reuse') return []
  const eligibleItems = invocation === 'agent'
    ? items.filter((item) =>
        item.action.kind === 'agent-prompt' ||
        item.action.kind === 'agent-skill'
      )
    : invocation === 'blank-line'
      ? items.filter((item) =>
          item.category !== 'ai' ||
          item.action.kind === 'open-agent-menu'
        )
      : items.filter((item) => item.category !== 'ai')
  const groups = groupItemsByCategories(
    filterQuickInsertItems(eligibleItems, query),
    invocation === 'agent'
      ? ['ai']
      : invocation === 'blank-line'
      ? ['structure', 'text', 'visual', 'ai']
      : ['structure', 'text', 'visual']
  )
  return groups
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
  toolName: Extract<QuickInsertAction, { kind: 'tool' }>['tool'],
  category: QuickInsertCategory = 'visual'
): QuickInsertSpec {
  return {
    id,
    labelKey,
    keywords,
    category,
    icon,
    action: { kind: 'tool', tool: toolName }
  }
}

function createAgentItems(
  locale: AppLocale,
  alternateLocale: AppLocale
): QuickInsertItem[] {
  const categoryLabel = translate(locale, CATEGORY_KEYS.ai)
  const createItem = ({
    id,
    labelKey,
    descriptionKey,
    action
  }: {
    id: string
    labelKey: TranslationKey
    descriptionKey: TranslationKey
    action: Extract<
      QuickInsertAction,
      { kind: 'open-agent-menu' | 'agent-prompt' }
    >
  }): QuickInsertItem => {
    const label = translate(locale, labelKey)
    const description = translate(locale, descriptionKey)
    return {
      id,
      label,
      description,
      category: 'ai',
      categoryLabel,
      icon: 'agent',
      searchText: [
        label,
        description,
        translate(alternateLocale, labelKey),
        translate(alternateLocale, descriptionKey)
      ].join(' ').toLocaleLowerCase(),
      action
    }
  }
  const navigationItems = [
    createItem({
      id: 'agent-menu',
      labelKey: 'quickInsert.agentMenu',
      descriptionKey: 'quickInsert.agentMenuDescription',
      action: { kind: 'open-agent-menu' }
    }),
    createItem({
      id: 'agent-prompt',
      labelKey: 'quickInsert.agentPrompt',
      descriptionKey: 'quickInsert.agentPromptDescription',
      action: { kind: 'agent-prompt' }
    })
  ]
  const skillItems: QuickInsertItem[] = filterWorkspaceAgentSkills({
    query: '',
    target: 'insertion',
    translate: (key) => translate(locale, key)
  }).map((skill): QuickInsertItem => {
    const label = translate(locale, skill.titleKey)
    const description = translate(locale, skill.descriptionKey)
    return {
      id: `agent-skill-${skill.id}`,
      label,
      description,
      category: 'ai',
      categoryLabel: translate(locale, CATEGORY_KEYS.ai),
      icon: 'agent',
      skillIcon: skill.icon,
      searchText: [
        label,
        description,
        translate(alternateLocale, skill.titleKey),
        translate(alternateLocale, skill.descriptionKey)
      ].join(' ').toLocaleLowerCase(),
      action: {
        kind: 'agent-skill',
        skillId: skill.id
      }
    }
  })
  return [...navigationItems, ...skillItems]
}
