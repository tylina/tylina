import { useEffect, useMemo, useRef, useState } from 'react'
import type { JSX } from 'react'
import { IconCode, IconCopy, IconSearch, IconTypography, IconX } from '@tabler/icons-react'
import type { WorkspaceState } from '@tylina/document-intelligence'

import type { SourceEditorLanguageServiceSession } from '../source-editor/language-service/session'
import type { SourceEditorDocument } from '../source-editor/model'
import {
  createTypstFontStyleSetting,
  filterFontFamilies,
  normalizeFontResource,
  type FontFamily
} from './model'
import { useI18n } from '../app/locale'

export function FontBrowserModal({
  isOpen,
  session,
  workspace,
  document,
  onClose,
  onCopy
}: {
  isOpen: boolean
  session: SourceEditorLanguageServiceSession | null
  workspace: WorkspaceState
  document: SourceEditorDocument
  onClose: () => void
  onCopy: (text: string) => void
}): JSX.Element | null {
  const { t } = useI18n()
  const [families, setFamilies] = useState<FontFamily[]>([])
  const [selectedName, setSelectedName] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'failed'>('idle')
  const [error, setError] = useState('')
  const [copyNotice, setCopyNotice] = useState<string | null>(null)
  const copyNoticeTimeoutRef = useRef<number | null>(null)

  useEffect(() => () => {
    if (copyNoticeTimeoutRef.current !== null) {
      window.clearTimeout(copyNoticeTimeoutRef.current)
    }
  }, [])

  useEffect(() => {
    if (!isOpen) {
      setCopyNotice(null)
    }
  }, [isOpen])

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
  }, [isOpen, session, workspace.rootPath, document.uri])

  const filteredFamilies = useMemo(
    () => filterFontFamilies(families, query),
    [families, query]
  )
  const selectedFamily = families.find((family) => family.name === selectedName) ?? null

  const copyFontValue = (value: string, notice: string): void => {
    onCopy(value)
    if (copyNoticeTimeoutRef.current !== null) {
      window.clearTimeout(copyNoticeTimeoutRef.current)
    }
    setCopyNotice(notice)
    copyNoticeTimeoutRef.current = window.setTimeout(() => {
      copyNoticeTimeoutRef.current = null
      setCopyNotice(null)
    }, 1800)
  }

  if (!isOpen) return null

  return (
    <div className="editorToolOverlay" role="presentation" onMouseDown={onClose}>
      <section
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
                  <span style={{ fontFamily: JSON.stringify(family.name) }}>{family.name}</span>
                  <small>{family.variants.length || 1}</small>
                </button>
              ))}
            </div>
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
                  </div>
                </div>
                <p className="fontBrowserSample" style={{ fontFamily: JSON.stringify(selectedFamily.name) }}>
                  Typography 字体排版 0123456789
                </p>
                <div className="fontBrowserVariants">
                  {selectedFamily.variants.map((variant, index) => (
                    <div key={`${variant.name}-${variant.style}-${index}`}>
                      <strong>{variant.style}</strong>
                      <span>{variant.weight ? `Weight ${variant.weight}` : variant.name}</span>
                    </div>
                  ))}
                </div>
                {copyNotice ? (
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
