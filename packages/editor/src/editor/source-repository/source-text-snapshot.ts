import type { SourceTextReader, SourceTextSnapshot } from './types'

export function createStringSourceTextSnapshot(text: string): SourceTextSnapshot {
  return {
    getText() {
      return text
    }
  }
}

export function createReaderSourceTextSnapshot(
  reader: SourceTextReader
): SourceTextSnapshot {
  let cachedText: string | null = null

  return {
    getText() {
      if (cachedText !== null) {
        return cachedText
      }

      const chunks: string[] = []
      let chunk: string | null

      while ((chunk = reader.read()) !== null) {
        chunks.push(chunk)
      }

      cachedText = chunks.join('')
      return cachedText
    }
  }
}
