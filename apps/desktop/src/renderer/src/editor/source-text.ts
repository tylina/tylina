import type { SourcePosition, SourceRange } from '@tylina/document-intelligence'
import type { SourceSelection } from './state'

export function createDocumentTextRunSelection({
  source,
  focusRange
}: {
  source: string
  focusRange: SourceRange
}): SourceSelection | null {
  const seed = createTextRunSeed(source, focusRange)
  if (!seed) {
    return null
  }

  let start = seed.start
  let end = seed.end

  while (start > 0) {
    const previous = previousSourceCharacter(source, start)
    if (!previous || createTextRunKind(previous.character) !== seed.kind) {
      break
    }
    start = previous.start
  }

  while (end < source.length) {
    const next = sourceCharacterAt(source, end)
    if (!next || createTextRunKind(next.character) !== seed.kind) {
      break
    }
    end = next.end
  }

  return start < end ? { start, end } : null
}

function createTextRunSeed(
  source: string,
  focusRange: SourceRange
): (SourceCharacter & { kind: TextRunKind }) | null {
  const offsets = [
    focusRange.start.offset,
    focusRange.end.offset,
    previousSourceOffset(source, focusRange.start.offset),
    previousSourceOffset(source, focusRange.end.offset)
  ]

  for (const offset of offsets) {
    const character = sourceCharacterAt(source, offset)
    const kind = character ? createTextRunKind(character.character) : null
    if (character && kind) {
      return { ...character, kind }
    }
  }

  return null
}

type TextRunKind = 'identifier' | 'cjk'

interface SourceCharacter {
  character: string
  start: number
  end: number
}

function sourceCharacterAt(source: string, offset: number): SourceCharacter | null {
  if (offset < 0 || offset >= source.length) {
    return null
  }

  const character = Array.from(source.slice(offset)).at(0)
  return character ? { character, start: offset, end: offset + character.length } : null
}

function previousSourceCharacter(source: string, offset: number): SourceCharacter | null {
  if (offset <= 0) {
    return null
  }

  const start = previousSourceOffset(source, offset)
  const character = source.slice(start, offset)
  return character ? { character, start, end: offset } : null
}

function createTextRunKind(character: string): TextRunKind | null {
  if (isCjkTextCharacter(character)) {
    return 'cjk'
  }

  return isIdentifierTextCharacter(character) ? 'identifier' : null
}

function isCjkTextCharacter(character: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(character)
}

function isIdentifierTextCharacter(character: string): boolean {
  return /[\p{Letter}\p{Number}_-]/u.test(character) && !isCjkTextCharacter(character)
}

export function createCollapsedSourceRange({
  source,
  mainFilePath,
  offset
}: {
  source: string
  mainFilePath: string
  offset: number
}): SourceRange {
  const position = createSourcePositionForOffset({ source, path: mainFilePath, offset })

  return {
    filePath: mainFilePath,
    start: position,
    end: { ...position }
  }
}

export function createSourcePositionForOffset({
  source,
  path,
  offset
}: {
  source: string
  path: string
  offset: number
}): SourcePosition {
  const prefix = source.slice(0, offset)
  const lastLineBreak = prefix.lastIndexOf('\n')

  return {
    path,
    line: countLineBreaks(prefix),
    column: lastLineBreak === -1 ? offset : offset - lastLineBreak - 1,
    offset
  }
}

function countLineBreaks(text: string): number {
  let count = 0
  for (const character of text) {
    if (character === '\n') {
      count += 1
    }
  }
  return count
}

export function previousSourceOffset(source: string, offset: number): number {
  const previous = Array.from(source.slice(0, offset)).at(-1)
  return previous ? offset - previous.length : offset
}

export function nextSourceOffset(source: string, offset: number): number {
  const next = Array.from(source.slice(offset)).at(0)
  return next ? offset + next.length : offset
}

interface IndexedSourceCharacter {
  character: string
  start: number
  end: number
}

type SourceBoundaryKind = 'whitespace' | 'identifier' | 'cjk' | 'punctuation'

export function previousDocumentWordBoundaryOffset(source: string, offset: number): number {
  const characters = createIndexedSourceCharacters(source)
  let index = findCharacterIndexBeforeOffset(characters, offset)
  if (index === -1) {
    return offset
  }

  if (createSourceBoundaryKind(characters, index) === 'whitespace') {
    index = skipSourceBoundaryKindLeft(characters, index, 'whitespace')
    if (index === -1) {
      return 0
    }
  }

  const kind = createSourceBoundaryKind(characters, index)
  return characters[skipSourceBoundaryKindLeft(characters, index, kind) + 1]?.start ?? 0
}

export function nextDocumentWordBoundaryOffset(source: string, offset: number): number {
  const characters = createIndexedSourceCharacters(source)
  let index = findCharacterIndexAtOrAfterOffset(characters, offset)
  if (index === -1) {
    return offset
  }

  if (createSourceBoundaryKind(characters, index) === 'whitespace') {
    index = skipSourceBoundaryKindRight(characters, index, 'whitespace')
    if (index >= characters.length) {
      return source.length
    }
  }

  const kind = createSourceBoundaryKind(characters, index)
  return characters[skipSourceBoundaryKindRight(characters, index, kind) - 1]?.end ?? source.length
}

