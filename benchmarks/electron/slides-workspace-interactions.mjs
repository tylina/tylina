import { evaluateCdp, waitForCdpValue } from './cdp-client.mjs'
import { dispatchKey } from './source-interactions.mjs'

export async function verifySlidesWorkspace(
  client,
  { fixtureId, fixtureSource, pageCount }
) {
  const initial = await waitForCdpValue(
    client,
    `(() => {
      const surface = document.querySelector('.documentSurface')
      const sidebar = document.querySelector('[data-testid="slides-sidebar"]')
      const outline = document.querySelector(
        '.workspaceSidebarToolContent[data-tool="outline"][data-slides-mode="true"]'
      )
      const primarySidebarView = document.querySelector(
        '.workspaceSidebarBody'
      )?.dataset.sidebarView
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )]
      const currentPageIndex = surface?.dataset.slidesPageIndex
      const active = thumbnails.find(
        (thumbnail) => thumbnail.getAttribute('aria-current') === 'page'
      )
      if (
        !(sidebar instanceof HTMLElement) ||
        !(outline instanceof HTMLElement) ||
        !outline.contains(sidebar) ||
        !['workspaces', 'files'].includes(primarySidebarView) ||
        thumbnails.length !== ${pageCount} ||
        !currentPageIndex ||
        active?.dataset.pageIndex !== currentPageIndex
      ) return null
      return {
        currentPageIndex,
        pageIndices: thumbnails.map((thumbnail) => thumbnail.dataset.pageIndex)
      }
    })()`,
    {
      timeoutMs: 5_000,
      description: 'Slides thumbnail workspace to match the active page'
    }
  )

  await waitForCdpValue(
    client,
    `(() => {
      const sidebar = document.querySelector('[data-testid="slides-sidebar"]')
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      const image = active?.querySelector('.slidesSidebarPageFrame img')
      const addSlot = document.querySelector(
        '.slidesSidebarList > .slidesSidebarAddSlot:last-child'
      )
      if (sidebar?.getAttribute('data-thumbnail-error')) {
        throw new Error(
          'Slides thumbnail failed: ' + sidebar.getAttribute('data-thumbnail-error')
        )
      }
      return sidebar?.getAttribute('data-thumbnail-ready') === 'true' &&
        image instanceof HTMLImageElement && image.src.length > 0 &&
        addSlot instanceof HTMLElement
    })()`,
    { timeoutMs: 10_000, description: 'published per-page thumbnail and end add slot' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const image = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"] .slidesSidebarPageFrame img'
      )
      return image instanceof HTMLImageElement && image.complete &&
        image.naturalWidth > 0 && image.naturalHeight > 0
    })()`,
    { timeoutMs: 10_000, description: 'decoded per-page thumbnail pixels' }
  )

  if (fixtureId === 'touying') {
    await waitForCdpValue(
      client,
      `(() => {
        const notes = document.querySelector(
          '[data-testid="slides-speaker-notes"]'
        )
        const add = document.querySelector('.slidesSidebarAdd')
        const addNote = document.querySelector(
          '.slidesModeControls [data-action="add-speaker-note"]'
        )
        const toggleNotes = document.querySelector(
          '.slidesModeControls [data-action="toggle-speaker-notes"]'
        )
        return notes === null &&
          add instanceof HTMLButtonElement && !add.disabled &&
          addNote instanceof HTMLButtonElement && !addNote.disabled &&
          toggleNotes instanceof HTMLButtonElement &&
          toggleNotes.getAttribute('aria-pressed') === 'true'
      })()`,
      {
        timeoutMs: 10_000,
        description: 'Touying slide and bottom speaker-note actions to become available'
      }
    )
  }

  await verifyFilmstripViewRestart(client)

  const targetPageIndex = initial.pageIndices.find(
    (pageIndex) => pageIndex !== initial.currentPageIndex
  )
  const filmstripKeyboardOwnership = targetPageIndex
    ? await verifyFilmstripKeyboardOwnership(client, targetPageIndex)
    : false
  if (targetPageIndex) {
    await activateSlidePage(client, targetPageIndex, 'thumbnail click to switch the main slide')
    await activateSlidePage(
      client,
      initial.currentPageIndex,
      'thumbnail click to restore the active slide'
    )
  }
  const sharedSpeakerNotePages = await verifySharedSpeakerNoteAcrossSubslides(
    client,
    initial.currentPageIndex
  )
  const dividedSlideEntry = fixtureSource?.includes('== Prime numbers')
    ? await verifyTouyingDividedSlideEntry(client, fixtureSource)
    : false
  return {
    slidesModeDividedSlideEntry: dividedSlideEntry,
    slidesFilmstripKeyboardOwnership: filmstripKeyboardOwnership,
    slidesFilmstripViewRestart: true,
    slidesModeSharedSpeakerNotePages: sharedSpeakerNotePages
  }
}

async function verifyFilmstripKeyboardOwnership(client, targetPageIndex) {
  const target = await evaluateCdp(client, `(() => {
    const thumbnails = [...document.querySelectorAll(
      '.slidesSidebarThumbnail[data-page-index]'
    )]
    const thumbnail = thumbnails.find(
      (candidate) => candidate.dataset.pageIndex === ${JSON.stringify(targetPageIndex)}
    )
    if (!(thumbnail instanceof HTMLButtonElement)) {
      throw new Error('Missing Slides thumbnail for keyboard ownership check')
    }
    const ordinal = thumbnails.indexOf(thumbnail)
    const direction = ordinal < thumbnails.length - 1 ? 1 : -1
    const adjacent = thumbnails[ordinal + direction]
    if (!(adjacent instanceof HTMLButtonElement)) return null
    thumbnail.focus({ preventScroll: true })
    thumbnail.click()
    return {
      adjacentPageIndex: adjacent.dataset.pageIndex,
      direction
    }
  })()`)
  if (!target) return false

  await waitForCdpValue(
    client,
    `(() => {
      const active = document.activeElement
      return active instanceof HTMLButtonElement &&
        active.matches('.slidesSidebarThumbnail[data-page-index="${targetPageIndex}"]') &&
        document.querySelector('.documentSurface')?.dataset.slidesPageIndex ===
          ${JSON.stringify(targetPageIndex)}
    })()`,
    {
      timeoutMs: 3_000,
      description: 'Slides thumbnail activation without immediate focus transfer'
    }
  )
  await evaluateCdp(client, `new Promise((resolve) => {
    let remaining = 8
    const settle = () => {
      remaining -= 1
      if (remaining <= 0) resolve(true)
      else requestAnimationFrame(settle)
    }
    requestAnimationFrame(settle)
  })`)
  const settled = await evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    const active = document.activeElement
    const range = detail?.selectedSourceRange
    return active instanceof HTMLButtonElement &&
      active.matches('.slidesSidebarThumbnail[data-page-index="${targetPageIndex}"]') &&
      detail?.activeEditingSurface === 'document' &&
      range?.start.offset === range?.end.offset
  })()`)
  if (!settled) {
    throw new Error('Slides entry caret took keyboard focus from the filmstrip')
  }

  const key = target.direction > 0 ? 'ArrowDown' : 'ArrowUp'
  await dispatchKey(client, {
    key,
    code: key,
    windowsVirtualKeyCode: target.direction > 0 ? 40 : 38
  })
  await waitForCdpValue(
    client,
    `(() => {
      const active = document.activeElement
      return active instanceof HTMLButtonElement &&
        active.matches(
          '.slidesSidebarThumbnail[data-page-index="${target.adjacentPageIndex}"]'
        ) &&
        active.getAttribute('aria-current') === 'page' &&
        document.querySelector('.documentSurface')?.dataset.slidesPageIndex ===
          ${JSON.stringify(target.adjacentPageIndex)}
    })()`,
    {
      timeoutMs: 5_000,
      description: 'focused Slides filmstrip Arrow navigation'
    }
  )
  return true
}

