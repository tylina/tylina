import type { SourceEditorLanguageServiceServerNotification } from '@tylina/editor-host/source-editor-language-service'
import type { EngineProgress } from '@tylina/document-intelligence/protocol'

export type LanguageServiceMessage = {
  id: number
  type: 'request' | 'notification'
  method: string
  params: unknown
}

export type LanguageServiceResponse =
  | { id: number; type: 'progress'; progress: EngineProgress }
  | { id: number; result?: unknown; error?: { message: string; code?: number } }
  | { type: 'notification'; notification: SourceEditorLanguageServiceServerNotification }
