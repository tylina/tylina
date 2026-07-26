import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import {
  openEditorSourceFile,
  switchEditorWorkspaceMainFile,
  type EditorState
} from '../editor/state'
import type {
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../shared/workspace-persistence'

interface OpenWorkspaceSourceFileOptions {
  filePath: string
  editorFileTarget?: 'source' | 'main'
  workspacePersistence: WorkspacePersistenceApi | undefined
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  setBrowsingWorkspace: Dispatch<SetStateAction<PersistedWorkspaceRecord | null>>
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  replaceEditorState(state: EditorState): void
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  requestGenerationRef: MutableRefObject<number>
  onBrowsingWorkspaceFileOpened?(workspace: PersistedWorkspaceRecord): void
}

export function openWorkspaceSourceFile({
  filePath,
  editorFileTarget = 'source',
  workspacePersistence,
  browsingWorkspaceRef,
  setBrowsingWorkspace,
  editorStateRef,
  setEditorState,
  replaceEditorState,
  diskWorkspaceRef,
  requestGenerationRef,
  onBrowsingWorkspaceFileOpened
}: OpenWorkspaceSourceFileOptions): void {
  const requestGeneration = ++requestGenerationRef.current
  const browsingWorkspace = browsingWorkspaceRef.current
  if (browsingWorkspace) {
    if (browsingWorkspace.files[filePath]) {
      const nextWorkspace = { ...browsingWorkspace, activeSourceFilePath: filePath }
      if (onBrowsingWorkspaceFileOpened) {
        onBrowsingWorkspaceFileOpened(nextWorkspace)
      } else {
        setBrowsingWorkspace(nextWorkspace)
      }
      return
    }
    void readAndOpenBrowsingWorkspaceFile({
      rootPath: browsingWorkspace.rootPath,
      filePath,
      workspacePersistence,
      browsingWorkspaceRef,
      setBrowsingWorkspace,
      diskWorkspaceRef,
      requestGeneration,
      requestGenerationRef,
      onBrowsingWorkspaceFileOpened
    })
    return
  }

  const currentState = editorStateRef.current
  if (currentState.workspace.files[filePath]) {
    if (editorFileTarget === 'main') {
      const nextState = switchEditorWorkspaceMainFile(currentState, filePath)
      if (nextState !== currentState) replaceEditorState(nextState)
      return
    }
    setEditorState((state) => openEditorSourceFile(state, filePath))
    return
  }
  void readAndOpenEditorWorkspaceFile({
    rootPath: currentState.workspace.rootPath,
    filePath,
    workspacePersistence,
    editorStateRef,
    replaceEditorState,
    diskWorkspaceRef,
    editorFileTarget,
    requestGeneration,
    requestGenerationRef
  })
}

async function readAndOpenBrowsingWorkspaceFile({
  rootPath,
  filePath,
  workspacePersistence,
  browsingWorkspaceRef,
  setBrowsingWorkspace,
  diskWorkspaceRef,
  requestGeneration,
  requestGenerationRef,
  onBrowsingWorkspaceFileOpened
}: Pick<
  OpenWorkspaceSourceFileOptions,
  | 'filePath'
  | 'workspacePersistence'
  | 'diskWorkspaceRef'
  | 'requestGenerationRef'
  | 'onBrowsingWorkspaceFileOpened'
> & {
  rootPath: string
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  setBrowsingWorkspace: Dispatch<SetStateAction<PersistedWorkspaceRecord | null>>
  requestGeneration: number
}): Promise<void> {
  try {
    const file = await workspacePersistence?.readWorkspaceTextFile({ rootPath, path: filePath })
    const current = browsingWorkspaceRef.current
    if (
      !file ||
      requestGenerationRef.current !== requestGeneration ||
      !current ||
      current.rootPath !== rootPath
    ) return
    const nextRecord = {
      ...current,
      activeSourceFilePath: filePath,
      files: { ...current.files, [filePath]: file }
    }
    addMaterializedFileToDiskBaseline(diskWorkspaceRef, nextRecord.rootPath, file)
    if (onBrowsingWorkspaceFileOpened) {
      onBrowsingWorkspaceFileOpened(nextRecord)
    } else {
      setBrowsingWorkspace(nextRecord)
    }
  } catch (error) {
    console.error('Open workspace text file failed', error)
  }
}

async function readAndOpenEditorWorkspaceFile({
  rootPath,
  filePath,
  workspacePersistence,
  editorStateRef,
  replaceEditorState,
  diskWorkspaceRef,
  editorFileTarget,
  requestGeneration,
  requestGenerationRef
}: Pick<
  OpenWorkspaceSourceFileOptions,
  | 'filePath'
  | 'workspacePersistence'
  | 'editorStateRef'
  | 'replaceEditorState'
  | 'diskWorkspaceRef'
  | 'editorFileTarget'
  | 'requestGenerationRef'
> & { rootPath: string; requestGeneration: number }): Promise<void> {
  try {
    const file = await workspacePersistence?.readWorkspaceTextFile({ rootPath, path: filePath })
    const latestState = editorStateRef.current
    if (
      !file ||
      requestGenerationRef.current !== requestGeneration ||
      latestState.workspace.rootPath !== rootPath
    ) return
    const materializedState = {
      ...latestState,
      workspace: {
        ...latestState.workspace,
        files: { ...latestState.workspace.files, [filePath]: file },
        sourceRevision: latestState.workspace.sourceRevision + 1
      }
    }
    const nextState = editorFileTarget === 'main'
      ? switchEditorWorkspaceMainFile(materializedState, filePath)
      : openEditorSourceFile(materializedState, filePath)
    addMaterializedFileToDiskBaseline(diskWorkspaceRef, rootPath, file)
    replaceEditorState(nextState)
  } catch (error) {
    console.error('Open workspace text file failed', error)
  }
}

function addMaterializedFileToDiskBaseline(
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>,
  rootPath: string,
  file: { path: string; contents: string }
): void {
  const baseline = diskWorkspaceRef.current
  if (!baseline || baseline.rootPath !== rootPath) return
  diskWorkspaceRef.current = {
    ...baseline,
    files: { ...baseline.files, [file.path]: file }
  }
}
