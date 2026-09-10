import {
  createWorkspacePathChild,
  createWorkspacePathKey
} from '@tylina/editor-host/workspace-path'
import {
  createWorkspaceHistoryFileChanges,
  type WorkspaceHistoryApi,
  type WorkspaceHistoryEntry,
  type WorkspaceHistoryRecordRequest
} from '@tylina/editor-host/workspace-history'
import type {
  WorkspaceAgentEvent,
  WorkspaceAgentLocation,
  WorkspaceAgentToolKind
} from '@tylina/editor-host/workspace-agent'
import type {
  WorkspaceHistoryCaptureContext,
  WorkspaceHistoryReviewTarget
} from '../history/open-request'

const MUTATION_COMPLETION_GRACE_MS = 4_000

export interface WorkspaceAgentEditHistoryCoordinatorOptions {
  record: WorkspaceHistoryApi['record']
  onReviewTarget(
    key: string,
    target: WorkspaceHistoryReviewTarget
  ): void
  onError?(error: unknown): void
  scheduleExpiry?(callback: () => void): () => void
}

interface PendingMutation {
  key: string
  agentId: string
  agentSessionId: string
  toolCallId: string
  workspaceRootPath: string
  kind: WorkspaceAgentToolKind
  locations: WorkspaceAgentLocation[]
  baseline: WorkspaceHistoryRecordRequest
  baselineRecord: Promise<WorkspaceHistoryEntry | null>
  completed: boolean
  observedChange: boolean
  ambiguous: boolean
  finalizing: boolean
  cancelExpiry: (() => void) | null
}

export class WorkspaceAgentEditHistoryCoordinator {
  private readonly record: WorkspaceHistoryApi['record']
  private readonly onReviewTarget:
    WorkspaceAgentEditHistoryCoordinatorOptions['onReviewTarget']
  private readonly onError: (error: unknown) => void
  private readonly scheduleExpiry: (callback: () => void) => () => void
  private readonly pending = new Map<string, PendingMutation>()
  private currentSnapshot: WorkspaceHistoryRecordRequest | null = null
  private currentSnapshotStable = true
  private disposed = false

  constructor(options: WorkspaceAgentEditHistoryCoordinatorOptions) {
    this.record = options.record
    this.onReviewTarget = options.onReviewTarget
    this.onError = options.onError ?? (() => undefined)
    this.scheduleExpiry = options.scheduleExpiry ?? ((callback) => {
      const timeoutId = window.setTimeout(callback, MUTATION_COMPLETION_GRACE_MS)
      return () => window.clearTimeout(timeoutId)
    })
  }

  hasPendingMutations(): boolean {
    return this.pending.size > 0
  }

  updateWorkspaceSnapshot(
    snapshot: WorkspaceHistoryRecordRequest | null,
    stable: boolean
  ): void {
    if (this.disposed) return
    this.currentSnapshot = snapshot ? cloneHistoryRequest(snapshot) : null
    this.currentSnapshotStable = stable
    for (const mutation of this.pending.values()) {
      this.observeWorkspaceChange(mutation)
      this.maybeFinalize(mutation)
    }
  }

  handleEvent(
    event: WorkspaceAgentEvent,
    sessionWorkspaceRootPath: string | null,
    agentId: string | null,
    agentSessionId: string | null
  ): void {
    if (this.disposed || event.type !== 'tool-call') return
    if (!agentId || !agentSessionId) return
    const key = createWorkspaceAgentToolHistoryKey(
      agentId,
      agentSessionId,
      event.toolCallId
    )
    const current = this.pending.get(key)
    const kind = event.kind ?? current?.kind ?? null

    if (event.status === 'failed') {
      this.removeMutation(key)
      return
    }
    if (
      (event.status === 'pending' || event.status === 'in_progress') &&
      isWorkspaceAgentMutatingToolKind(kind)
    ) {
      if (current) {
        current.kind = kind
        current.locations = event.locations ?? current.locations
      } else {
        this.beginMutation(
          event,
          kind,
          sessionWorkspaceRootPath,
          agentId,
          agentSessionId
        )
      }
      return
    }
    if (
      event.status !== 'completed' ||
      !current ||
      !isWorkspaceAgentMutatingToolKind(kind)
    ) return

    current.kind = kind
    current.locations = event.locations ?? current.locations
    current.completed = true
    if (current.ambiguous) {
      this.removeMutation(key)
      return
    }
    this.observeWorkspaceChange(current)
    if (!current.observedChange) {
      current.cancelExpiry = this.scheduleExpiry(() => {
        if (!current.observedChange) this.removeMutation(key)
      })
    }
    this.maybeFinalize(current)
  }

