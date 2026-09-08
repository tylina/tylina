export interface Disposable {
  dispose(): void
}

export interface SourceTextReader {
  read(): string | null
}

export interface SourceTextSnapshot {
  getText(): string
}

export interface SourceTextChange {
  rangeOffset: number
  rangeLength: number
  text: string
}

export interface WorkspaceTextModelChangeEvent {
  changes: readonly SourceTextChange[]
  isUndoing?: boolean
  isRedoing?: boolean
  resultingSelections?: readonly WorkspaceTextSelection[] | null
}

export interface WorkspaceTextEdit {
  start: number
  end: number
  insert: string
}

export interface WorkspaceTextSelection {
  anchor: number
  head: number
}

export interface WorkspaceTextModel {
  readonly uri: string
  getValue(): string
  getVersionId(): number
  createSnapshot(): SourceTextReader
  applyEdits(
    edits: readonly WorkspaceTextEdit[],
    beforeSelections?: readonly WorkspaceTextSelection[] | null,
    afterSelections?: readonly WorkspaceTextSelection[] | null,
    eol?: '\n' | '\r\n'
  ): void
  onDidChangeContent(
    listener: (event: WorkspaceTextModelChangeEvent) => void
  ): Disposable
  dispose(): void
}

export interface WorkspaceTextModelFactory {
  createModel(input: {
    filePath: string
    uri: string
    contents: string
  }): WorkspaceTextModel
  createUri(filePath: string): string
}

export interface WorkspaceSourceFileSnapshot {
  readonly path: string
  readonly text: SourceTextSnapshot
  readonly version: number
  readonly modelVersion: number | null
}

export interface WorkspaceSourceResource {
  readonly path: string
  readonly kind: 'image' | 'data' | 'bibliography' | 'font' | 'other'
  readonly contentsBase64?: string
}

export interface WorkspaceSourceSnapshot {
  readonly entryModes?: Readonly<Record<string, number>>
  readonly id: string
  readonly rootPath: string
  readonly mainFilePath: string | null
  readonly files: ReadonlyMap<string, WorkspaceSourceFileSnapshot>
  readonly folders: readonly string[]
  readonly resources: ReadonlyMap<string, WorkspaceSourceResource>
  readonly revision: number
  /** Compile-input revision; permission-only admission does not advance it. */
  readonly sourceRevision: number
}

export interface WorkspaceSourceFileChange {
  readonly filePath: string
  readonly fileVersion: number
  readonly modelVersion: number
  readonly changes: readonly SourceTextChange[]
  readonly isUndoing: boolean
  readonly isRedoing: boolean
  readonly resultingSelections: readonly WorkspaceTextSelection[] | null
}

export interface WorkspaceSourceChange {
  readonly workspaceId: string
  readonly workspaceRevision: number
  readonly files: readonly WorkspaceSourceFileChange[]
  readonly origin: 'native' | 'command' | 'undo' | 'redo' | 'composition' | 'workspace'
  readonly fileSetChanged: boolean
  readonly resourcesChanged: boolean
  readonly snapshot: WorkspaceSourceSnapshot
}

export interface WorkspaceSourceCompositionSnapshot {
  readonly filePath: string
  readonly startModelVersion: number
  readonly currentModelVersion: number
  readonly text: SourceTextSnapshot
}

export interface WorkspaceSourceCompositionPreview {
  readonly origin: 'composition-preview'
  readonly sourceRevision: number
  readonly workspaceId: string
  readonly rootPath: string
  readonly mainFilePath: string | null
  readonly workspaceRevision: number
  readonly filePath: string
  readonly startModelVersion: number
  readonly currentModelVersion: number
  readonly text: SourceTextSnapshot
}

export type WorkspaceSourceEvent =
  | WorkspaceSourceChange
  | WorkspaceSourceCompositionPreview

export interface WorkspaceSourceEditCommand {
  readonly workspaceId: string
  readonly workspaceRevision: number
  readonly filePath: string
  readonly fileVersion: number
  readonly edits: readonly WorkspaceTextEdit[]
  readonly beforeSelections?: readonly WorkspaceTextSelection[] | null
  readonly afterSelections?: readonly WorkspaceTextSelection[] | null
}

export type WorkspaceSourceEditResult =
  | {
      status: 'applied' | 'noop'
      snapshot: WorkspaceSourceSnapshot
    }
  | {
      status: 'stale'
      currentRevision: number
      currentFileVersion: number | null
    }
  | {
      status: 'invalid'
      reason: string
    }

export interface WorkspaceSourceRepositoryOptions {
  entryModes?: Readonly<Record<string, number>>
  id: string
  rootPath: string
  mainFilePath: string | null
  files: Readonly<Record<string, string>>
  folders?: readonly string[]
  resources?: Readonly<Record<string, WorkspaceSourceResource>>
  modelFactory: WorkspaceTextModelFactory
}

export interface WorkspaceSourceBaseline {
  readonly entryModes?: Readonly<Record<string, number>>
  readonly mainFilePath: string | null
  readonly files: Readonly<Record<string, string>>
  readonly folders?: readonly string[]
  readonly resources?: Readonly<Record<string, WorkspaceSourceResource>>
}
