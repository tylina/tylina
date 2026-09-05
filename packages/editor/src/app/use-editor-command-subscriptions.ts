import { useEffect, useRef } from 'react'

import type {
  EditorCommandsApi,
  FormatCommand,
  InsertImageCommand,
  InsertMarkupCommand
} from '@tylina/editor-host/editor-commands'
import type { EditorPasteCommand } from '@tylina/editor-host/clipboard'

interface EditorCommandHandlers {
  onUndo(): void
  onRedo(): void
  onSelectAll(): void
  onFormat(command: FormatCommand): void
  onFormatDocument(): void
  onInsertMarkup(command: InsertMarkupCommand): void
  onInsertImage(command: InsertImageCommand): void
  onPaste(command: EditorPasteCommand): void
  onTogglePreambleArea(): void
}

export function useEditorCommandSubscriptions(
  commands: EditorCommandsApi | undefined,
  handlers: EditorCommandHandlers
): void {
  const handlersRef = useRef(handlers)
  handlersRef.current = handlers

  useEffect(() => {
    if (!commands) return

    const disposers = [
      commands.onUndo(() => handlersRef.current.onUndo()),
      commands.onRedo(() => handlersRef.current.onRedo()),
      commands.onSelectAll(() => handlersRef.current.onSelectAll()),
      commands.onFormat((command) => handlersRef.current.onFormat(command)),
      commands.onFormatDocument(() => handlersRef.current.onFormatDocument()),
      commands.onInsertMarkup((command) => handlersRef.current.onInsertMarkup(command)),
      commands.onInsertImage((command) => handlersRef.current.onInsertImage(command)),
      commands.onPaste((command) => handlersRef.current.onPaste(command)),
      commands.onTogglePreambleArea(() => handlersRef.current.onTogglePreambleArea())
    ]

    return () => disposers.forEach((dispose) => dispose())
  }, [commands])
}
