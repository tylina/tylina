import { useEffect, useRef } from 'react'

import type {
  EditorCommandsApi,
  FormatInlineCommand,
  InsertImageCommand,
  InsertMarkupCommand
} from '../../../shared/editor-commands'

interface EditorCommandHandlers {
  onUndo(): void
  onRedo(): void
  onFormatInline(command: FormatInlineCommand): void
  onFormatDocument(): void
  onInsertMarkup(command: InsertMarkupCommand): void
  onInsertImage(command: InsertImageCommand): void
  onTogglePrefixArea(): void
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
      commands.onFormatInline((command) => handlersRef.current.onFormatInline(command)),
      commands.onFormatDocument(() => handlersRef.current.onFormatDocument()),
      commands.onInsertMarkup((command) => handlersRef.current.onInsertMarkup(command)),
      commands.onInsertImage((command) => handlersRef.current.onInsertImage(command)),
      commands.onTogglePrefixArea(() => handlersRef.current.onTogglePrefixArea())
    ]

    return () => disposers.forEach((dispose) => dispose())
  }, [commands])
}
