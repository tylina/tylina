import type { InsertMarkupCommand } from '../../../shared/editor-commands'

export interface InsertMenuEdit {
  start: number
  end: number
  replacement: string
  selectionStart: number
  selectionEnd: number
}

interface RelativeReplacement {
  text: string
  selectionStart: number
  selectionEnd: number
}

export function createInsertMenuEdit({
  command,
  source,
  start,
  end
}: {
  command: InsertMarkupCommand
  source: string
  start: number
  end: number
}): InsertMenuEdit {
  if (start < 0 || end < start || end > source.length) {
    throw new RangeError(`Invalid insert range ${start}..${end} for source length ${source.length}`)
  }

  const selected = source.slice(start, end)
  const relative = createRelativeReplacement(command, selected)
  const block = isBlockCommand(command)
    ? placeOnSourceLines({ source, start, end, replacement: relative })
    : relative

  return {
    start,
    end,
    replacement: block.text,
    selectionStart: start + block.selectionStart,
    selectionEnd: start + block.selectionEnd
  }
}

function createRelativeReplacement(
  command: InsertMarkupCommand,
  selected: string
): RelativeReplacement {
  const headingLevel = readHeadingLevel(command)
  if (headingLevel !== null) {
    const content = selected || 'Heading'
    const text = `${'='.repeat(headingLevel)} ${content}`
    return selectPlaceholderOrStructure(text, selected, text.indexOf(content), content.length)
  }

  switch (command) {
    case 'bullet-list':
      return createListReplacement(selected, (line) => `- ${line}`)
    case 'numbered-list':
      return createListReplacement(selected, (line) => `+ ${line}`)
    case 'term-list':
      return createListReplacement(selected, (line) => `/ ${line}: description`)
    case 'paragraph-break': {
      const text = `${selected}\n\n`
      return collapsedAt(text.length, text)
    }
    case 'line-break': {
      const text = `${selected}\\\n`
      return collapsedAt(text.length, text)
    }
    case 'strong-emphasis':
      return createPairedReplacement(selected, 'strong', '*', '*')
    case 'emphasis':
      return createPairedReplacement(selected, 'emphasis', '_', '_')
    case 'underline': {
      const content = selected || 'text'
      const text = `#underline[${content}]`
      return selectPlaceholderOrStructure(
        text,
        selected,
        '#underline['.length,
        content.length
      )
    }
    case 'raw-text':
      return createPairedReplacement(selected, 'text', '`', '`')
    case 'inline-math':
      return createPairedReplacement(selected, 'x', '$', '$')
    case 'block-math':
      return createPairedReplacement(selected, 'x', '$ ', ' $')
    case 'link': {
      const content = selected || 'text'
      const text = `#link("https://")[${content}]`
      return selectRange(text, '#link("'.length, 'https://'.length)
    }
    case 'label': {
      const text = `${selected}<label>`
      return selectRange(text, selected.length + 1, 'label'.length)
    }
    case 'reference': {
      const content = selected || 'label'
      const text = `@${content}`
      return selected
        ? selectRange(text, 0, text.length)
        : selectRange(text, 1, content.length)
    }
    case 'table': {
      const content = selected || 'Cell'
      const text = `#table(\n  columns: 2,\n  [${content}], [Cell],\n)`
      return selectPlaceholderOrStructure(text, selected, text.indexOf(content), content.length)
    }
    case 'quote': {
      const content = selected || 'Quote'
      const text = `#quote(block: true)[\n${content}\n]`
      return selectPlaceholderOrStructure(text, selected, text.indexOf(content), content.length)
    }
    case 'footnote': {
      const content = selected || 'Note'
      const text = `#footnote[${content}]`
      return selectPlaceholderOrStructure(text, selected, text.indexOf(content), content.length)
    }
    case 'outline':
      return collapsedAt('#outline()'.length, '#outline()')
    default:
      throw new Error(`Unsupported insert command: ${command}`)
  }
}

function createPairedReplacement(
  selected: string,
  placeholder: string,
  open: string,
  close: string
): RelativeReplacement {
  const content = selected || placeholder
  const text = `${open}${content}${close}`
  return selectPlaceholderOrStructure(text, selected, open.length, content.length)
}

function createListReplacement(
  selected: string,
  createLine: (line: string) => string
): RelativeReplacement {
  const content = selected || 'item'
  const text = content.split('\n').map(createLine).join('\n')
  if (selected) {
    return selectRange(text, 0, text.length)
  }
  return selectRange(text, text.indexOf(content), content.length)
}

function selectPlaceholderOrStructure(
  text: string,
  selected: string,
  placeholderStart: number,
  placeholderLength: number
): RelativeReplacement {
  return selected
    ? selectRange(text, 0, text.length)
    : selectRange(text, placeholderStart, placeholderLength)
}

function selectRange(
  text: string,
  selectionStart: number,
  selectionLength: number
): RelativeReplacement {
  return {
    text,
    selectionStart,
    selectionEnd: selectionStart + selectionLength
  }
}

function collapsedAt(offset: number, text: string): RelativeReplacement {
  return { text, selectionStart: offset, selectionEnd: offset }
}

function placeOnSourceLines({
  source,
  start,
  end,
  replacement
}: {
  source: string
  start: number
  end: number
  replacement: RelativeReplacement
}): RelativeReplacement {
  const prefix = start > 0 && source[start - 1] !== '\n' ? '\n' : ''
  const suffix = end < source.length && source[end] !== '\n' ? '\n' : ''
  return {
    text: `${prefix}${replacement.text}${suffix}`,
    selectionStart: prefix.length + replacement.selectionStart,
    selectionEnd: prefix.length + replacement.selectionEnd
  }
}

function readHeadingLevel(command: InsertMarkupCommand): number | null {
  switch (command) {
    case 'heading-1': return 1
    case 'heading-2': return 2
    case 'heading-3': return 3
    case 'heading-4': return 4
    case 'heading-5': return 5
    case 'heading-6': return 6
    default: return null
  }
}

function isBlockCommand(command: InsertMarkupCommand): boolean {
  return command.startsWith('heading-') ||
    command === 'bullet-list' ||
    command === 'numbered-list' ||
    command === 'term-list' ||
    command === 'block-math' ||
    command === 'table' ||
    command === 'quote' ||
    command === 'outline'
}
