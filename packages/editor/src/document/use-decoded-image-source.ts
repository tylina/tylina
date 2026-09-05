import {
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from 'react'

interface OwnedImageSource {
  blob: Blob
  url: string
}

export function useDecodedImageSource(candidate: Blob | null): string | null {
  const [source, setSource] = useState<OwnedImageSource | null>(null)
  const sourceRef = useRef<OwnedImageSource | null>(null)
  const generationRef = useRef(0)
  const ownedUrlsRef = useRef(new Set<string>())
  sourceRef.current = source

  useEffect(() => {
    const generation = ++generationRef.current
    if (!candidate) {
      releaseOwnedUrls(ownedUrlsRef.current)
      sourceRef.current = null
      setSource(null)
      return
    }
    if (candidate === sourceRef.current?.blob) return

    const next = { blob: candidate, url: URL.createObjectURL(candidate) }
    ownedUrlsRef.current.add(next.url)
    if (!sourceRef.current) {
      sourceRef.current = next
      setSource(next)
      return
    }
    if (typeof Image === 'undefined') {
      replaceSource(next, sourceRef, ownedUrlsRef, setSource)
      return
    }

    const image = new Image()
    image.onload = () => {
      if (generationRef.current === generation) {
        replaceSource(next, sourceRef, ownedUrlsRef, setSource)
      } else {
        releaseOwnedUrl(next.url, ownedUrlsRef.current)
      }
    }
    image.onerror = () => releaseOwnedUrl(next.url, ownedUrlsRef.current)
    image.src = next.url
    return () => {
      image.onload = null
      image.onerror = null
      if (sourceRef.current?.url !== next.url) {
        releaseOwnedUrl(next.url, ownedUrlsRef.current)
      }
    }
  }, [candidate])

  useEffect(() => () => {
    generationRef.current += 1
    releaseOwnedUrls(ownedUrlsRef.current)
    sourceRef.current = null
  }, [])

  return source?.url ?? null
}

function replaceSource(
  next: OwnedImageSource,
  sourceRef: RefObject<OwnedImageSource | null>,
  ownedUrlsRef: RefObject<Set<string>>,
  setSource: Dispatch<SetStateAction<OwnedImageSource | null>>
): void {
  const previousUrl = sourceRef.current?.url
  sourceRef.current = next
  setSource(next)
  if (previousUrl && previousUrl !== next.url) {
    releaseOwnedUrl(previousUrl, ownedUrlsRef.current)
  }
}

function releaseOwnedUrls(urls: Set<string>): void {
  for (const url of urls) URL.revokeObjectURL(url)
  urls.clear()
}

function releaseOwnedUrl(url: string, urls: Set<string>): void {
  if (!urls.delete(url)) return
  URL.revokeObjectURL(url)
}
