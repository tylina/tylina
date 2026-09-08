import type {
  WorkspaceRichPasteImageImportResult,
  WorkspaceRichPasteImagesImportRequest,
  WorkspaceRichPasteImagesImportResult,
  WorkspaceRichPasteImageSkipReason
} from '@tylina/editor-host/workspace-persistence'
import { preparePastedWorkspaceImage, MAX_RICH_PASTE_IMAGES, MAX_RICH_PASTE_IMAGE_BYTES } from '@tylina/editor-host/pasted-image'
import {
  RichPasteImageFetchError,
  type RichPasteImageFetcher
} from './rich-paste-image-fetcher'

export async function importRichPasteImages({
  request,
  fetchImage
}: {
  request: WorkspaceRichPasteImagesImportRequest
  fetchImage: RichPasteImageFetcher
}): Promise<WorkspaceRichPasteImagesImportResult> {
  const results: WorkspaceRichPasteImageImportResult[] = []
  const seenIds = new Set<number>()
  let totalBytes = 0

  for (const image of request.images) {
    if (!Number.isSafeInteger(image.id) || image.id < 0 || seenIds.has(image.id)) {
      results.push({ id: image.id, status: 'skipped', reason: 'invalid-url' })
      continue
    }
    seenIds.add(image.id)
    if (results.length >= MAX_RICH_PASTE_IMAGES || totalBytes >= MAX_RICH_PASTE_IMAGE_BYTES) {
      results.push({ id: image.id, status: 'skipped', reason: 'too-large' })
      continue
    }
    try {
      const fetched = await fetchImage(image.url)
      if (totalBytes + fetched.byteLength > MAX_RICH_PASTE_IMAGE_BYTES) {
        results.push({ id: image.id, status: 'skipped', reason: 'too-large' })
        continue
      }
      const written = preparePastedWorkspaceImage({
          rootPath: request.rootPath,
          sourceFilePath: request.sourceFilePath,
          mimeType: fetched.mimeType,
          contentsBase64: fetched.contentsBase64,
          ...(fetched.suggestedName ? { suggestedName: fetched.suggestedName } : {})
      })
      totalBytes += fetched.byteLength
      results.push({ id: image.id, status: 'prepared', ...written })
    } catch (error) {
      results.push({
        id: image.id,
        status: 'skipped',
        reason: richPasteImageSkipReason(error)
      })
    }
  }

  return { images: results }
}

function richPasteImageSkipReason(error: unknown): WorkspaceRichPasteImageSkipReason {
  return error instanceof RichPasteImageFetchError ? error.reason : 'download-failed'
}
