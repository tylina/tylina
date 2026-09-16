import type { SourceIngestionResult } from '@tylina/document-formats/ingestion'
import { encodeBase64 } from '@tylina/editor-host/base64'
import { prepareWorkspaceImportResourcePath } from '@tylina/editor-host/pasted-image'
import type { WorkspacePreparedResource } from '@tylina/editor-host/workspace-persistence'

import type { ContentImportTarget } from './source-model'

export function prepareSourceDocumentResources({
  ingestion,
  rootPath,
  target
}: {
  ingestion: SourceIngestionResult
  rootPath: string
  target: ContentImportTarget | null
}): {
  text: string
  resources: WorkspacePreparedResource[]
} {
  if (ingestion.resources.length === 0) {
    return { text: ingestion.markdown, resources: [] }
  }
  if (!target) {
    throw new Error('Choose a Document or Source insertion point before importing resources')
  }
  if (target.surface === 'preamble') {
    throw new Error('Office document resources can be inserted only in Document or Source')
  }
  let text = ingestion.markdown
  const references = new Set<string>()
  const resources = ingestion.resources.map((resource) => {
    const expectedReference = `tylina-import-resource://${resource.id}`
    if (resource.reference !== expectedReference || references.has(resource.reference)) {
      throw new Error('The source document returned an invalid resource reference')
    }
    references.add(resource.reference)
    const preparedPath = prepareWorkspaceImportResourcePath({
      rootPath,
      sourceFilePath: target.filePath,
      kind: resource.kind,
      suggestedName: resource.suggestedName,
      mimeType: resource.mimeType
    })
    const prepared: WorkspacePreparedResource = {
      resource: {
        path: preparedPath.path,
        kind: resource.kind,
        contentsBase64: encodeBase64(resource.bytes)
      },
      relativePath: preparedPath.relativePath
    }
    text = text.replaceAll(resource.reference, prepared.relativePath)
    return prepared
  })
  if (text.includes('tylina-import-resource:')) {
    throw new Error('The source document contains an unresolved resource reference')
  }
  return { text, resources }
}