async function verifyTouyingDividedSlideEntry(client, source) {
  const headingOffset = source.indexOf('== Prime numbers')
  const visibleText = 'There are infinitely many primes.'
  const visibleTextOffset = source.indexOf(visibleText, headingOffset)
  const dividerOffset = source.indexOf('#pagebreak(weak: true)', visibleTextOffset)
  if (headingOffset < 0 || visibleTextOffset < 0 || dividerOffset < 0) return false
  const expectedCaretOffset = visibleTextOffset + visibleText.length

  const target = await evaluateCdp(client, `(() => {
    const thumbnail = [...document.querySelectorAll(
      '.slidesSidebarThumbnail[data-page-index]'
    )].find((candidate) =>
      candidate.querySelector('.slidesSidebarThumbnailTitle')
        ?.textContent?.trim() === 'Prime numbers'
    )
    if (!(thumbnail instanceof HTMLButtonElement)) {
      throw new Error('Missing Prime numbers Slides thumbnail')
    }
    thumbnail.click()
    return {
      pageIndex: thumbnail.dataset.pageIndex,
      pageCount: document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      ).length
    }
  })()`)

  return await waitForCdpValue(
    client,
    `(() => {
      const detail = window.__tylinaBenchmark.events.at(-1)?.detail
      const range = detail?.selectedSourceRange
      const stableWorkspace =
        document.querySelector('.documentSurface')?.dataset.slidesMode === 'true' &&
        document.querySelector('.documentSurface')?.dataset.slidesPageIndex ===
          ${JSON.stringify(target.pageIndex)} &&
        document.querySelectorAll(
          '.slidesSidebarThumbnail[data-page-index]'
        ).length === ${target.pageCount} &&
        !document.querySelector('[data-testid="source-lens"]') &&
        !document.querySelector('.sourcePaneShell') &&
        detail?.activeEditingSurface === 'document' &&
        detail.compileError === null
      if (!stableWorkspace) return null
      const exactBodyCaret =
        range?.start.offset === ${expectedCaretOffset} &&
        range?.end.offset === ${expectedCaretOffset} &&
        range.start.offset > ${headingOffset} &&
        range.end.offset < ${dividerOffset}
      if (exactBodyCaret) return true
      return range === null && detail.compileStatus === 'success'
        ? true
        : null
    })()`,
    {
      timeoutMs: 5_000,
      description: 'Touying divided slide to retain its page without unsafe caret'
    }
  )
}

