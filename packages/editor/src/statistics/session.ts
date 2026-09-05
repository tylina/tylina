import { useRef } from 'react'

export function useDocumentStatisticsSessionStartedAt(
  rootPath: string,
  mainFilePath: string
): number {
  const key = `${rootPath}\u0000${mainFilePath}`
  const sessionRef = useRef({ key, startedAt: Date.now() })
  if (sessionRef.current.key !== key) {
    sessionRef.current = { key, startedAt: Date.now() }
  }
  return sessionRef.current.startedAt
}
