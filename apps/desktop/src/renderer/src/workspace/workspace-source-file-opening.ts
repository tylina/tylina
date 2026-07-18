import type { Dispatch, MutableRefObject, SetStateAction } from 'react'

import { openEditorSourceFile, type EditorState } from '../editor/state'
import type {
  PersistedWorkspaceRecord,
  WorkspacePersistenceApi
} from '../../../shared/workspace-persistence'

interface OpenWorkspaceSourceFileOptions {
  filePath: string
  workspacePersistence: WorkspacePersistenceApi | undefined
  browsingWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  setBrowsingWorkspace: Dispatch<SetStateAction<PersistedWorkspaceRecord | null>>
  editorStateRef: MutableRefObject<EditorState>
  setEditorState: Dispatch<SetStateAction<EditorState>>
  replaceEditorState(state: EditorState): void
  diskWorkspaceRef: MutableRefObject<PersistedWorkspaceRecord | null>
  requestGenerationRef: MutableRefObject<number>
}

export function openWorkspaceSourceFile({
  filePath,
  workspacePersistence,
  browsingWorkspaceRef,
  setBrowsingWorkspace,
  editorStateRef,
  setEditorState,
  replaceEditorState,
  diskWorkspaceRef,
  requestGenerationRef
}: OpenWorkspaceSourceFileOptions): void {
  const requestGeneration = ++requestGenerationRef.current
  const browsingWorkspace = browsingWorkspaceRef.current
  if (browsingWorkspace) {
    if (browsingWorkspace.files[filePath]) {
      setBrowsingWorkspace({ ...browsingWorkspace, activeSourceFilePath: filePath })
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
      requestGenerationRef
    })
    return
  }

  const currentState = editorStateRef.current
  if (currentState.workspace.files[filePath]) {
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
  requestGenerationRef
}: Pick<
  OpenWorkspaceSourceFileOptions,
  'filePath' | 'workspacePersistence' | 'diskWorkspaceRef' | 'requestGenerationRef'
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
    setBrowsingWorkspace(nextRecord)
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
  requestGeneration,
  requestGenerationRef
}: Pick<
  OpenWorkspaceSourceFileOptions,
  | 'filePath'
  | 'workspacePersistence'
  | 'editorStateRef'
  | 'replaceEditorState'
  | 'diskWorkspaceRef'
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
    const nextState = openEditorSourceFile({
      ...latestState,
      workspace: {
        ...latestState.workspace,
        files: { ...latestState.workspace.files, [filePath]: file },
        sourceRevision: latestState.workspace.sourceRevision + 1
      }
    }, filePath)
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
