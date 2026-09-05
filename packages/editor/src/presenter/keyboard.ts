import { useEffect, useRef, useState } from 'react'

import type { PresenterCommand } from '@tylina/editor-host/presenter'
import {
  mapPresenterKeyboardShortcut,
  presenterPageNumberToOrdinal
} from './model'

export interface PresenterKeyboardController {
  pageJumpOpen: boolean
  pageJumpValue: string
  setPageJumpValue(value: string): void
  submitPageJump(): void
  closePageJump(): void
}

export function usePresenterKeyboard({
  sessionId,
  pageCount,
  command,
  stop
}: {
  sessionId: string
  pageCount: number
  command(command: PresenterCommand): void
  stop(): void
}): PresenterKeyboardController {
  const [pageJumpOpen, setPageJumpOpen] = useState(false)
  const [pageJumpValue, setPageJumpValue] = useState('')
  const commandRef = useRef(command)
  const stopRef = useRef(stop)
  commandRef.current = command
  stopRef.current = stop

  useEffect(() => {
    setPageJumpOpen(false)
    setPageJumpValue('')
  }, [sessionId])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent): void => {
      const action = mapPresenterKeyboardShortcut(event)
      if (!action) return
      if (pageJumpOpen && action !== 'exit-presenter') return
      event.preventDefault()
      event.stopPropagation()
      if (action === 'exit-presenter') {
        stopRef.current()
        return
      }
      if (action === 'open-page-jump') {
        setPageJumpValue('')
        setPageJumpOpen(true)
        return
      }
      commandRef.current(actionToCommand(action))
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => window.removeEventListener('keydown', handleKeyDown, true)
  }, [pageJumpOpen])

  return {
    pageJumpOpen,
    pageJumpValue,
    setPageJumpValue,
    submitPageJump() {
      const pageNumber = Number(pageJumpValue)
      if (!Number.isFinite(pageNumber) || pageNumber < 1) return
      commandRef.current({
        kind: 'jump',
        page: presenterPageNumberToOrdinal(pageNumber, pageCount)
      })
      setPageJumpOpen(false)
      setPageJumpValue('')
    },
    closePageJump() {
      setPageJumpOpen(false)
      setPageJumpValue('')
    }
  }
}

function actionToCommand(
  action: Exclude<
    ReturnType<typeof mapPresenterKeyboardShortcut>,
    null | 'exit-presenter' | 'open-page-jump'
  >
): PresenterCommand {
  switch (action) {
    case 'previous-page':
      return { kind: 'previous' }
    case 'next-page':
      return { kind: 'next' }
    case 'first-page':
      return { kind: 'first' }
    case 'last-page':
      return { kind: 'last' }
    case 'toggle-fullscreen':
      return { kind: 'toggle-fullscreen' }
  }
}