export async function verifyDocumentFilmstripNavigation(client, { pageCount }) {
  if (pageCount < 3) return { documentFilmstripNavigation: false }
  const initial = await evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    return {
      sourceRevision: detail?.sourceRevision ?? null,
      selectedSourceRange: detail?.selectedSourceRange ?? null
    }
  })()`)
  await evaluateCdp(client, `(() => {
    const openOutline = document.querySelector(
      '.workspaceSidebarToolDock button:first-child'
    )
    if (!(openOutline instanceof HTMLButtonElement)) {
      throw new Error('Missing Document Outline tool button')
    }
    if (!document.querySelector('.workspaceSidebarToolContent[data-tool="outline"]')) {
      openOutline.click()
    }
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector(
      '.workspaceSidebarToolHeaderActions button[data-action="toggle-outline-view"]' +
      '[data-outline-view="outline"]'
    ) instanceof HTMLButtonElement`,
    { timeoutMs: 3_000, description: 'Document Outline thumbnail switch' }
  )
  await evaluateCdp(client, `document.querySelector(
    '.workspaceSidebarToolHeaderActions button[data-action="toggle-outline-view"]' +
    '[data-outline-view="outline"]'
  ).click()`)
  const targetPageIndex = await waitForCdpValue(
    client,
    `(() => {
      const thumbnails = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )]
      if (thumbnails.length !== ${pageCount}) return null
      const target = thumbnails[Math.floor(thumbnails.length / 2)]
      const image = target?.querySelector('.slidesSidebarPageFrame img')
      if (!(target instanceof HTMLButtonElement)) return null
      if (!(image instanceof HTMLImageElement) || !image.complete ||
        image.naturalWidth <= 0 || image.naturalHeight <= 0) {
        target.scrollIntoView({ block: 'center' })
        return null
      }
      target.click()
      return target.dataset.pageIndex
    })()`,
    { timeoutMs: 10_000, description: 'decoded Document filmstrip thumbnail' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const surface = document.querySelector('.documentSurface')
      const page = document.querySelector(
        '.typstPage[data-page-index="${targetPageIndex}"]'
      )
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      if (!(surface instanceof HTMLElement) || !(page instanceof HTMLElement)) return false
      const surfaceBounds = surface.getBoundingClientRect()
      const pageBounds = page.getBoundingClientRect()
      const centerDelta = Math.abs(
        (surfaceBounds.top + surfaceBounds.bottom) / 2 -
        (pageBounds.top + pageBounds.bottom) / 2
      )
      return active?.getAttribute('data-page-index') === '${targetPageIndex}' &&
        centerDelta <= 40
    })()`,
    { timeoutMs: 3_000, description: 'Document filmstrip page-centered navigation' }
  )
  await waitForCdpValue(
    client,
    `(() => {
      const list = document.querySelector('.slidesSidebarList')
      if (!(list instanceof HTMLElement)) return false
      const listBounds = list.getBoundingClientRect()
      const visible = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )].filter((thumbnail) => {
        const bounds = thumbnail.getBoundingClientRect()
        return bounds.bottom > listBounds.top && bounds.top < listBounds.bottom
      })
      return visible.length > 0 && visible.every((thumbnail) => {
        const image = thumbnail.querySelector('.slidesSidebarPageFrame img')
        return image instanceof HTMLImageElement && image.complete &&
          image.naturalWidth > 0 && image.naturalHeight > 0
      })
    })()`,
    {
      timeoutMs: 10_000,
      description: 'all visible Document filmstrip thumbnails to decode'
    }
  )
  const finalState = await evaluateCdp(client, `(() => {
    const detail = window.__tylinaBenchmark.events.at(-1)?.detail
    return {
      sourceRevision: detail?.sourceRevision ?? null,
      selectedSourceRange: detail?.selectedSourceRange ?? null
    }
  })()`)
  if (JSON.stringify(finalState) !== JSON.stringify(initial)) {
    throw new Error(
      `Document filmstrip navigation changed source state: ` +
      `${JSON.stringify({ initial, finalState })}`
    )
  }
  return { documentFilmstripNavigation: true }
}

