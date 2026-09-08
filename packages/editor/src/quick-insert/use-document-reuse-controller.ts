import { useCallback, useRef, useState, type RefObject } from 'react'
import type {
  DocumentReuseItem,
  SourceCommandPlan,
  WorkspaceState
} from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import type { EditorState } from '../editor/state'
import type { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import {
  validateDocumentSourceCommandCandidate
} from '../editor/source-repository/document-source-candidate'
import { projectWorkspaceSourceSnapshot } from '../editor/source-repository/editor-state-projection'
import type {
  MonacoWorkspaceSourceRepository
} from '../editor/source-repository/monaco-workspace-source-repository'
import {
  applySourceCommandPlanToActiveMonacoEditor,
  readActiveMonacoCommandSelection,
  type MonacoCommandTargetMetadata
} from '../source-editor/monaco/active-editor-command'

type DocumentReuseApi = Pick<
  TylinaApi['documentIntelligence'],
  | 'documentReuseItems'
  | 'prepareDocumentReuseInsertion'
  | 'validateWorkspace'
>

export type DocumentReuseIssue =
  | 'no-target'
  | 'provider-unavailable'
  | 'stale'
  | 'failed'

export interface DocumentReuseState {
  stage: 'idle' | 'loading' | 'ready' | 'inserting' | 'error'
  items: DocumentReuseItem[]
  issue: DocumentReuseIssue | null
  activeItemId: string | null
}

interface DocumentReuseSession {
  rootPath: string
  sourceRevision: number
  filePath: string
  workspace: WorkspaceState
  target: {
    surface: MonacoCommandTargetMetadata['surface'] | 'document'
    source: string
    startOffset: number
    endOffset: number
  }
}

interface DocumentReuseCache {
  rootPath: string
  sourceRevision: number
  filePath: string
  items: DocumentReuseItem[]
}

const IDLE_STATE: DocumentReuseState = {
  stage: 'idle',
  items: [],
  issue: null,
  activeItemId: null
}
export function useDocumentReuseController({
  api,
  editorStateRef,
  sourceRepository,
  documentSourceCommands
}: {
  api: DocumentReuseApi | undefined
  editorStateRef: RefObject<EditorState>
  sourceRepository(): MonacoWorkspaceSourceRepository
  documentSourceCommands: RefObject<DocumentSourceCommands | null>
}) {
  const [state, setState] = useState<DocumentReuseState>(IDLE_STATE)
  const sessionRef = useRef<DocumentReuseSession | null>(null)
  const requestIdRef = useRef(0)
  const cacheRef = useRef<DocumentReuseCache | null>(null)

  const open = useCallback((): void => {
    const requestId = ++requestIdRef.current
    const editorState = editorStateRef.current
    const repository = sourceRepository()
    const snapshot = repository.getSnapshot()
    const workspace = projectWorkspaceSourceSnapshot(editorState, snapshot).workspace
    const session = captureDocumentReuseSession({ editorState, workspace })
    sessionRef.current = session
    if (!session) {
      setState({
        stage: 'error',
        items: [],
        issue: 'no-target',
        activeItemId: null
      })
      return
    }
    if (!api) {
      setState({
        stage: 'error',
        items: [],
        issue: 'provider-unavailable',
        activeItemId: null
      })
      return
    }

    const cached = cacheRef.current
    if (
      cached &&
      cached.rootPath === session.rootPath &&
      cached.sourceRevision === session.sourceRevision &&
      cached.filePath === session.filePath
    ) {
      setState({
        stage: 'ready',
        items: cached.items,
        issue: null,
        activeItemId: null
      })
      return
    }

    setState({
      stage: 'loading',
      items: [],
      issue: null,
      activeItemId: null
    })
    void loadDocumentReuseItems(api, session).then((items) => {
      if (requestIdRef.current !== requestId || sessionRef.current !== session) return
      assertCurrentSession(sourceRepository(), session)
      cacheRef.current = {
        rootPath: session.rootPath,
        sourceRevision: session.sourceRevision,
        filePath: session.filePath,
        items
      }
      setState({
        stage: 'ready',
        items,
        issue: null,
        activeItemId: null
      })
    }).catch((error: unknown) => {
      if (requestIdRef.current !== requestId || sessionRef.current !== session) return
      setState({
        stage: 'error',
        items: [],
        issue: error instanceof Error && error.message === 'stale' ? 'stale' : 'failed',
        activeItemId: null
      })
    })
  }, [api, editorStateRef, sourceRepository])

  const cancel = useCallback((): void => {
    requestIdRef.current += 1
    sessionRef.current = null
    setState(IDLE_STATE)
  }, [])

  const insert = useCallback(async (itemId: string): Promise<boolean> => {
    const session = sessionRef.current
    if (!api || !session) return false
    const requestId = ++requestIdRef.current
    setState((current) => ({
      ...current,
      stage: 'inserting',
      issue: null,
      activeItemId: itemId
    }))

    try {
      assertCurrentSession(sourceRepository(), session)
      const plan = await api.prepareDocumentReuseInsertion({
        workspace: session.workspace,
        filePath: session.filePath,
        itemId,
        targetSource: session.target.source,
        startOffset: session.target.startOffset,
        endOffset: session.target.endOffset
      })
      if (!plan) throw new Error('stale')
      if (requestIdRef.current !== requestId || sessionRef.current !== session) return false
      assertCurrentSession(sourceRepository(), session)
      if (session.target.surface === 'document') {
        const candidate = await validateDocumentSourceCommandCandidate({
          provider: api,
          workspace: session.workspace,
          filePath: session.filePath,
          expectedSource: session.target.source,
          plan
        })
        if (!candidate) throw new Error('failed')
        if (requestIdRef.current !== requestId || sessionRef.current !== session) return false
        assertCurrentSession(sourceRepository(), session)
      }
      const applied = applyDocumentReusePlan({
        session,
        plan,
        documentSourceCommands: documentSourceCommands.current
      })
      if (!applied) throw new Error('stale')
      return true
    } catch (error) {
      if (requestIdRef.current !== requestId || sessionRef.current !== session) return false
      setState((current) => ({
        ...current,
        stage: 'error',
        issue: error instanceof Error && error.message === 'stale' ? 'stale' : 'failed',
        activeItemId: null
      }))
      return false
    }
  }, [api, documentSourceCommands, sourceRepository])

  return { state, open, cancel, insert }
}

async function loadDocumentReuseItems(
  api: DocumentReuseApi,
  session: DocumentReuseSession
): Promise<DocumentReuseItem[]> {
  return api.documentReuseItems({
    workspace: session.workspace,
    filePath: session.filePath
  })
}

function captureDocumentReuseSession({
  editorState,
  workspace
}: {
  editorState: EditorState
  workspace: WorkspaceState
}): DocumentReuseSession | null {
  const activeMonaco = readActiveMonacoCommandSelection()
  const useMonaco = Boolean(
    activeMonaco &&
    (
      activeMonaco.surface === 'lens' ||
      activeMonaco.surface === editorState.activeEditingSurface
    )
  )
  if (activeMonaco && useMonaco && activeMonaco.filePath) {
    if (!workspace.files[activeMonaco.filePath]?.path.endsWith('.typ')) return null
    return {
      rootPath: workspace.rootPath,
      sourceRevision: workspace.sourceRevision,
      filePath: activeMonaco.filePath,
      workspace,
      target: {
        surface: activeMonaco.surface,
        source: activeMonaco.value,
        startOffset: activeMonaco.start,
        endOffset: activeMonaco.end
      }
    }
  }

  const range = editorState.selectedSourceRange
  if (!range) return null
  const file = workspace.files[range.filePath]
  if (!file?.path.endsWith('.typ')) return null
  return {
    rootPath: workspace.rootPath,
    sourceRevision: workspace.sourceRevision,
    filePath: range.filePath,
    workspace,
    target: {
      surface: 'document',
      source: file.contents,
      startOffset: range.start.offset,
      endOffset: range.end.offset
    }
  }
}

function assertCurrentSession(
  repository: MonacoWorkspaceSourceRepository,
  session: DocumentReuseSession
): void {
  const snapshot = repository.getSnapshot()
  if (
    snapshot.rootPath !== session.rootPath ||
    snapshot.sourceRevision !== session.sourceRevision
  ) {
    throw new Error('stale')
  }
}

function applyDocumentReusePlan({
  session,
  plan,
  documentSourceCommands
}: {
  session: DocumentReuseSession
  plan: SourceCommandPlan
  documentSourceCommands: DocumentSourceCommands | null
}): boolean {
  if (session.target.surface !== 'document') {
    return applySourceCommandPlanToActiveMonacoEditor({
      surface: session.target.surface,
      expectedValue: session.target.source,
      plan
    })
  }
  return documentSourceCommands?.applySourceCommandPlanAtCapturedRange({
    filePath: session.filePath,
    expectedSource: session.target.source,
    expectedRevision: session.sourceRevision,
    plan,
    usePlaceholderAnchor: true
  })?.status === 'applied'
}
