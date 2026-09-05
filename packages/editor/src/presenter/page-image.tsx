import { useEffect, useState, type JSX } from 'react'

import type { PresenterPage } from '@tylina/editor-host/presenter'

export function PresenterPageImage({
  page,
  className,
  alt
}: {
  page: PresenterPage
  className?: string
  alt: string
}): JSX.Element {
  const source = useSvgObjectUrl(page.svg)
  return (
    <img
      className={className}
      src={source}
      alt={alt}
      draggable={false}
      width={page.pageSize.width}
      height={page.pageSize.height}
    />
  )
}

function useSvgObjectUrl(svg: string): string {
  const [source, setSource] = useState('')

  useEffect(() => {
    const nextSource = URL.createObjectURL(
      new Blob([svg], { type: 'image/svg+xml;charset=utf-8' })
    )
    setSource(nextSource)
    return () => URL.revokeObjectURL(nextSource)
  }, [svg])

  return source
}
