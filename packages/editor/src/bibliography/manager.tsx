import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import IconAlertTriangle from '@tabler/icons-react/dist/esm/icons/IconAlertTriangle.mjs'
import IconCheck from '@tabler/icons-react/dist/esm/icons/IconCheck.mjs'
import IconExternalLink from '@tabler/icons-react/dist/esm/icons/IconExternalLink.mjs'
import IconFileDescription from '@tabler/icons-react/dist/esm/icons/IconFileDescription.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type {
  BibliographyEntry,
  WorkspaceDiagnostic,
  WorkspaceState
} from '@tylina/document-intelligence'
import type { TylinaApi } from '@tylina/editor-host/document-intelligence'
import {
  parseCitationIdentifier,
  type CitationMetadata,
  type CitationMetadataApi
} from '@tylina/editor-host/citation-metadata'
import { createWorkspacePathRelative } from '@tylina/editor-host/workspace-path'
import { isCanonicalVirtualWorkspaceRelativePath } from '@tylina/editor-host/virtual-workspace-path'
import type { CanonicalFileOwner } from '@tylina/agent-tools/canonical-files'
import { useI18n } from '../app/locale'
import { useDialogFocus } from '../app/use-dialog-focus'
import { isValidBibliographyKey, suggestCitationKey } from './model'
import {
  CitationImportFailure,
  collectBibliographyPaths,
  importCitation,
  type BibliographyIntelligence,
  type CitationImportResult
} from './import'
import './manager.css'

type CitationManagerIntelligence = BibliographyIntelligence &
  Pick<TylinaApi['documentIntelligence'], 'validateWorkspace'>

