import type {
  WorkspacePastedImageWriteResult,
  WorkspacePersistenceApi
} from '@tylina/editor-host/workspace-persistence'

export async function discardWrittenRichPasteImages({
  workspacePersistence,
  rootPath,
  written
}: {
  workspacePersistence: WorkspacePersistenceApi | undefined
  rootPath: string
  written: readonly WorkspacePastedImageWriteResult[]
}): Promise<void> {
  if (!workspacePersistence || written.length === 0) return
  await Promise.all(written.map(({ resource }) =>
    Promise.resolve(workspacePersistence.discardPastedWorkspaceImage({
      rootPath,
      resourcePath: resource.path,
      contentsBase64: resource.contentsBase64 ?? ''
    })).catch(() => undefined)
  ))
}
