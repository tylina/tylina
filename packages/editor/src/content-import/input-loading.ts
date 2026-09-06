import { useEffect, useRef, useState } from 'react'
import type { AppLocale } from '@tylina/editor-host/locale'

export const CONTENT_IMPORT_MAX_BYTES = 32 * 1024 * 1024

export function useContentImportLoading(scope: string) {
  const generation = useRef(0)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState(false)
  useEffect(() => () => { generation.current++ }, [scope])
  return {
    error,
    pending,
    invalidate() { generation.current++; setError(null); setPending(false) },
    async read<T>(load: () => Promise<T>, apply: (value: T) => void) {
      const request = ++generation.current
      setError(null)
      setPending(true)
      try {
        const value = await load()
        if (generation.current === request) apply(value)
      } catch (error) {
        if (generation.current === request) setError(error instanceof Error ? error.message : String(error))
      } finally {
        if (generation.current === request) setPending(false)
      }
    }
  }
}

export function assertContentImportSize(bytes: number, locale: AppLocale): void {
  if (bytes > CONTENT_IMPORT_MAX_BYTES) throw new Error(locale === 'zh-CN'
    ? '导入内容超过 32 MB。请选择较小的文件或分批粘贴。'
    : 'The import exceeds 32 MB. Choose a smaller file or paste in smaller parts.')
}

export async function readContentImportFile(file: File, locale: AppLocale): Promise<string> {
  assertContentImportSize(file.size, locale)
  const bytes = await file.arrayBuffer()
  assertContentImportSize(bytes.byteLength, locale)
  try { return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes) }
  catch { throw new Error(locale === 'zh-CN'
    ? '此文件不是 UTF-8 文本。请选择文本、Markdown、Typst、HTML、MathML 或 TeX 文件。'
    : 'This file is not UTF-8 text. Choose a text, Markdown, Typst, HTML, MathML or TeX file.') }
}
