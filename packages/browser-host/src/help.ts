import { HELP_DOCUMENTS, findHelpDocument, type HelpDocumentId, type HelpDocumentAsset } from '@tylina/editor-host/help-documents'
import { translate, type AppLocale } from '@tylina/editor-host/locale'
import { createPersistedDraftWorkspaceRootPath } from '@tylina/editor-host/virtual-workspace-path'
import { createWorkspacePathChild } from '@tylina/editor-host/workspace-path'
import type { PersistedWorkspaceRecord } from '@tylina/editor-host/workspace-persistence'
import { loadAsset } from '@tylina/wasm-runtime/assets'
import type { createBrowserLifecycle } from './lifecycle'
import type { BrowserWorkspaceStore } from './workspace/store'
import { recentEntry } from './workspace/importing'
import { translateBrowser } from './locale'

export function createBrowserHelp({ store, lifecycle, assets, canNavigate }: {
  store: BrowserWorkspaceStore; lifecycle: ReturnType<typeof createBrowserLifecycle>
  assets: readonly HelpDocumentAsset[]; canNavigate: boolean
}) {
  const lifetime = new AbortController(), base = new URL('.', document.baseURI)
  let pending: AbortController | undefined
  return {
    async open(id: HelpDocumentId, locale: AppLocale = document.documentElement.lang.startsWith('zh') ? 'zh-CN' : 'en') {
      lifetime.signal.throwIfAborted()
      const document = findHelpDocument(id), asset = assets.find((asset) => asset.locale === locale)
      if (!document || !asset) throw new Error('This Help document is unavailable')
      if (!canNavigate) {
        const url = new URL('index.html', base)
        url.searchParams.set('help', id); url.searchParams.set('help-locale', locale)
        const popup = window.open('about:blank', '_blank')
        if (!popup) throw new Error(translateBrowser('helpPopupBlocked'))
        popup.opener = null; popup.location.replace(url.href)
        return true
      }
      pending?.abort()
      const operation = new AbortController()
      pending = operation
      const signal = AbortSignal.any([operation.signal, lifetime.signal])
      const rootPath = createPersistedDraftWorkspaceRootPath(`help-${locale}-${asset.sha256}`)
      const path = createWorkspacePathChild({ rootPath, relativePath: document.fileName })
      const entry = { kind: 'untitled' as const, rootPath, mainFilePath: path,
        label: translate(locale, 'help.workspaceLabel'), updatedAt: Date.now() }
      try {
        // Admit the loader before any network/storage wait, so a later user navigation wins.
        return await lifecycle.openWorkspace({ entry, main: document.fileName, file: document.fileName }, signal, async () => {
          let workspace = await store.database.readWorkspace(rootPath)
          if (!workspace) {
            const bytes = await loadAsset({ url: new URL(asset.asset, base).href, maxBytes: asset.bytes,
              sha256: asset.sha256, redirect: 'error', signal })
            const bundle = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes))
            if (bytes.length !== asset.bytes || bundle.version !== 1 || bundle.locale !== locale ||
              !bundle.files || Object.keys(bundle.files).length !== HELP_DOCUMENTS.length ||
              HELP_DOCUMENTS.some((document) => typeof bundle.files[document.fileName] !== 'string')) throw new Error('Invalid packaged Help')
            const files: PersistedWorkspaceRecord['files'] = {}
            for (const document of HELP_DOCUMENTS) {
              const path = createWorkspacePathChild({ rootPath, relativePath: document.fileName })
              files[path] = { path, contents: bundle.files[document.fileName] }
            }
            signal.throwIfAborted()
            workspace = { rootPath, rootAccess: 'memory', mainFilePath: path, activeSourceFilePath: path,
              files, resources: {}, folders: [] }
            try { workspace = await store.create(workspace) }
            catch (error) {
              // Concurrent first opens share the winning local copy, never overwrite it.
              workspace = await store.database.readWorkspace(rootPath)
              if (!workspace) throw error
            }
          }
          signal.throwIfAborted()
          if (!workspace.files[path]) throw new Error(translateBrowser('helpCopyMissing'))
          return { workspace, recentEntry: recentEntry(workspace, entry.label) }
        })
      } catch (error) {
        if (signal.aborted) return false
        throw error
      } finally { if (pending === operation) pending = undefined }
    },
    dispose() { lifetime.abort(); pending?.abort(); pending = undefined }
  }
}
