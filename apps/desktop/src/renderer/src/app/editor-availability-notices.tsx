import type { JSX } from 'react'

export function EditorAvailabilityNotices({
  compileError,
  providerUnavailable
}: {
  compileError: string | null
  providerUnavailable: boolean
}): JSX.Element {
  return (
    <>
      {compileError ? (
        <div className="compileNotice" data-testid="compile-notice" role="status">
          <strong>Compile failed</strong>
          <span>{compileError}</span>
        </div>
      ) : null}
      {providerUnavailable ? (
        <div
          className="providerNotice"
          data-testid="provider-notice"
          role="status"
          aria-label="Typst engine unavailable. Real preview and source mapping are disabled."
        >
          <strong>Typst engine unavailable.</strong>
          <span>Real preview and source mapping are disabled.</span>
        </div>
      ) : null}
    </>
  )
}