async function verifyFilmstripViewRestart(client) {
  await evaluateCdp(client, `(() => {
    const button = document.querySelector(
      '.workspaceSidebarToolHeaderActions button[data-action="toggle-outline-view"]' +
      '[data-outline-view="thumbnails"]'
    )
    if (!(button instanceof HTMLButtonElement)) {
      throw new Error('Missing filmstrip-to-outline switch')
    }
    button.click()
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('[data-testid="slides-sidebar"]') === null &&
      document.querySelector(
        '.workspaceSidebarToolHeaderActions button[data-action="toggle-outline-view"]' +
        '[data-outline-view="outline"]'
      ) instanceof HTMLButtonElement`,
    { timeoutMs: 3_000, description: 'Slides Outline view after filmstrip' }
  )
  await evaluateCdp(client, `document.querySelector(
    '.workspaceSidebarToolHeaderActions button[data-action="toggle-outline-view"]' +
    '[data-outline-view="outline"]'
  ).click()`)
  await waitForCdpValue(
    client,
    `(() => {
      const sidebar = document.querySelector('[data-testid="slides-sidebar"]')
      const list = document.querySelector('.slidesSidebarList')
      const active = document.querySelector(
        '.slidesSidebarThumbnail[aria-current="page"]'
      )
      if (
        !(sidebar instanceof HTMLElement) || !(list instanceof HTMLElement) ||
        !(active instanceof HTMLButtonElement) ||
        sidebar.getAttribute('data-thumbnail-error')
      ) return false
      const listBounds = list.getBoundingClientRect()
      const visible = [...document.querySelectorAll(
        '.slidesSidebarThumbnail[data-page-index]'
      )].filter((thumbnail) => {
        const bounds = thumbnail.getBoundingClientRect()
        return bounds.bottom > listBounds.top && bounds.top < listBounds.bottom
      })
      return visible.length > 0 && visible.includes(active) &&
        visible.every((thumbnail) => {
          const image = thumbnail.querySelector('.slidesSidebarPageFrame img')
          return image instanceof HTMLImageElement && image.complete &&
            image.naturalWidth > 0 && image.naturalHeight > 0
        })
    })()`,
    {
      timeoutMs: 10_000,
      description: 'all visible filmstrip thumbnails after Outline view restart'
    }
  )
}

