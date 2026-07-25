import { useEffect, useState, type JSX } from 'react'

export interface EditorToolPreviewPage {
  pageIndex: number
  svg: string
}

export function EditorToolPreviewPages({
  pages,
  label,
  className
}: {
  pages: readonly EditorToolPreviewPage[]
  label: string
  className?: string
}): JSX.Element {
  const [displayedPages, setDisplayedPages] = useState(pages)
  const [previewPending, setPreviewPending] = useState(false)

  useEffect(() => {
    if (pages.length === 0 || pages === displayedPages) {
      setPreviewPending(false)
      return
    }
    let cancelled = false
    setPreviewPending(true)
    void decodePreviewPages(pages).then(() => {
      if (cancelled) return
      setDisplayedPages(pages)
      setPreviewPending(false)
    }).catch(() => {
      if (!cancelled) setPreviewPending(false)
    })
    return () => {
      cancelled = true
    }
  }, [displayedPages, pages])

  const classes = ['editorToolPreviewPages', className].filter(Boolean).join(' ')
  return (
    <div
      className={classes}
      data-preview-pending={previewPending ? 'true' : undefined}
      role="tabpanel"
    >
      {displayedPages.map((page) => (
        <img
          key={page.pageIndex}
          alt={`${label} ${page.pageIndex + 1}`}
          src={createSvgDataUri(page.svg)}
        />
      ))}
    </div>
  )
}

function decodePreviewPages(pages: readonly EditorToolPreviewPage[]): Promise<void[]> {
  return Promise.all(pages.map((page) => decodePreviewImage(createSvgDataUri(page.svg))))
}

function decodePreviewImage(source: string): Promise<void> {
  const image = new Image()
  image.decoding = 'async'
  if (typeof image.decode === 'function') {
    image.src = source
    return image.decode()
  }
  return new Promise((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('Cannot decode Typst preview page'))
    image.src = source
  })
}

function createSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}
