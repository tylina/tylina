import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  RenderedSelectionBox,
  TylinaApi
} from '@tylina/editor-host/document-intelligence'
import type { ApplicationMenuApi } from '@tylina/editor-host/application-menu'
import {
  createDocumentInteractableFilePaths,
  createWorkspaceProviderInput,
  type EditorState
} from '../../editor/state'
import {
  findWorkspaceTextMatches,
  moveDocumentFindIndex,
  type DocumentFindMatch
} from './model'

export interface DocumentFindOverlayBox {
  box: RenderedSelectionBox
  active: boolean
}

interface ResolvedDocumentFindMatch {
  match: DocumentFindMatch
  boxes: RenderedSelectionBox[]
}

export interface DocumentFindController {
  isOpen: boolean
  query: string
  matchCase: boolean
  pending: boolean
  resultCount: number
  activeIndex: number
  focusRequestId: number
  overlayBoxes: DocumentFindOverlayBox[]
  open(): void
  close(): void
  setQuery(query: string): void
  toggleMatchCase(): void
  next(): void
  previous(): void
}

type DocumentFindProvider = Pick<
  TylinaApi['documentIntelligence'],
  'renderedSelectionBoxesForSourceRanges'
>

export function useDocumentFind({
  applicationMenu,
  provider,
  state,
  sourceEditingActive,
  sourceLensActive,
  showSourceFind,
  moveSourceFind
}: {
  applicationMenu: ApplicationMenuApi | undefined
  provider: DocumentFindProvider | undefined
  state: EditorState
  sourceEditingActive: boolean
  sourceLensActive: boolean
  showSourceFind(): boolean
  moveSourceFind(direction: 'next' | 'previous'): boolean
}): DocumentFindController {
  const [isOpen, setIsOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [matchCase, setMatchCase] = useState(false)
  const [pending, setPending] = useState(false)
  const [resolvedMatches, setResolvedMatches] = useState<ResolvedDocumentFindMatch[]>([])
  const [activeIndex, setActiveIndex] = useState(0)
  const [focusRequestId, setFocusRequestId] = useState(0)
  const generationRef = useRef(0)
  const sourceEditingActiveRef = useRef(sourceEditingActive)
  const showSourceFindRef = useRef(showSourceFind)
  const moveSourceFindRef = useRef(moveSourceFind)
  sourceEditingActiveRef.current = sourceEditingActive
  showSourceFindRef.current = showSourceFind
  moveSourceFindRef.current = moveSourceFind

  const open = useCallback((): void => {
    if (sourceEditingActiveRef.current && showSourceFindRef.current()) return
    setIsOpen(true)
    setFocusRequestId((value) => value + 1)
  }, [])
  const close = useCallback((): void => setIsOpen(false), [])
  const move = useCallback((direction: 'next' | 'previous'): void => {
    if (sourceEditingActiveRef.current && moveSourceFindRef.current(direction)) return
    setIsOpen(true)
    setFocusRequestId((value) => value + 1)
    setActiveIndex((current) => moveDocumentFindIndex({
      current,
      count: resolvedMatches.length,
      direction
    }))
  }, [resolvedMatches.length])
  const next = useCallback(() => move('next'), [move])
  const previous = useCallback(() => move('previous'), [move])

  useEffect(() => {
    if (!applicationMenu) return
    const disposers = [
      applicationMenu.onFind(open),
      applicationMenu.onFindNext(next),
      applicationMenu.onFindPrevious(previous)
    ]
    return () => disposers.forEach((dispose) => dispose())
  }, [applicationMenu, next, open, previous])

  useEffect(() => {
    if (sourceEditingActive || sourceLensActive) setIsOpen(false)
  }, [sourceEditingActive, sourceLensActive])

  const matches = useMemo(() => findWorkspaceTextMatches({
    workspace: state.workspace,
    filePaths: createDocumentInteractableFilePaths(state),
    query,
    matchCase
  }), [
    matchCase,
    query,
    state.documentFileNavigationPolicy,
    state.documentInteractionScope,
    state.workspace
  ])

  useEffect(() => {
    const generation = generationRef.current + 1
    generationRef.current = generation
    if (
      !isOpen ||
      !provider ||
      sourceLensActive ||
      state.preview.kind !== 'typst' ||
      matches.length === 0
    ) {
      setPending(false)
      setResolvedMatches([])
      setActiveIndex(0)
      return
    }

    setPending(true)
    const timeoutId = window.setTimeout(() => {
      void resolveDocumentFindMatches({
        provider,
        workspace: state.workspace,
        matches
      }).then((resolved) => {
        if (generationRef.current !== generation) return
        setResolvedMatches(resolved)
        setActiveIndex(0)
        setPending(false)
      }).catch(() => {
        if (generationRef.current !== generation) return
        setResolvedMatches([])
        setActiveIndex(0)
        setPending(false)
      })
    }, 120)
    return () => window.clearTimeout(timeoutId)
  }, [isOpen, matches, provider, sourceLensActive, state.preview.kind, state.workspace])

  const overlayBoxes = useMemo<DocumentFindOverlayBox[]>(() =>
    resolvedMatches.flatMap((result, index) => result.boxes.map((box) => ({
      box,
      active: index === activeIndex
    }))), [activeIndex, resolvedMatches])

  return {
    isOpen,
    query,
    matchCase,
    pending,
    resultCount: resolvedMatches.length,
    activeIndex,
    focusRequestId,
    overlayBoxes: isOpen ? overlayBoxes : [],
    open,
    close,
    setQuery,
    toggleMatchCase: () => setMatchCase((value) => !value),
    next,
    previous
  }
}

async function resolveDocumentFindMatches({
  provider,
  workspace,
  matches
}: {
  provider: DocumentFindProvider
  workspace: EditorState['workspace']
  matches: DocumentFindMatch[]
}): Promise<ResolvedDocumentFindMatch[]> {
  const boxGroups = await provider.renderedSelectionBoxesForSourceRanges({
    workspace: createWorkspaceProviderInput(workspace),
    ranges: matches
  })
  const resolved = matches.map((match, index) => ({
    match,
    boxes: boxGroups[index] ?? []
  }))
  return resolved.filter((result) => result.boxes.length > 0)
}
