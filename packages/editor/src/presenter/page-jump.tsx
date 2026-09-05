import { useRef, type FormEvent, type JSX } from 'react'

import type { PresenterKeyboardController } from './keyboard'
import { useDialogFocus } from '../app/use-dialog-focus'

export function PresenterPageJump({
  keyboard,
  pageCount,
  labels
}: {
  keyboard: PresenterKeyboardController
  pageCount: number
  labels: { title: string; go: string }
}): JSX.Element | null {
  const dialog = useRef<HTMLFormElement>(null)
  useDialogFocus(keyboard.pageJumpOpen, dialog, keyboard.closePageJump)

  if (!keyboard.pageJumpOpen) return null

  const handleSubmit = (event: FormEvent): void => {
    event.preventDefault()
    keyboard.submitPageJump()
  }

  return (
    <div
      className="presenterPageJumpBackdrop"
      onPointerDown={(event) => {
        event.stopPropagation()
        keyboard.closePageJump()
      }}
    >
      <form
        className="presenterPageJump"
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-label={labels.title}
        tabIndex={-1}
        onSubmit={handleSubmit}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <label htmlFor="presenter-page-jump-input">{labels.title}</label>
        <div>
          <input
            id="presenter-page-jump-input"
            type="number"
            inputMode="numeric"
            min={1}
            max={pageCount}
            value={keyboard.pageJumpValue}
            onChange={(event) => keyboard.setPageJumpValue(event.target.value)}
            placeholder={`1–${pageCount}`}
          />
          <button type="submit">{labels.go}</button>
        </div>
      </form>
    </div>
  )
}