async function verifySharedSpeakerNoteAcrossSubslides(client, restorePageIndex) {
  const noteGroup = await evaluateCdp(client, `(() => {
    const thumbnails = [...document.querySelectorAll(
      '.slidesSidebarThumbnail[data-page-index][data-logical-slide-index]'
    )]
    const logicalIndices = [...new Set(thumbnails.map((thumbnail) =>
      thumbnail.dataset.logicalSlideIndex
    ))]
    for (const logicalSlideIndex of logicalIndices) {
      const group = thumbnails.filter((thumbnail) =>
        thumbnail.dataset.logicalSlideIndex === logicalSlideIndex
      )
      const animated = group.some((thumbnail) =>
        Number(thumbnail.dataset.overlayCount) > 1
      )
      const noted = group.filter((thumbnail) =>
        thumbnail.querySelector('.slidesSidebarNotesBadge')
      )
      if (!animated || noted.length === 0) continue
      if (noted.length !== group.length) {
        throw new Error(
          'Speaker note was not projected to every physical page in its animated slide'
        )
      }
      return group.map((thumbnail) => thumbnail.dataset.pageIndex)
    }
    return null
  })()`)
  if (!noteGroup) return 0

  let expectedNote = null
  for (const pageIndex of noteGroup) {
    await activateSlidePage(
      client,
      pageIndex,
      `speaker note subslide ${pageIndex} to become active`
    )
    const note = await waitForCdpValue(
      client,
      `(() => {
        const panel = document.querySelector('[data-testid="slides-speaker-notes"]')
        const editor = panel?.querySelector('textarea')
        const readOnly = panel?.querySelector('.slidesSpeakerNotesReadOnly')
        if (editor instanceof HTMLTextAreaElement) {
          return { kind: 'editable', text: editor.value.trim() }
        }
        if (readOnly instanceof HTMLElement) {
          return { kind: 'read-only', text: readOnly.textContent?.trim() ?? '' }
        }
        return null
      })()`,
      { timeoutMs: 3_000, description: 'shared speaker note to be visible' }
    )
    if (!note.text) throw new Error('Animated slide exposed an empty speaker note')
    expectedNote ??= note
    if (note.kind !== expectedNote.kind || note.text !== expectedNote.text) {
      throw new Error('Subslides did not expose the same speaker note owner')
    }
  }
  await activateSlidePage(client, restorePageIndex, 'restore page after speaker-note check')
  return noteGroup.length
}

async function activateSlidePage(client, pageIndex, description) {
  await evaluateCdp(client, `(() => {
    const target = document.querySelector(
      '.slidesSidebarThumbnail[data-page-index="${pageIndex}"]'
    )
    if (!(target instanceof HTMLButtonElement)) {
      throw new Error('Missing Slides thumbnail for page ${pageIndex}')
    }
    target.click()
  })()`)
  await waitForCdpValue(
    client,
    `document.querySelector('.documentSurface')?.dataset.slidesPageIndex === ` +
      `${JSON.stringify(pageIndex)}`,
    { timeoutMs: 3_000, description }
  )
}
