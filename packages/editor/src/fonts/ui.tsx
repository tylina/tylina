import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconCopy from '@tabler/icons-react/dist/esm/icons/IconCopy.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconSearch from '@tabler/icons-react/dist/esm/icons/IconSearch.mjs'
import IconTypography from '@tabler/icons-react/dist/esm/icons/IconTypography.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument } from '../source-editor/model'
import type { SourceToolState } from '../editor-tools/use-source-tool-transaction'
import {
  createTypstFontStyleSetting,
  filterFontFamilies,
  fontWeightLabel,
  normalizeFontResource,
  type FontFamily
} from './model'
import { useI18n } from '../app/locale'
import { FontSample } from './sample'
import { WorkspaceFontFiles } from './workspace-files'
import { useDialogFocus } from '../app/use-dialog-focus'

export function FontBrowserModal({
  isOpen,
  session,
  workspace,
  document,
  preambleInsertionState,
  successfulPreambleInsertionCount,
  onClose,
  onCopy,
  onInsertPreamble,
  onImportFiles,
  onLocateFile
}: {
  isOpen: boolean
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  preambleInsertionState: SourceToolState
  successfulPreambleInsertionCount: number
  onClose: () => void
  onCopy: (text: string) => void
  onInsertPreamble: (fontName: string) => void
  onImportFiles?: (files: File[]) => Promise<boolean>
  onLocateFile?: (path: string) => void
}): JSX.Element | null {
  const { t } = useI18n()
  const dialogRef = useRef<HTMLElement>(null)
  const closeRef = useRef(onClose)
  closeRef.current = onClose
  const close = useCallback(() => closeRef.current(), [])
  useDialogFocus(isOpen, dialogRef, close)
  const [families, setFamilies] = useState<FontFamily[]>([])
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [error, setError] = useState('')
  const [copyNotice, setCopyNotice] = useState<string | null>(null)
  const copyNoticeTimeoutRef = useRef<number | null>(null)
  const successfulPreambleInsertionCountRef = useRef(
    successfulPreambleInsertionCount
  )

  const showNotice = useCallback((notice: string): void => {
    if (copyNoticeTimeoutRef.current !== null) {
      window.clearTimeout(copyNoticeTimeoutRef.current)
    }
    setCopyNotice(notice)
    copyNoticeTimeoutRef.current = window.setTimeout(() => {
      copyNoticeTimeoutRef.current = null
      setCopyNotice(null)
    }, 1800)
  }, [])

  useEffect(() => () => {
    if (copyNoticeTimeoutRef.current !== null) {
      window.clearTimeout(copyNoticeTimeoutRef.current)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) {
      setCopyNotice(null)
      successfulPreambleInsertionCountRef.current =
        successfulPreambleInsertionCount
      return
    }
    if (
      successfulPreambleInsertionCountRef.current !==
      successfulPreambleInsertionCount
    ) {
      successfulPreambleInsertionCountRef.current =
        successfulPreambleInsertionCount
      showNotice(t('font.insertedPreamble'))
    }
  }, [isOpen, showNotice, successfulPreambleInsertionCount, t])

  useEffect(() => {
    if (!isOpen) {
      return
    }
    if (!session) {
      setStatus('failed')
      setError(t('common.notReady'))
      return
    }
    let cancelled = false
    setStatus('loading')
    setError('')
    void session.executeSyncedCommand({
      workspace,
      document,
      command: 'tinymist.getResources',
      args: ['/fonts']
    }).then((resource) => {
      if (cancelled) return
      const nextFamilies = normalizeFontResource(resource)
      setFamilies(nextFamilies)
      setSelectedName((current) =>
        current && nextFamilies.some((family) => family.name === current)
          ? current
          : nextFamilies[0]?.name ?? null
      )
      setStatus('ready')
    }).catch((loadError: unknown) => {
      if (cancelled) return
      setError(loadError instanceof Error ? loadError.message : 'Fonts are unavailable')
      setStatus('failed')
    })
    return () => {
      cancelled = true
    }
  }, [isOpen, session, workspace.rootPath, workspace.resources, document.uri])

  const filteredFamilies = useMemo(
    () => filterFontFamilies(families, query),
    [families, query]
  )
  const selectedFamily = families.find((family) => family.name === selectedName) ?? null

  const copyFontValue = (value: string, notice: string): void => {
    onCopy(value)
    showNotice(notice)
  }

  if (!isOpen) return null

  return (
    <div className="editorToolOverlay" role="presentation" onMouseDown={onClose}>
      <section
        ref={dialogRef}
        className="editorToolWindow fontBrowser"
        role="dialog"
        aria-modal="true"
        aria-label={t('font.title')}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="editorToolHeader">
          <span><IconTypography size={18} stroke={1.7} aria-hidden="true" /></span>
          <div><h2>{t('font.title')}</h2><p>{t('font.count', { count: families.length })}</p></div>
          <button type="button" aria-label={`${t('common.close')} ${t('font.title')}`} onClick={onClose}>
            <IconX size={17} stroke={1.8} />
          </button>
        </header>
        <div className="fontBrowserBody">
          <aside className="fontBrowserRail">
            <label className="editorToolSearch">
              <IconSearch size={14} stroke={1.8} aria-hidden="true" />
              <input
                value={query}
                placeholder={t('font.search')}
                onChange={(event) => setQuery(event.currentTarget.value)}
              />
            </label>
            <div className="fontBrowserList">
              {status === 'loading' ? <p className="editorToolState">{t('font.loading')}</p> : null}
              {status === 'failed' ? <p className="editorToolState isError">{error}</p> : null}
              {filteredFamilies.map((family) => (
                <button
                  type="button"
                  data-active={family.name === selectedName ? 'true' : 'false'}
                  key={family.name}
                  onClick={() => setSelectedName(family.name)}
                >
                  <span>{family.name}</span>
                  <small>{family.variants.length || 1}</small>
                </button>
              ))}
            </div>
            <WorkspaceFontFiles key={workspace.rootPath} workspace={workspace} onImportFiles={onImportFiles} onLocateFile={onLocateFile} />
          </aside>
          <main className="fontBrowserDetail">
            {selectedFamily ? (
              <>
                <div className="fontBrowserTitle">
                  <div><h3>{selectedFamily.name}</h3><span>{t('font.familyName')}</span></div>
                  <div className="fontBrowserActions">
                    <button
                      type="button"
                      onClick={() => copyFontValue(selectedFamily.name, t('font.copiedName'))}
                    >
                      <IconCopy size={13} stroke={1.8} /> {t('font.copyName')}
                    </button>
                    <button
                      type="button"
                      onClick={() => copyFontValue(
                        createTypstFontStyleSetting(selectedFamily.name),
                        t('font.copiedStyle')
                      )}
                    >
                      <IconCode size={13} stroke={1.8} /> {t('font.copyStyle')}
                    </button>
                    <button
                      className="isPrimary"
                      type="button"
                      disabled={
                        preambleInsertionState.stage === 'planning' ||
                        preambleInsertionState.stage === 'inserting'
                      }
                      onClick={() => onInsertPreamble(selectedFamily.name)}
                    >
                      <IconPlus size={13} stroke={1.8} />
                      {t(
                        preambleInsertionState.stage === 'planning' ||
                        preambleInsertionState.stage === 'inserting'
                          ? 'font.insertingPreamble'
                          : 'font.insertPreamble'
                      )}
                    </button>
                  </div>
                </div>
                <FontSample family={selectedFamily.name} workspace={workspace} />
                <div className="fontBrowserVariants">
                  {selectedFamily.variants.map((variant, index) => (
                    <div key={`${variant.name}-${variant.style}-${index}`}>
                      <strong>{variant.style}</strong>
                      <span title={variant.axes.map((axis) => `${axis.tag}: ${axis.min}–${axis.max}`).join('; ')}>
                        {fontWeightLabel(variant)}
                      </span>
                    </div>
                  ))}
                </div>
                {preambleInsertionState.issue ? (
                  <div
                    className="fontBrowserCopyNotice isError"
                    role="alert"
                  >
                    {fontPreambleIssueLabel(preambleInsertionState, t)}
                  </div>
                ) : copyNotice ? (
                  <div className="fontBrowserCopyNotice" role="status" aria-live="polite">
                    {copyNotice}
                  </div>
                ) : null}
              </>
            ) : <p className="editorToolState">{t('font.select')}</p>}
          </main>
        </div>
      </section>
    </div>
  )
}

function fontPreambleIssueLabel(
  state: SourceToolState,
  t: ReturnType<typeof useI18n>['t']
): string {
  const issue = state.issue
  if (!issue) return ''
  if (issue.code === 'no-target') return t('font.noPreambleTarget')
  if (issue.code === 'finish-lens') return t('font.finishLens')
  if (issue.code === 'stale') return t('font.stalePreamble')
  if (issue.code === 'compile') {
    return t('font.insertPreambleFailed', { error: issue.detail })
  }
  return t('font.insertPreambleFailed', { error: t('common.notReady') })
}