export function CitationManager({
  metadataApi,
  intelligence,
  owner,
  workspace,
  compiledEntries,
  returnFocus,
  onInsert,
  onNavigate,
  onCopy,
  onClose
}: {
  metadataApi?: CitationMetadataApi
  intelligence?: CitationManagerIntelligence
  owner?: CanonicalFileOwner
  workspace: WorkspaceState
  compiledEntries: BibliographyEntry[]
  returnFocus: HTMLElement | null
  onInsert(entry: BibliographyEntry): Promise<void>
  onNavigate(filePath: string, start: number, end: number): void
  onCopy(value: string): void
  onClose(): void
}) {
  const { t } = useI18n()
  const dialog = useRef<HTMLElement>(null)
  const bibliographyPaths = collectBibliographyPaths(owner?.snapshot() ?? workspace)
  const defaultTarget = bibliographyPaths[0] ?? 'references.bib'
  const workspaceIdentity = owner?.identity() ??
    `${workspace.rootPath}\u0000${workspace.mainFilePath}`
  const workspaceIdentityRef = useRef(workspaceIdentity)
  const operationRef = useRef(0)
  const [identifier, setIdentifier] = useState('')
  const [metadata, setMetadata] = useState<CitationMetadata | null>(null)
  const [key, setKey] = useState('')
  const [target, setTarget] = useState(defaultTarget)
  const [busy, setBusy] = useState<'lookup' | 'add' | 'check' | null>(null)
  const [issue, setIssue] = useState('')
  const [result, setResult] = useState<CitationImportResult | null>(null)
  const [diagnostics, setDiagnostics] = useState<WorkspaceDiagnostic[] | null>(null)
  const [diagnosticsTruncated, setDiagnosticsTruncated] = useState(false)
  const closeLocked = busy === 'add'
  useDialogFocus(true, dialog, () => { if (!closeLocked) onClose() }, returnFocus)
  useEffect(() => () => { operationRef.current++ }, [])
  useLayoutEffect(() => {
    if (Object.is(workspaceIdentityRef.current, workspaceIdentity)) return
    workspaceIdentityRef.current = workspaceIdentity
    operationRef.current++
    setIdentifier('')
    setMetadata(null)
    setKey('')
    setTarget(defaultTarget)
    setBusy(null)
    setIssue('')
    setResult(null)
    setDiagnostics(null)
    setDiagnosticsTruncated(false)
  }, [defaultTarget, workspaceIdentity])

  const lookup = async () => {
    setIssue(''); setResult(null); setDiagnostics(null)
    if (!metadataApi) { setIssue(t('citation.lookupUnavailable')); return }
    const operation = ++operationRef.current
    setBusy('lookup')
    try {
      const next = await metadataApi.lookup(parseCitationIdentifier(identifier))
      if (operationRef.current !== operation) return
      setMetadata(next)
      setKey(suggestCitationKey(next, compiledEntries.map((entry) => entry.key)))
    } catch (error) {
      if (operationRef.current !== operation) return
      setMetadata(null)
      setIssue(errorMessage(error))
    } finally {
      if (operationRef.current === operation) setBusy(null)
    }
  }

  const add = async () => {
    if (!metadata || !owner || !intelligence) {
      setIssue(t('citation.editUnavailable'))
      return
    }
    const relativePath = target.trim()
    if (!isCanonicalVirtualWorkspaceRelativePath(relativePath) ||
        !relativePath.toLocaleLowerCase('en-US').endsWith('.bib')) {
      setIssue(t('citation.invalidBibPath'))
      return
    }
    if (!isValidBibliographyKey(key)) {
      setIssue(t('citation.invalidKey'))
      return
    }
    const operation = ++operationRef.current
    setBusy('add'); setIssue(''); setResult(null)
    try {
      const next = await importCitation({
        intelligence,
        owner,
        workspace,
        metadata,
        key,
        relativePath
      })
      if (operationRef.current === operation) setResult(next)
    } catch (error) {
      if (operationRef.current === operation) {
        setIssue(citationImportErrorMessage(error, t))
      }
    } finally {
      if (operationRef.current === operation) setBusy(null)
    }
  }

  const check = async () => {
    if (!intelligence) { setIssue(t('citation.checkUnavailable')); return }
    const operation = ++operationRef.current
    setBusy('check'); setIssue(''); setDiagnostics(null)
    try {
      const validation = await intelligence.validateWorkspace({ workspace })
      if (operationRef.current !== operation) return
      setDiagnostics(validation.diagnostics ?? [])
      setDiagnosticsTruncated(validation.diagnosticsTruncated === true)
    } catch (error) {
      if (operationRef.current === operation) setIssue(errorMessage(error))
    } finally {
      if (operationRef.current === operation) setBusy(null)
    }
  }

  return createPortal(<div className="editorToolOverlay">
    <section className="editorToolWindow citationManager" ref={dialog} role="dialog" aria-modal="true"
      aria-label={t('citation.manager')} aria-busy={Boolean(busy)}>
      <header><div><strong>{t('citation.manager')}</strong><small>{t('citation.managerHint')}</small></div>
        <button type="button" aria-label={t('common.close')} disabled={closeLocked} onClick={onClose}>
          <IconX size={16} />
        </button></header>
      <div className="citationManagerBody">
        <section className="citationImport">
          <h3>{t('citation.import')}</h3>
          <p>{t('citation.importHint')}</p>
          <form onSubmit={(event) => { event.preventDefault(); void lookup() }}>
            <label><span>{t('citation.identifier')}</span><div className="citationLookupField">
              <input autoFocus value={identifier} placeholder="10.1145/… · arXiv:1706.03762"
                disabled={Boolean(busy)} onChange={(event) => {
                  setIdentifier(event.currentTarget.value)
                  setMetadata(null)
                  setKey('')
                  setResult(null)
                  setIssue('')
                }} />
              <button type="submit" disabled={Boolean(busy) || !identifier.trim()}>
                <IconSearch size={14} />{busy === 'lookup' ? t('citation.lookingUp') : t('citation.lookup')}
              </button></div></label>
          </form>
          {metadata ? <div className="citationMetadataCard">
            <strong>{metadata.title}</strong>
            <p>{metadata.authors.map(authorName).join(', ') || t('citation.unknownAuthor')}
              {metadata.year ? ` · ${metadata.year}` : ''}</p>
            <small>{metadata.provider}{metadata.doi ? ` · DOI ${metadata.doi}` : ''}
              {metadata.arxivId ? ` · arXiv ${metadata.arxivId}` : ''}</small>
            {metadata.url ? <a href={metadata.url} target="_blank" rel="noreferrer">
              {t('citation.openRecord')}<IconExternalLink size={12} />
            </a> : null}
          </div> : null}
          {metadata ? <div className="citationImportFields">
            <label><span>{t('citation.key')}</span><input value={key} disabled={Boolean(busy)}
              onChange={(event) => { setKey(event.currentTarget.value); setResult(null) }} /></label>
            <label><span>{t('citation.bibFile')}</span><input list="citation-bib-files" value={target}
              disabled={Boolean(busy)} onChange={(event) => { setTarget(event.currentTarget.value); setResult(null) }} />
              <datalist id="citation-bib-files">{bibliographyPaths.map((path) => <option key={path} value={path} />)}</datalist></label>
            <button className="citationPrimary" type="button" disabled={Boolean(busy)} onClick={() => void add()}>
              {busy === 'add' ? t('citation.adding') : t('citation.addToLibrary')}
            </button>
            <small>{t('citation.dedupeHint', { count: bibliographyPaths.length })}</small>
          </div> : null}
          {result ? <ImportReceipt result={result} busy={Boolean(busy)} t={t} onInsert={onInsert}
            onCopy={onCopy} /> : null}
        </section>
        <section className="citationCheck">
          <h3>{t('citation.check')}</h3>
          <p>{t('citation.checkHint')}</p>
          <button type="button" disabled={Boolean(busy)} onClick={() => void check()}>
            {busy === 'check' ? t('citation.checking') : t('citation.runCheck')}
          </button>
          {diagnostics ? diagnostics.length === 0
            ? <p className="citationCheckClean" role="status"><IconCheck size={15} />{t('citation.checkClean')}</p>
            : <div className="citationDiagnostics" role="status"><strong><IconAlertTriangle size={15} />
              {t('citation.checkIssues', { count: diagnostics.length })}</strong><ol>
                {diagnostics.map((diagnostic, index) => <li key={`${diagnostic.message}:${index}`}>
                  <button type="button" disabled={!diagnostic.range} onClick={() => diagnostic.range && onNavigate(
                    diagnostic.range.filePath,
                    diagnostic.range.start.offset,
                    diagnostic.range.end.offset
                  )}><span>{diagnostic.message}</span>{diagnostic.range ? <small>
                    {displayDiagnosticLocation(workspace, diagnostic)}</small> : null}</button>
                  {diagnostic.hints?.map((hint) => <p key={hint}>{hint}</p>)}
                </li>)}</ol>{diagnosticsTruncated ? <small>{t('citation.checkTruncated')}</small> : null}</div>
            : null}
        </section>
      </div>
      {issue ? <p className="citationManagerError" role="alert">{issue}</p> : null}
      <footer><button type="button" disabled={closeLocked} onClick={onClose}>{t('common.close')}</button></footer>
    </section>
  </div>, document.body)
}

