import { useLayoutEffect, useRef } from 'react'

/** One-line composer that grows with its draft, including when the sidebar width changes. */
export function GitCommitMessage({ value, label, onChange, onCommit }: {
  value: string; label: string; onChange(value: string): void; onCommit(): void
}) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const resize = () => {
    const input = ref.current
    if (!input) return
    input.style.height = 'auto'
    input.style.height = `${Math.min(144, input.scrollHeight + 2)}px`
  }
  useLayoutEffect(resize, [value])
  useLayoutEffect(() => {
    const input = ref.current
    if (!input) return
    let width = -1
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width === width) return
      width = entry.contentRect.width
      resize()
    })
    observer.observe(input)
    return () => observer.disconnect()
  }, [])
  return <textarea ref={ref} aria-label={label} placeholder={label} value={value} rows={1} maxLength={65536}
    onChange={(event) => onChange(event.currentTarget.value)} onKeyDown={(event) => {
      if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
        event.preventDefault(); onCommit()
      }
    }} />
}
