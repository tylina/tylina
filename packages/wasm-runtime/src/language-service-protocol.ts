import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'

export type LanguageServiceMessage = {
  id: number
  type: 'request' | 'notification'
  method: string
  params: unknown
}

export type LanguageServiceResponse =
  | { id: number; result?: unknown; error?: { message: string; code?: number } }
  | { type: 'notification'; notification: SourceEditorLanguageServiceServerNotification }