function ImportReceipt({ result, busy, t, onInsert, onCopy }: {
  result: CitationImportResult
  busy: boolean
  t: ReturnType<typeof useI18n>['t']
  onInsert(entry: BibliographyEntry): Promise<void>
  onCopy(value: string): void
}) {
  return <div className="citationImportReceipt" data-kind={result.kind} role="status">
    <strong><IconCheck size={15} />{result.kind === 'duplicate'
      ? t('citation.duplicateFound', { key: result.entry.key })
      : t('citation.added', { key: result.entry.key })}</strong>
    <p>{result.kind === 'duplicate'
      ? t(`citation.duplicate.${result.duplicateReason!}`)
      : result.saved ? t('citation.savedTo', { path: result.path }) : t('citation.addedUnsaved', { path: result.path })}</p>
    {!result.active && result.declaration ? <div className="citationDeclaration">
      <p>{t('citation.declarationHint')}</p><code>{result.declaration}</code>
      <button type="button" onClick={() => onCopy(result.declaration!)}>{t('citation.copyDeclaration')}</button>
    </div> : null}
    {result.activationUnavailable ? <p>{t('citation.activationUnavailable')}</p> : null}
    {result.active ? <button type="button" disabled={busy}
      onClick={() => void onInsert(result.entry)}>{t('citation.insertNow')}</button> : null}
  </div>
}

function authorName(author: CitationMetadata['authors'][number]): string {
  return author.literal ?? [author.given, author.family].filter(Boolean).join(' ')
}

function displayDiagnosticLocation(workspace: WorkspaceState, diagnostic: WorkspaceDiagnostic): string {
  if (!diagnostic.range) return ''
  const path = createWorkspacePathRelative({ rootPath: workspace.rootPath, path: diagnostic.range.filePath }) ??
    diagnostic.range.filePath
  return `${path}:${diagnostic.range.start.line + 1}:${diagnostic.range.start.column + 1}`
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function citationImportErrorMessage(
  error: unknown,
  t: ReturnType<typeof useI18n>['t']
): string {
  if (!(error instanceof CitationImportFailure)) return errorMessage(error)
  if (error.code === 'too-many-files') return t('citation.tooManyBibFiles')
  if (error.code === 'library-too-large') return t('citation.libraryTooLarge')
  if (error.code === 'workspace-changed') return t('citation.workspaceChanged')
  if (error.code === 'key-exists') return t('citation.keyExists', { key: error.detail ?? '' })
  return t('citation.parserRejected')
}