function createIndexedSourceCharacters(source: string): IndexedSourceCharacter[] {
  const characters: IndexedSourceCharacter[] = []
  let offset = 0
  for (const character of source) {
    const end = offset + character.length
    characters.push({ character, start: offset, end })
    offset = end
  }
  return characters
}

function findCharacterIndexBeforeOffset(
  characters: IndexedSourceCharacter[],
  offset: number
): number {
  for (let index = characters.length - 1; index >= 0; index -= 1) {
    if (characters[index].start < offset) {
      return index
    }
  }
  return -1
}

function findCharacterIndexAtOrAfterOffset(
  characters: IndexedSourceCharacter[],
  offset: number
): number {
  const index = characters.findIndex((character) => character.start >= offset)
  return index === -1 ? -1 : index
}

function skipSourceBoundaryKindLeft(
  characters: IndexedSourceCharacter[],
  index: number,
  kind: SourceBoundaryKind
): number {
  let current = index
  while (current >= 0 && createSourceBoundaryKind(characters, current) === kind) {
    current -= 1
  }
  return current
}

function skipSourceBoundaryKindRight(
  characters: IndexedSourceCharacter[],
  index: number,
  kind: SourceBoundaryKind
): number {
  let current = index
  while (
    current < characters.length &&
    createSourceBoundaryKind(characters, current) === kind
  ) {
    current += 1
  }
  return current
}

function createSourceBoundaryKind(
  characters: IndexedSourceCharacter[],
  index: number
): SourceBoundaryKind {
  const character = characters[index].character

  if (isSourceWhitespace(character)) {
    return 'whitespace'
  }

  if (isCjkSourceCharacter(character)) {
    return 'cjk'
  }

  if (isIdentifierSourceCharacter(characters, index)) {
    return 'identifier'
  }

  return 'punctuation'
}

function isSourceWhitespace(character: string): boolean {
  return /\s/u.test(character)
}

function isCjkSourceCharacter(character: string): boolean {
  return /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(
    character
  )
}

function isIdentifierSourceCharacter(
  characters: IndexedSourceCharacter[],
  index: number
): boolean {
  const character = characters[index].character
  if (/[\p{L}\p{N}_]/u.test(character)) {
    return true
  }

  if (character !== '-') {
    return false
  }

  const previous = characters[index - 1]?.character
  const next = characters[index + 1]?.character
  return Boolean(
    previous &&
      next &&
      isIdentifierNeighborSourceCharacter(previous) &&
      isIdentifierNeighborSourceCharacter(next)
  )
}

function isIdentifierNeighborSourceCharacter(character: string): boolean {
  return /[\p{L}\p{N}_]/u.test(character) && !isCjkSourceCharacter(character)
}

export function sourceOffsetOnAdjacentLine(
  source: string,
  offset: number,
  direction: 'up' | 'down'
): number {
  const currentStart = lineStartOffset(source, offset)
  const column = offset - currentStart

  if (direction === 'up') {
    if (currentStart === 0) {
      return offset
    }

    const previousLineBreak = currentStart - 1
    const previousEnd =
      previousLineBreak > 0 && source[previousLineBreak - 1] === '\r'
        ? previousLineBreak - 1
        : previousLineBreak
    const previousStart = lineStartOffset(source, previousEnd)
    return sourceOffsetAtColumn(source, previousStart, previousEnd, column)
  }

  const currentLineBreak = source.indexOf('\n', offset)
  if (currentLineBreak === -1) {
    return offset
  }

  const nextStart = currentLineBreak + 1
  const nextEnd = lineEndOffset(source, nextStart)
  return sourceOffsetAtColumn(source, nextStart, nextEnd, column)
}

export function lineStartOffset(source: string, offset: number): number {
  if (offset <= 0) {
    return 0
  }

  return source.lastIndexOf('\n', offset - 1) + 1
}

export function lineEndOffset(source: string, offset: number): number {
  const end = source.indexOf('\n', offset)
  if (end === -1) {
    return source.length
  }
  return end > 0 && source[end - 1] === '\r' ? end - 1 : end
}

function sourceOffsetAtColumn(
  source: string,
  lineStart: number,
  lineEnd: number,
  column: number
): number {
  let offset = lineStart
  let currentColumn = 0
  while (offset < lineEnd && currentColumn < column) {
    const nextOffset = nextSourceOffset(source, offset)
    if (nextOffset === offset || nextOffset > lineEnd) {
      break
    }
    currentColumn += nextOffset - offset
    offset = nextOffset
  }

  return offset
}

export function commonPrefixOffset(left: string, right: string): number {
  let offset = 0

  while (offset < left.length && offset < right.length) {
    const leftCharacter = Array.from(left.slice(offset)).at(0)
    const rightCharacter = Array.from(right.slice(offset)).at(0)
    if (!leftCharacter || leftCharacter !== rightCharacter) {
      break
    }

    offset += leftCharacter.length
  }

  return offset
}