  dispose(): void {
    this.disposed = true
    for (const mutation of this.pending.values()) {
      mutation.cancelExpiry?.()
    }
    this.pending.clear()
  }

  private beginMutation(
    event: Extract<WorkspaceAgentEvent, { type: 'tool-call' }>,
    kind: WorkspaceAgentToolKind,
    sessionWorkspaceRootPath: string | null,
    agentId: string,
    agentSessionId: string
  ): void {
    const snapshot = this.currentSnapshot
    if (
      !snapshot ||
      !sessionWorkspaceRootPath ||
      createWorkspacePathKey(snapshot.rootPath) !==
        createWorkspacePathKey(sessionWorkspaceRootPath)
    ) return

    const overlapping = [...this.pending.values()].filter(
      (mutation) =>
        !mutation.finalizing &&
        createWorkspacePathKey(mutation.workspaceRootPath) ===
        createWorkspacePathKey(snapshot.rootPath)
    )
    for (const mutation of overlapping) mutation.ambiguous = true
    const key = createWorkspaceAgentToolHistoryKey(
      agentId,
      agentSessionId,
      event.toolCallId
    )
    const baseline = cloneHistoryRequest(snapshot)
    const mutation: PendingMutation = {
      key,
      agentId,
      agentSessionId,
      toolCallId: event.toolCallId,
      workspaceRootPath: snapshot.rootPath,
      kind,
      locations: event.locations ?? [],
      baseline,
      baselineRecord: this.record({
        ...baseline,
        mode: 'checkpoint'
      }).catch((error: unknown) => {
        this.onError(error)
        return null
      }),
      completed: false,
      observedChange: false,
      ambiguous: overlapping.length > 0,
      finalizing: false,
      cancelExpiry: null
    }
    this.pending.set(key, mutation)
  }

  private observeWorkspaceChange(mutation: PendingMutation): void {
    const snapshot = this.currentSnapshot
    if (
      mutation.observedChange ||
      !snapshot ||
      !sameWorkspaceRoot(snapshot.rootPath, mutation.workspaceRootPath) ||
      areHistorySnapshotsEquivalent(snapshot, mutation.baseline)
    ) return
    mutation.observedChange = true
    mutation.cancelExpiry?.()
    mutation.cancelExpiry = null
  }

  private maybeFinalize(mutation: PendingMutation): void {
    const snapshot = this.currentSnapshot
    if (
      this.disposed ||
      mutation.finalizing ||
      mutation.ambiguous ||
      !mutation.completed ||
      !mutation.observedChange ||
      !this.currentSnapshotStable ||
      !snapshot ||
      !sameWorkspaceRoot(snapshot.rootPath, mutation.workspaceRootPath)
    ) return

    mutation.finalizing = true
    const finalSnapshot = cloneHistoryRequest(snapshot)
    const filePath = resolveChangedToolPath({
      rootPath: mutation.workspaceRootPath,
      locations: mutation.locations,
      changes: createWorkspaceHistoryFileChanges(
        mutation.baseline.files,
        finalSnapshot.files
      )
    })
    if (!filePath) {
      this.removeMutation(mutation.key)
      return
    }
    void mutation.baselineRecord.then(async (baselineEntry) => {
      if (!baselineEntry || this.disposed) return
      const entry = await this.record({
        ...finalSnapshot,
        mode: 'checkpoint',
        agentEdit: {
          agentId: mutation.agentId,
          agentSessionId: mutation.agentSessionId,
          toolCallId: mutation.toolCallId,
          filePath
        }
      })
      if (!entry || this.disposed) return
      if (
        !entry.changes.some(
          (change) =>
            createWorkspacePathKey(change.path) ===
            createWorkspacePathKey(filePath)
        ) ||
        !entry.agentEdits?.some(
          (reference) =>
            reference.agentId === mutation.agentId &&
            reference.agentSessionId === mutation.agentSessionId &&
            reference.toolCallId === mutation.toolCallId &&
            createWorkspacePathKey(reference.filePath) ===
              createWorkspacePathKey(filePath)
        )
      ) return
      this.onReviewTarget(mutation.key, {
        rootPath: mutation.workspaceRootPath,
        entryId: entry.id,
        filePath
      })
    }).catch(this.onError).finally(() => {
      this.removeMutation(mutation.key)
    })
  }

