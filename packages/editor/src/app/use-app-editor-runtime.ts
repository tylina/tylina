import { applyCompilerFeatures, readCompilerFeatures, subscribeCompilerFeatures } from './compiler-features'
import type { WorkspaceSourceProjection } from '../workspace/mainless-source-owner'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type Dispatch,
  type MutableRefObject,
  type RefObject,
  type SetStateAction
} from 'react'
import type { SourceCommandKind } from '@tylina/document-intelligence'

import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  executeSourceCommand,
  type SourceCommandFallback
} from '../editor/source-command'
import {
  switchEditorWorkspaceMainFile,
  type EditorState
} from '../editor/state'
import { DocumentSourceCommands } from '../editor/source-repository/document-source-commands'
import { EditorSourceRuntime, type WorkspaceRefreshOptions } from '../editor/source-repository/editor-source-runtime'
import {
  projectWorkspaceSourceChange,
  projectWorkspaceSourceSnapshot
} from '../editor/source-repository/editor-state-projection'
import type { QuickInsertInvocation } from '../quick-insert/model'

interface AppEditorRuntime {
  workspaceSourceProjectionRef: MutableRefObject<WorkspaceSourceProjection | null>
  editorState: EditorState
  setEditorState: Dispatch<SetStateAction<EditorState>>
  editorStateRef: MutableRefObject<EditorState>
  editorSourceRuntimeRef: MutableRefObject<EditorSourceRuntime>
  documentSourceCommandsRef: RefObject<DocumentSourceCommands>
  replaceEditorState(nextState: EditorState, options?: WorkspaceRefreshOptions): void
  switchEditorMainFile(filePath: string): boolean
}

export function useAppEditorRuntime({
  initialEditorState,
  editorSourceRuntime
}: {
  initialEditorState: EditorState
  editorSourceRuntime: EditorSourceRuntime
}): AppEditorRuntime {
  const compilerFeaturesRef = useRef<ReturnType<typeof readCompilerFeatures> | null>(null)
  if (!compilerFeaturesRef.current) compilerFeaturesRef.current = readCompilerFeatures()
  const [editorState, setRenderedEditorState] = useState<EditorState>(() => applyCompilerFeatures(initialEditorState, compilerFeaturesRef.current!))
  const editorStateRef = useRef(editorState)
  editorStateRef.current = editorState
  const editorSourceRuntimeRef = useRef(editorSourceRuntime)
  const workspaceSourceProjectionRef = useRef<WorkspaceSourceProjection | null>(null)
  const setEditorState = useCallback<Dispatch<SetStateAction<EditorState>>>((update) => {
    const nextState = applyCompilerFeatures(typeof update === 'function'
      ? update(editorStateRef.current)
      : update, compilerFeaturesRef.current!)
    editorStateRef.current = nextState
    setRenderedEditorState(nextState)
  }, [])

  useEffect(() => subscribeCompilerFeatures(() => {
    compilerFeaturesRef.current = readCompilerFeatures()
    setEditorState(current => current)
  }), [setEditorState])

  useEffect(() => {
    editorSourceRuntime.setChangeHandler((change) => {
      if (workspaceSourceProjectionRef.current?.(change)) return
      setEditorState((currentState) => projectWorkspaceSourceChange(currentState, change))
    })
    return () => editorSourceRuntime.setChangeHandler(null)
  }, [editorSourceRuntime])

  const documentSourceCommandsRef = useRef<DocumentSourceCommands | null>(null)
  if (!documentSourceCommandsRef.current) {
    documentSourceCommandsRef.current = new DocumentSourceCommands({
      repository: () => editorSourceRuntimeRef.current.repository,
      getState: () => editorStateRef.current,
      setState(update) {
        const nextState = update(editorStateRef.current)
        editorStateRef.current = nextState
        setEditorState(nextState)
      }
    })
  }

  const replaceEditorState = useCallback((nextState: EditorState, options?: WorkspaceRefreshOptions) => {
    const repository = editorSourceRuntimeRef.current.syncWorkspace(nextState.workspace, options)
    documentSourceCommandsRef.current?.reset()
    setEditorState(
      repository
        ? projectWorkspaceSourceSnapshot(nextState, repository.getSnapshot())
        : nextState
    )
  }, [])
  const switchEditorMainFile = useCallback((filePath: string) => {
    const currentState = editorStateRef.current
    const switchedState = switchEditorWorkspaceMainFile(currentState, filePath)
    if (switchedState === currentState) {
      return currentState.workspace.mainFilePath === filePath
    }
    const snapshot = editorSourceRuntimeRef.current.repository.setMainFilePath(filePath)
    documentSourceCommandsRef.current?.reset()
    setEditorState(projectWorkspaceSourceSnapshot(switchedState, snapshot))
    return true
  }, [])

  return {
    workspaceSourceProjectionRef,
    editorState,
    setEditorState,
    editorStateRef,
    editorSourceRuntimeRef,
    documentSourceCommandsRef:
      documentSourceCommandsRef as RefObject<DocumentSourceCommands>,
    replaceEditorState,
    switchEditorMainFile
  }
}

export function useQuickInsertRequest(): {
  quickInsertOpenRequest: {
    id: number
    invocation: QuickInsertInvocation
  }
  requestQuickInsert(invocation?: QuickInsertInvocation): void
} {
  const [quickInsertOpenRequest, setQuickInsertOpenRequest] = useState<{
    id: number
    invocation: QuickInsertInvocation
  }>({ id: 0, invocation: 'general' })
  const requestQuickInsert = useCallback((
    invocation: QuickInsertInvocation = 'general'
  ): void => {
    setQuickInsertOpenRequest((current) => ({
      id: current.id + 1,
      invocation
    }))
  }, [])

  return { quickInsertOpenRequest, requestQuickInsert }
}

export function useAppSourceCommandActions({
  documentIntelligence,
  editorStateRef,
  editorSourceRuntimeRef,
  documentSourceCommandsRef
}: {
  documentIntelligence: TylinaApi['documentIntelligence'] | undefined
  editorStateRef: MutableRefObject<EditorState>
  editorSourceRuntimeRef: MutableRefObject<EditorSourceRuntime>
  documentSourceCommandsRef: RefObject<DocumentSourceCommands>
}): {
  executeCurrentSourceCommand(
    command: SourceCommandKind,
    fallback?: SourceCommandFallback
  ): void
  executeCurrentTextColor(color: string): void
} {
  const executeCurrentSourceCommand = useCallback((
    command: SourceCommandKind,
    fallback?: SourceCommandFallback
  ): void => {
    void executeSourceCommand({
      api: documentIntelligence,
      command,
      fallback,
      state: editorStateRef.current,
      repository: editorSourceRuntimeRef.current.repository,
      documentCommands: documentSourceCommandsRef.current!
    })
  }, [
    documentIntelligence,
    documentSourceCommandsRef,
    editorSourceRuntimeRef,
    editorStateRef
  ])
  const executeCurrentTextColor = useCallback((color: string): void => {
    void executeSourceCommand({
      api: documentIntelligence,
      command: 'setTextColor',
      value: color,
      state: editorStateRef.current,
      repository: editorSourceRuntimeRef.current.repository,
      documentCommands: documentSourceCommandsRef.current!
    })
  }, [
    documentIntelligence,
    documentSourceCommandsRef,
    editorSourceRuntimeRef,
    editorStateRef
  ])

  return { executeCurrentSourceCommand, executeCurrentTextColor }
}
