import {
  useEffect,
  useRef,
  useState,
  type JSX,
  type KeyboardEvent,
  type PointerEvent
} from 'react'
import IconChevronDown from '@tabler/icons-react/dist/esm/icons/IconChevronDown.mjs'
import IconChevronUp from '@tabler/icons-react/dist/esm/icons/IconChevronUp.mjs'
import IconDeviceFloppy from '@tabler/icons-react/dist/esm/icons/IconDeviceFloppy.mjs'
import IconNotes from '@tabler/icons-react/dist/esm/icons/IconNotes.mjs'
import IconPlus from '@tabler/icons-react/dist/esm/icons/IconPlus.mjs'
import IconX from '@tabler/icons-react/dist/esm/icons/IconX.mjs'

import { useI18n } from '../app/locale'
import type { SlidesWorkspaceModel } from './slides-workspace'

interface NoteResizeGesture {
  pointerId: number
  startY: number
  startHeight: number
}

interface SpeakerNoteDraft {
  source: string
  savedSource: string
  creating: boolean
}

export function SlidesSpeakerNotes({
  model
}: {
  model: SlidesWorkspaceModel
}): JSX.Element | null {
  const { t } = useI18n()
  const currentPage = model.navigation.currentPage
  const page = model.inspection?.pages.find(
    (candidate) => candidate.pageIndex === currentPage?.pageIndex
  )
  const logicalSlide = page
    ? model.inspection?.logicalSlides[page.logicalSlideIndex]
    : undefined
  const supported = model.inspection?.supportsSpeakerNotes === true
  const hasNote = page?.speakerNote !== undefined
  const noteSource = page?.speakerNoteSource ?? ''
  const canEditExisting = Boolean(page?.speakerNoteRange && page.speakerNoteSource !== undefined)
  const canCreate = Boolean(!hasNote && logicalSlide?.range && model.actions)
  const draftKey = speakerNoteDraftKey(page?.speakerNoteRange ?? logicalSlide?.range, hasNote)
  const [expanded, setExpanded] = useState(hasNote)
  const [creating, setCreating] = useState(false)
  const [draft, setDraft] = useState(noteSource)
  const [savedSource, setSavedSource] = useState(noteSource)
  const [saving, setSaving] = useState(false)
  const [height, setHeight] = useState(142)
  const resizeRef = useRef<NoteResizeGesture | null>(null)
  const draftsRef = useRef(new Map<string, SpeakerNoteDraft>())
  const activeDraftKeyRef = useRef(draftKey)
  activeDraftKeyRef.current = draftKey

  useEffect(() => {
    const retained = draftKey ? draftsRef.current.get(draftKey) : undefined
    if (retained && retained.savedSource === noteSource) {
      setExpanded(true)
      setCreating(retained.creating)
      setDraft(retained.source)
      setSavedSource(retained.savedSource)
    } else {
      if (draftKey) draftsRef.current.delete(draftKey)
      setExpanded(hasNote)
      setCreating(false)
      setDraft(noteSource)
      setSavedSource(noteSource)
    }
    setSaving(false)
  }, [draftKey, hasNote, noteSource, page?.pageIndex])

  if (!supported || !page) return null
  const editable = creating || canEditExisting
  const dirty = editable && draft !== savedSource
  const cancelDraft = (): void => {
    if (draftKey) draftsRef.current.delete(draftKey)
    setDraft(savedSource)
    if (creating && !hasNote) {
      setCreating(false)
      setExpanded(false)
    }
  }
  const saveDraft = async (): Promise<void> => {
    if (!model.actions || model.busy || saving || !editable || !dirty) return
    const savedDraftKey = draftKey
    const savedDraft = draft
    setSaving(true)
    const applied = await model.actions.setSpeakerNote(page.pageIndex, savedDraft)
    if (applied && savedDraftKey) draftsRef.current.delete(savedDraftKey)
    if (activeDraftKeyRef.current !== savedDraftKey) return
    setSaving(false)
    if (applied) {
      setSavedSource(savedDraft)
      setCreating(false)
    }
  }
  const handleEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Escape') {
      event.preventDefault()
      cancelDraft()
      return
    }
    if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
      event.preventDefault()
      void saveDraft()
    }
  }
  const handleResizeStart = (event: PointerEvent<HTMLDivElement>): void => {
    resizeRef.current = {
      pointerId: event.pointerId,
      startY: event.clientY,
      startHeight: height
    }
    event.currentTarget.setPointerCapture(event.pointerId)
  }
  const handleResizeMove = (event: PointerEvent<HTMLDivElement>): void => {
    const gesture = resizeRef.current
    if (!gesture || gesture.pointerId !== event.pointerId) return
    setHeight(clampSpeakerNoteHeight(gesture.startHeight + gesture.startY - event.clientY))
  }
  const finishResize = (event: PointerEvent<HTMLDivElement>): void => {
    if (resizeRef.current?.pointerId !== event.pointerId) return
    resizeRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }
  const handleResizeKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    let nextHeight: number | null = null
    const step = event.shiftKey ? 24 : 8
    if (event.key === 'ArrowUp') nextHeight = height + step
    if (event.key === 'ArrowDown') nextHeight = height - step
    if (event.key === 'Home') nextHeight = 104
    if (event.key === 'End') nextHeight = window.innerHeight * 0.42
    if (nextHeight === null) return
    event.preventDefault()
    setHeight(clampSpeakerNoteHeight(nextHeight))
  }

  return (
    <section
      className="slidesSpeakerNotes"
      data-expanded={expanded ? 'true' : 'false'}
      data-testid="slides-speaker-notes"
      style={expanded ? { height } : undefined}
    >
      {expanded ? (
        <div
          aria-label={t('slides.notes.resize')}
          aria-orientation="horizontal"
          aria-valuemax={Math.round(window.innerHeight * 0.42)}
          aria-valuemin={104}
          aria-valuenow={Math.round(height)}
          className="slidesSpeakerNotesResizeHandle"
          onKeyDown={handleResizeKeyDown}
          onPointerCancel={finishResize}
          onPointerDown={handleResizeStart}
          onPointerMove={handleResizeMove}
          onPointerUp={finishResize}
          role="separator"
          tabIndex={0}
        />
      ) : null}
      <header className="slidesSpeakerNotesHeader">
        <span className="slidesSpeakerNotesTitle">
          <IconNotes aria-hidden="true" size={15} stroke={1.8} />
          {t('slides.notes.title')}
        </span>
        <span className="slidesSpeakerNotesActions">
          {!hasNote && !creating ? (
            <button
              disabled={!canCreate || model.busy}
              onClick={() => {
                setCreating(true)
                setExpanded(true)
                setDraft('')
                setSavedSource('')
                if (draftKey) {
                  draftsRef.current.set(draftKey, {
                    source: '',
                    savedSource: '',
                    creating: true
                  })
                }
              }}
              type="button"
            >
              <IconPlus aria-hidden="true" size={14} stroke={1.9} />
              {t('slides.notes.add')}
            </button>
          ) : null}
          {hasNote || creating ? (
            <button
              aria-label={expanded ? t('slides.notes.hide') : t('slides.notes.show')}
              onClick={() => setExpanded((value) => !value)}
              title={expanded ? t('slides.notes.hide') : t('slides.notes.show')}
              type="button"
            >
              {expanded
                ? <IconChevronDown aria-hidden="true" size={15} stroke={1.8} />
                : <IconChevronUp aria-hidden="true" size={15} stroke={1.8} />}
            </button>
          ) : null}
        </span>
      </header>
      {expanded ? (
        <div className="slidesSpeakerNotesBody">
          {editable ? (
            <textarea
              aria-label={t('slides.notes.editor')}
              autoFocus={creating}
              onChange={(event) => {
                const source = event.currentTarget.value
                setDraft(source)
                if (draftKey) {
                  draftsRef.current.set(draftKey, { source, savedSource, creating })
                }
              }}
              onKeyDown={handleEditorKeyDown}
              placeholder={t('slides.notes.placeholder')}
              readOnly={model.busy}
              spellCheck
              value={draft}
            />
          ) : (
            <p className="slidesSpeakerNotesReadOnly">{page.speakerNote}</p>
          )}
          {editable && dirty ? (
            <div className="slidesSpeakerNotesCommitBar">
              <span>{t('slides.notes.shortcut')}</span>
              <button onClick={cancelDraft} type="button">
                <IconX aria-hidden="true" size={14} stroke={1.8} />
                {t('common.cancel')}
              </button>
              <button
                disabled={saving || model.busy}
                onClick={() => void saveDraft()}
                type="button"
              >
                <IconDeviceFloppy aria-hidden="true" size={14} stroke={1.8} />
                {saving ? t('slides.notes.saving') : t('common.save')}
              </button>
            </div>
          ) : null}
          {!editable && hasNote ? (
            <p className="slidesSpeakerNotesHint">{t('slides.notes.readOnly')}</p>
          ) : null}
          {model.issue ? <p className="slidesSpeakerNotesIssue">{model.issue}</p> : null}
        </div>
      ) : null}
    </section>
  )
}

function speakerNoteDraftKey(
  range: { filePath: string; start: { offset: number }; end: { offset: number } } | undefined,
  hasNote: boolean
): string | null {
  if (!range) return null
  return `${hasNote ? 'note' : 'slide'}\u0000${range.filePath}\u0000` +
    `${range.start.offset}\u0000${range.end.offset}`
}

function clampSpeakerNoteHeight(height: number): number {
  return Math.max(104, Math.min(window.innerHeight * 0.42, height))
}
