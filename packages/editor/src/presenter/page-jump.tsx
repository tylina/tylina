import { useEffect, useRef, type FormEvent, type JSX } from 'react'

import type { PresenterKeyboardController } from './keyboard'

export function PresenterPageJump({
  keyboard,
  pageCount,
  labels
}: {
  keyboard: PresenterKeyboardController
  pageCount: number
  labels: { title: string; go: string }
}): JSX.Element | null {
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (keyboard.pageJumpOpen) {
      window.requestAnimationFrame(() => inputRef.current?.focus())
    }
  }, [keyboard.pageJumpOpen])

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
        onSubmit={handleSubmit}
        onPointerDown={(event) => event.stopPropagation()}
      >
        <label htmlFor="presenter-page-jump-input">{labels.title}</label>
        <div>
          <input
            id="presenter-page-jump-input"
            ref={inputRef}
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