  private removeMutation(key: string): void {
    const mutation = this.pending.get(key)
    mutation?.cancelExpiry?.()
    this.pending.delete(key)
  }
}

export function createWorkspaceAgentToolHistoryKey(
  agentId: string,
  sessionId: string,
  toolCallId: string
): string {
  return `${agentId}\u0000${sessionId}\u0000${toolCallId}`
}

export function createWorkspaceAgentHistoryReviewTargets(
  rootPath: string,
  entries: readonly WorkspaceHistoryEntry[]
): Map<string, WorkspaceHistoryReviewTarget> {
  const targets = new Map<string, WorkspaceHistoryReviewTarget>()
  for (const entry of [...entries].reverse()) {
    const changedPaths = new Set(
      entry.changes.map((change) => createWorkspacePathKey(change.path))
    )
    for (const reference of entry.agentEdits ?? []) {
      if (!changedPaths.has(createWorkspacePathKey(reference.filePath))) continue
      targets.set(
        createWorkspaceAgentToolHistoryKey(
          reference.agentId,
          reference.agentSessionId,
          reference.toolCallId
        ),
        {
          rootPath,
          entryId: entry.id,
          filePath: reference.filePath
        }
      )
    }
  }
  return targets
}

export function isWorkspaceAgentMutatingToolKind(
  kind: WorkspaceAgentToolKind | null
): kind is 'edit' | 'delete' | 'move' {
  return kind === 'edit' || kind === 'delete' || kind === 'move'
}

function cloneHistoryRequest(
  request: WorkspaceHistoryRecordRequest
): WorkspaceHistoryRecordRequest {
  return {
    rootPath: request.rootPath,
    mainFilePath: request.mainFilePath,
    sourceRevision: request.sourceRevision,
    files: { ...request.files }
  }
}

function sameWorkspaceRoot(left: string, right: string): boolean {
  return createWorkspacePathKey(left) === createWorkspacePathKey(right)
}

function areHistorySnapshotsEquivalent(
  left: WorkspaceHistoryRecordRequest,
  right: WorkspaceHistoryRecordRequest
): boolean {
  if (!sameWorkspaceRoot(left.rootPath, right.rootPath)) return false
  const leftFiles = new Map(
    Object.entries(left.files).map(([path, contents]) => [
      createWorkspacePathKey(path),
      contents
    ])
  )
  const rightFiles = new Map(
    Object.entries(right.files).map(([path, contents]) => [
      createWorkspacePathKey(path),
      contents
    ])
  )
  if (leftFiles.size !== rightFiles.size) return false
  for (const [path, contents] of leftFiles) {
    if (rightFiles.get(path) !== contents) return false
  }
  return true
}

function resolveChangedToolPath({
  rootPath,
  locations,
  changes
}: {
  rootPath: string
  locations: WorkspaceAgentLocation[]
  changes: WorkspaceHistoryEntry['changes']
}): string | null {
  const changedPaths = new Map(
    changes.map((change) => [createWorkspacePathKey(change.path), change.path])
  )
  for (const location of locations) {
    const direct = changedPaths.get(createWorkspacePathKey(location.path))
    if (direct) return direct
    try {
      const child = createWorkspacePathChild({
        rootPath,
        relativePath: location.path
      })
      const matched = changedPaths.get(createWorkspacePathKey(child))
      if (matched) return matched
    } catch {
      // ACP locations that are neither workspace paths nor canonical relative paths are ignored.
    }
  }
  return null
}
