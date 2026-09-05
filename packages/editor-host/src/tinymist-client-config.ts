export interface TinymistClientConfiguration {
  compileStatus: 'enable'
  formatterMode: 'typstyle'
  triggerSuggest: true
  triggerParameterHints: true
  triggerSuggestAndParameterHints: true
  supportHtmlInMarkdown: true
  supportClientCodelens: true
  supportExtendedCodeAction: true
  customizedShowDocument: true
  delegateFsRequests: false
}

export function createTinymistClientConfiguration(): TinymistClientConfiguration {
  return {
    compileStatus: 'enable',
    formatterMode: 'typstyle',
    triggerSuggest: true,
    triggerParameterHints: true,
    triggerSuggestAndParameterHints: true,
    supportHtmlInMarkdown: true,
    supportClientCodelens: true,
    supportExtendedCodeAction: true,
    customizedShowDocument: true,
    delegateFsRequests: false
  }
}

export function createTinymistWorkspaceConfigurationResponse(params: unknown): unknown[] {
  const items = isRecord(params) && Array.isArray(params.items) ? params.items : []
  return items.map((item) => createTinymistConfigurationValue(parseConfigurationSection(item)))
}

function parseConfigurationSection(item: unknown): string | undefined {
  return isRecord(item) && typeof item.section === 'string' ? item.section : undefined
}

function createTinymistConfigurationValue(section: string | undefined): unknown {
  switch (section) {
    case 'tinymist.compileStatus':
      return 'enable'
    case 'tinymist.formatterMode':
      return 'typstyle'
    case 'tinymist.triggerSuggest':
    case 'tinymist.triggerParameterHints':
    case 'tinymist.triggerSuggestAndParameterHints':
    case 'tinymist.supportHtmlInMarkdown':
    case 'tinymist.supportClientCodelens':
    case 'tinymist.supportExtendedCodeAction':
    case 'tinymist.customizedShowDocument':
      return true
    case 'tinymist.delegateFsRequests':
      return false
    case 'tinymist':
      return createTinymistClientConfiguration()
    default:
      return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
