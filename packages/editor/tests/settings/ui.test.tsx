// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  AppSettingsModal,
  type AppSettingsUpdate,
  type AppSettingsValues
} from '../../src/settings/ui'
import {
  WORKSPACE_AGENT_SKILL_IDS
} from '@tylina/editor-host/workspace-agent-skills'
import type {
  ManagedSkillContentReview,
  ManagedSkillDescriptor,
  ManagedSkillInstallReview,
  ManagedSkillsApi
} from '@tylina/editor-host/managed-skills'
import { MAX_MANAGED_SKILL_ARCHIVE_BYTES } from '@tylina/editor-host/managed-skills'
import { EditorHostProvider } from '../../src/app/editor-host'
import type { EditorHost } from '@tylina/editor-host'
import { createDeferred } from '../test-support/deferred'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean })
  .IS_REACT_ACT_ENVIRONMENT = true

const roots: Array<ReturnType<typeof createRoot>> = []

afterEach(() => {
  act(() => roots.splice(0).forEach((root) => root.unmount()))
  document.body.replaceChildren()
})

describe('AppSettingsModal', () => {
  test('navigates settings and sends typed immediate updates', async () => {
    const { container, onUpdate } = renderSettings()

    expect(text(container)).toContain('Appearance')
    expect(text(container)).toContain('Language')
    expect(text(container)).toContain('Interface text size')
    expect(text(container)).not.toContain('Smooth caret animation')

    await act(async () => {
      findButton(container, 'Editing & Input').click()
    })
    expect(text(container)).toContain('Smooth caret animation')
    expect(text(container)).toContain('Source font family')
    expect(text(container)).toContain('Agent message and prompt size')

    await act(async () => {
      container.querySelector<HTMLButtonElement>('[role="switch"]')?.click()
    })
    expect(onUpdate).toHaveBeenCalledWith({
      id: 'smooth-caret',
      value: false
    })
  })

  test('updates source family and source/Agent text sizes from Editing settings', async () => {
    const { container, onUpdate } = renderSettings({ platform: 'win32' })
    await act(async () => findButton(container, 'Editing & Input').click())

    const family = container.querySelector<HTMLInputElement>(
      'input[aria-label="Source font family"]'
    )
    expect(family?.value).toBe(values.sourceFontFamily)
    await act(async () => {
      setInputValue(family, 'Cascadia Mono, monospace')
    })
    expect(onUpdate).toHaveBeenCalledWith({
      id: 'source-font-family',
      value: 'Cascadia Mono, monospace'
    })

    const sourceSize = container.querySelector<HTMLInputElement>(
      'input[aria-label="Source font size"]'
    )
    expect(sourceSize?.type).toBe('text')
    expect(sourceSize?.inputMode).toBe('numeric')
    await act(async () => setInputValue(sourceSize, '1e1'))
    expect(onUpdate).not.toHaveBeenCalledWith({ id: 'source-font-size', value: 10 })
    await act(async () => setInputValue(sourceSize, '16'))
    expect(onUpdate).toHaveBeenCalledWith({ id: 'source-font-size', value: 16 })
    await act(async () => {
      sourceSize?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    })
    expect(onUpdate).toHaveBeenCalledWith({ id: 'source-font-size', value: 17 })


    const aiSize = container.querySelector<HTMLInputElement>(
      'input[aria-label="Agent message and prompt size"]'
    )
    await act(async () => setInputValue(aiSize, '15'))
    expect(onUpdate).toHaveBeenCalledWith({ id: 'ai-font-size', value: 15 })
  })

  test('configures a terminal font independently and restores its default when cleared', async () => {
    const { container, onUpdate } = renderSettings()
    await act(async () => findButton(container, 'Terminal').click())
    const family = container.querySelector<HTMLInputElement>(
      'input[aria-label="Terminal font family"]'
    )
    expect(family?.value).toBe(values.terminalFontFamily)
    await act(async () => {
      family?.focus()
      setInputValue(family, 'MesloLGS Nerd Font Mono, monospace')
    })
    expect(onUpdate).toHaveBeenCalledWith({
      id: 'terminal-font-family',
      value: 'MesloLGS Nerd Font Mono, monospace'
    })
    await act(async () => {
      setInputValue(family, '')
      family?.blur()
    })
    expect(onUpdate).toHaveBeenLastCalledWith({
      id: 'terminal-font-family',
      value: values.terminalFontFamily
    })
  })

  test.each([
    ['Source font size', 'source-font-size', 14],
    ['Agent message and prompt size', 'ai-font-size', 12]
  ] as const)('keeps %s editable across rapid Windows arrow keys', async (label, id, firstSize) => {
    const first = createDeferred<void>()
    const onUpdate = vi.fn(async (_update: AppSettingsUpdate): Promise<void> => {})
      .mockImplementationOnce(() => first.promise)
    const { container } = renderSettings({ platform: 'win32', onUpdate })
    await act(async () => findButton(container, 'Editing & Input').click())
    const input = container.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
    input.focus()
    const up = () => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    }
    try {
      await act(async () => up())
      expect(input.disabled).toBe(false)
      expect(document.activeElement).toBe(input)
      await act(async () => up())
      expect(onUpdate).toHaveBeenLastCalledWith({ id, value: firstSize + 1 })
    } finally {
      await act(async () => first.resolve())
    }
  })

  test('keeps the final font update error visible and allows retry', async () => {
    const first = createDeferred<void>()
    const onUpdate = vi.fn(async (_update: AppSettingsUpdate): Promise<void> => {})
      .mockImplementationOnce(async () => {
        await first.promise
        throw new Error('superseded save')
      })
    const { container } = renderSettings({ onUpdate })
    await act(async () => findButton(container, 'Terminal').click())
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Terminal font family"]')!
    input.focus()
    await act(async () => setInputValue(input, 'H'))
    await act(async () => setInputValue(input, 'Hack'))
    await act(async () => first.resolve())
    expect(container.querySelector('[role="alert"]')).toBeNull()
    onUpdate.mockRejectedValueOnce(new Error('latest save failed'))
    await act(async () => setInputValue(input, 'Hack Nerd'))
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('latest save failed')
    await act(async () => setInputValue(input, 'Hack Nerd Font'))
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(onUpdate).toHaveBeenLastCalledWith({ id: 'terminal-font-family', value: 'Hack Nerd Font' })
  })

  test('commits a font family after composition and restores an empty source field', async () => {
    const onClose = vi.fn()
    const { container, onUpdate } = renderSettings({ onClose })
    await act(async () => findButton(container, 'Editing & Input').click())
    const input = container.querySelector<HTMLInputElement>('input[aria-label="Source font family"]')!
    input.focus()
    await act(async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      setInputValue(input, 'song')
      input.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, isComposing: true
      }))
    })
    expect(onUpdate).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    await act(async () => {
      setInputValue(input, '宋体')
      input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '宋体' }))
    })
    expect(onUpdate).toHaveBeenCalledExactlyOnceWith({ id: 'source-font-family', value: '宋体' })
    await act(async () => {
      setInputValue(input, '')
      input.blur()
    })
    expect(input.value).toBe(values.sourceFontFamily)
    expect(onUpdate).toHaveBeenCalledOnce()
  })

  test('still locks unrelated controls during an ordinary settings save', async () => {
    const save = createDeferred<void>()
    const { container } = renderSettings({ onUpdate: () => save.promise })
    await act(async () => findButton(container, 'Editing & Input').click())
    const toggle = container.querySelector<HTMLButtonElement>('[role="switch"]')!
    const family = container.querySelector<HTMLInputElement>('input[aria-label="Source font family"]')!
    await act(async () => toggle.click())
    expect(toggle.disabled).toBe(true)
    expect(family.disabled).toBe(true)
    await act(async () => save.resolve())
    expect(family.disabled).toBe(false)
  })

  test('updates interface text scale from the General settings category', async () => {
    const { container, onUpdate } = renderSettings()
    const select = container.querySelector<HTMLSelectElement>(
      'select[aria-label="Interface text size"]'
    )
    expect(select?.value).toBe('1')
    expect([...select!.options].map((option) => option.value)).toEqual([
      '1', '1.1', '1.25', '1.5'
    ])

    await act(async () => setSelectValue(select, '1.25'))
    expect(onUpdate).toHaveBeenCalledWith({ id: 'ui-scale', value: 1.25 })
  })

  test('searches across categories and clears search before closing', async () => {
    const onClose = vi.fn()
    const { container } = renderSettings({ onClose })
    const search = container.querySelector<HTMLInputElement>(
      'input[aria-label="Search settings"]'
    )
    expect(search).not.toBeNull()

    await act(async () => {
      if (!search) return
      const valueSetter = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value'
      )?.set
      valueSetter?.call(search, 'agent connection')
      search.dispatchEvent(new Event('input', { bubbles: true }))
    })
    expect(text(container)).toContain('Available Agents')
    expect(text(container)).toContain(
      'Agent discovery is unavailable in this build.'
    )
    expect(text(container)).not.toContain('Appearance')

    await act(async () => {
      container.querySelector('.appSettingsOverlay')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    })
    expect(search?.value).toBe('')
    expect(onClose).not.toHaveBeenCalled()

    await act(async () => {
      container.querySelector('.appSettingsOverlay')?.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
      )
    })
    expect(onClose).toHaveBeenCalledOnce()
  })

  test('keeps update failures visible without closing the modal', async () => {
    const onUpdate = vi.fn(async () => {
      throw new Error('disk unavailable')
    })
    const { container } = renderSettings({ onUpdate })

    await act(async () => {
      findButton(container, 'Dark').click()
    })

    expect(container.querySelector('[role="alert"]')?.textContent)
      .toContain('disk unavailable')
    expect(container.querySelector('[role="dialog"]')).not.toBeNull()
  })

  test('makes built-in Skills discoverable from integration settings', async () => {
    const { container } = renderSettings()

    await act(async () => {
      findButton(container, 'MCP & Skills').click()
    })

    expect(text(container)).toContain('Built-in Skills')
    expect(text(container)).toContain('Tylina document tools')
    expect(text(container)).toContain('Typst diagnostics')
    expect(text(container)).toContain('Create slides quickly')
    expect(text(container)).toContain('Create complex slides')
    expect(text(container)).toContain('Build a diagram')
    expect(container.querySelectorAll('[data-settings-built-in-skill]'))
      .toHaveLength(WORKSPACE_AGENT_SKILL_IDS.length)
  })

  test('reviews a standard Skill archive before installing it', async () => {
    const review = managedSkillReview()
    const installed = managedSkillDescriptor({ trusted: true, enabled: true })
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn()
        .mockResolvedValueOnce([])
        .mockResolvedValue([installed]),
      review: vi.fn(),
      prepareArchive: vi.fn(async () => review),
      commitArchive: vi.fn(async () => installed),
      setEnabled: vi.fn(),
      setTrust: vi.fn(),
      remove: vi.fn()
    }
    const { container } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    await vi.waitFor(() => expect(managedSkills.list).toHaveBeenCalledWith({
      workspaceRootPath: '/workspace/paper'
    }))

    expect(container.querySelector('input[type="file"]')).toBeNull()
    await act(async () => findButton(container, 'Choose ZIP…').click())
    const canceledInput = container.querySelector<HTMLInputElement>('input[type="file"]')
    expect(canceledInput).not.toBeNull()
    await act(async () => canceledInput?.dispatchEvent(new Event('cancel', { bubbles: true })))
    expect(container.querySelector('input[type="file"]')).toBeNull()
    expect(managedSkills.prepareArchive).not.toHaveBeenCalled()
    await act(async () => findButton(container, 'Choose ZIP…').click())
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File([new Uint8Array([1, 2, 3])], 'lab-policy.zip', {
      type: 'application/zip'
    })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })
    await act(async () => input?.dispatchEvent(new Event('change', { bubbles: true })))
    await vi.waitFor(() => expect(managedSkills.prepareArchive).toHaveBeenCalled())
    expect(container.querySelector('input[type="file"]')).toBeNull()
    expect(managedSkills.prepareArchive).toHaveBeenCalledWith(expect.objectContaining({
      scope: 'user',
      workspaceRootPath: '/workspace/paper',
      archiveFileName: 'lab-policy.zip',
      bytes: new Uint8Array([1, 2, 3])
    }))
    expect(container.textContent).not.toContain(installed.revision)
    expect(container.textContent).toContain(
      'It cannot grant itself network, tool, command, or workspace access'
    )
    expect(container.textContent).toContain('references/policy.md')
    expect(container.textContent).toContain('# Lab Policy')

    await act(async () => findButton(container, 'Trust and install').click())
    expect(managedSkills.commitArchive).toHaveBeenCalledWith({
      reviewId: review.reviewId,
      trust: true
    })
    expect(container.querySelector('[data-managed-skill="user/lab-policy"]'))
      .not.toBeNull()
    expect(container.textContent).toContain('Enabled')
  })

  test('uses an owned desktop chooser, allows cancellation and requires review before installation', async () => {
    const review = managedSkillReview()
    const selection = createDeferred<ManagedSkillInstallReview | null>()
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn(async () => []),
      review: vi.fn(),
      chooseArchive: vi.fn()
        .mockReturnValueOnce(selection.promise)
        .mockResolvedValueOnce(review),
      prepareArchive: vi.fn(),
      commitArchive: vi.fn(),
      setEnabled: vi.fn(),
      setTrust: vi.fn(),
      remove: vi.fn()
    }
    const { container } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    expect(container.querySelector('input[type="file"]')).toBeNull()
    await act(async () => findButton(container, 'Choose ZIP…').click())
    expect(managedSkills.chooseArchive).toHaveBeenCalledWith({
      scope: 'user', workspaceRootPath: '/workspace/paper'
    })
    const button = container.querySelector<HTMLButtonElement>('.appSettingsManagedSkillInstall button')
    expect(button?.disabled).toBe(true)
    expect(container.querySelector('input[type="file"]')).toBeNull()
    await act(async () => selection.resolve(null))
    expect(button?.disabled).toBe(false)
    expect(container.querySelector('.appSettingsSkillReview')).toBeNull()
    await act(async () => findButton(container, 'Choose ZIP…').click())
    expect(container.querySelector('input[type="file"]')).toBeNull()
    expect(container.textContent).toContain('# Lab Policy')
    expect(container.textContent).toContain('references/policy.md')
    expect(managedSkills.prepareArchive).not.toHaveBeenCalled()
    expect(managedSkills.commitArchive).not.toHaveBeenCalled()
    await act(async () => findButton(container, 'Cancel').click())
    expect(container.querySelector('.appSettingsSkillReview')).toBeNull()
    expect(managedSkills.commitArchive).not.toHaveBeenCalled()
  })

  test('rejects an oversized Skill ZIP before reading or sending its bytes', async () => {
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn(async () => []),
      review: vi.fn(),
      prepareArchive: vi.fn(),
      commitArchive: vi.fn(),
      setEnabled: vi.fn(),
      setTrust: vi.fn(),
      remove: vi.fn()
    }
    const { container } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    expect(container.querySelector('input[type="file"]')).toBeNull()
    await act(async () => findButton(container, 'Choose ZIP…').click())
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')
    const file = new File([], 'too-large.zip', { type: 'application/zip' })
    Object.defineProperty(file, 'size', {
      configurable: true,
      value: MAX_MANAGED_SKILL_ARCHIVE_BYTES + 1
    })
    Object.defineProperty(input, 'files', { configurable: true, value: [file] })

    await act(async () => input?.dispatchEvent(new Event('change', { bubbles: true })))

    expect(managedSkills.prepareArchive).not.toHaveBeenCalled()
    expect(container.querySelector('[role="alert"]')?.textContent)
      .toContain('no larger than 8 MB')
  })

  test('requires an installed Skill content review before restoring trust', async () => {
    const skill = managedSkillDescriptor({ trusted: false, enabled: false })
    const review = managedSkillContentReview(skill)
    const trusted = managedSkillDescriptor({ trusted: true, enabled: false })
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn(async () => [skill]),
      review: vi.fn(async () => review),
      prepareArchive: vi.fn(),
      commitArchive: vi.fn(),
      setEnabled: vi.fn(),
      setTrust: vi.fn(async () => trusted),
      remove: vi.fn()
    }
    const { container } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    await vi.waitFor(() => expect(container.querySelector(
      '[data-managed-skill="user/lab-policy"]'
    )).not.toBeNull())

    await act(async () => findButton(container, 'Review').click())
    expect(managedSkills.review).toHaveBeenCalledWith({
      scope: 'user',
      id: 'lab-policy',
      workspaceRootPath: null,
      revision: skill.revision
    })
    expect(container.textContent).toContain('# Lab Policy')
    await act(async () => findButton(container, 'Trust this content').click())
    expect(managedSkills.setTrust).toHaveBeenCalledWith(expect.objectContaining({
      revision: skill.revision,
      trusted: true
    }))
  })

  test('refreshes installed Skill state when the host window regains focus', async () => {
    const enabled = managedSkillDescriptor({ trusted: true, enabled: true })
    const disabled = managedSkillDescriptor({ trusted: true, enabled: false })
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn()
        .mockResolvedValueOnce([enabled])
        .mockResolvedValue([disabled]),
      review: vi.fn(),
      prepareArchive: vi.fn(),
      commitArchive: vi.fn(),
      setEnabled: vi.fn(),
      setTrust: vi.fn(),
      remove: vi.fn()
    }
    const { container } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    await vi.waitFor(() => expect(container.textContent).toContain('Enabled'))

    await act(async () => window.dispatchEvent(new Event('focus')))

    await vi.waitFor(() => expect(container.textContent).toContain('Disabled'))
    expect(managedSkills.list).toHaveBeenCalledTimes(2)
  })

  test('does not let an older focus refresh overwrite a completed Skill mutation', async () => {
    const enabled = managedSkillDescriptor({ trusted: true, enabled: true })
    const disabled = managedSkillDescriptor({ trusted: true, enabled: false })
    const staleRefresh = createDeferred<ManagedSkillDescriptor[]>()
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn()
        .mockResolvedValueOnce([enabled])
        .mockReturnValueOnce(staleRefresh.promise)
        .mockResolvedValue([disabled]),
      review: vi.fn(),
      prepareArchive: vi.fn(),
      commitArchive: vi.fn(),
      setEnabled: vi.fn(async () => disabled),
      setTrust: vi.fn(),
      remove: vi.fn()
    }
    const { container } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    await vi.waitFor(() => expect(container.textContent).toContain('Enabled'))

    await act(async () => window.dispatchEvent(new Event('focus')))
    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-managed-skill="user/lab-policy"] [role="switch"]'
      )?.click()
    })
    await vi.waitFor(() => expect(container.textContent).toContain('Disabled'))

    await act(async () => staleRefresh.resolve([enabled]))

    await vi.waitFor(() => expect(managedSkills.list).toHaveBeenCalledTimes(3))
    expect(container.textContent).toContain('Disabled')
    expect(container.querySelector<HTMLButtonElement>(
      '[data-managed-skill="user/lab-policy"] [role="switch"]'
    )?.getAttribute('aria-checked')).toBe('false')
  })

  test('keeps a completed Skill mutation visible when reconciliation fails', async () => {
    const enabled = managedSkillDescriptor({ trusted: true, enabled: true })
    const disabled = managedSkillDescriptor({ trusted: true, enabled: false })
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn()
        .mockResolvedValueOnce([enabled])
        .mockRejectedValueOnce(new Error('registry unavailable')),
      review: vi.fn(),
      prepareArchive: vi.fn(),
      commitArchive: vi.fn(),
      setEnabled: vi.fn(async () => disabled),
      setTrust: vi.fn(),
      remove: vi.fn()
    }
    const { container } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    await vi.waitFor(() => expect(container.textContent).toContain('Enabled'))

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-managed-skill="user/lab-policy"] [role="switch"]'
      )?.click()
    })

    await vi.waitFor(() => expect(container.textContent).toContain('registry unavailable'))
    expect(container.textContent).toContain('Disabled')
    expect(container.querySelector<HTMLButtonElement>(
      '[data-managed-skill="user/lab-policy"] [role="switch"]'
    )?.getAttribute('aria-checked')).toBe('false')
  })

  test('does not apply a completed Skill mutation to a different workspace', async () => {
    const paper = {
      ...managedSkillDescriptor({ trusted: true, enabled: true }),
      scope: 'workspace' as const,
      id: 'paper-skill',
      workspaceRootPath: '/workspace/paper'
    }
    const disabledPaper = { ...paper, enabled: false }
    const book = {
      ...managedSkillDescriptor({ trusted: true, enabled: true }),
      scope: 'workspace' as const,
      id: 'book-skill',
      workspaceRootPath: '/workspace/book'
    }
    const mutation = createDeferred<ManagedSkillDescriptor>()
    const managedSkills: ManagedSkillsApi = {
      list: vi.fn(async ({ workspaceRootPath }) =>
        workspaceRootPath === '/workspace/paper' ? [paper] : [book]),
      review: vi.fn(),
      prepareArchive: vi.fn(),
      commitArchive: vi.fn(),
      setEnabled: vi.fn(() => mutation.promise),
      setTrust: vi.fn(),
      remove: vi.fn()
    }
    const { container, rerender } = renderSettings({ managedSkills })
    await act(async () => findButton(container, 'MCP & Skills').click())
    await vi.waitFor(() => expect(container.textContent).toContain('paper-skill'))

    await act(async () => {
      container.querySelector<HTMLButtonElement>(
        '[data-managed-skill$="/paper-skill"] [role="switch"]'
      )?.click()
    })
    expect(managedSkills.setEnabled).toHaveBeenCalledOnce()
    await act(async () => rerender('/workspace/book'))
    await vi.waitFor(() => expect(container.textContent).toContain('book-skill'))
    expect(container.textContent).not.toContain('paper-skill')

    await act(async () => mutation.resolve(disabledPaper))

    await vi.waitFor(() => expect(container.querySelector<HTMLButtonElement>(
      '[data-managed-skill$="/book-skill"] [role="switch"]'
    )?.disabled).toBe(false))
    expect(managedSkills.list).toHaveBeenCalledTimes(2)
    expect(container.textContent).toContain('book-skill')
    expect(container.textContent).not.toContain('paper-skill')
  })
})

function renderSettings({
  onUpdate = vi.fn(async (_update: AppSettingsUpdate) => undefined),
  onClose = vi.fn(() => undefined),
  managedSkills, platform
}: {
  onUpdate?: (update: AppSettingsUpdate) => Promise<void>
  onClose?: () => void
  managedSkills?: ManagedSkillsApi
  platform?: string
} = {}): {
  container: HTMLDivElement
  onUpdate: (update: AppSettingsUpdate) => Promise<void>
  rerender(workspaceRootPath: string): void
} {
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  roots.push(root)
  const render = (workspaceRootPath: string) => root.render(
    <EditorHostProvider host={platform ? ({ platform } as EditorHost) : undefined}>
    <AppSettingsModal
      values={values}
      managedSkills={managedSkills}
      workspaceRootPath={workspaceRootPath}
      onUpdate={onUpdate}
      onClose={onClose}
    />
    </EditorHostProvider>
  )
  act(() => render('/workspace/paper'))
  return { container, onUpdate, rerender: render }
}

function findButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label
  )
  if (!button) throw new Error(`Button not found: ${label}`)
  return button
}

function setInputValue(input: HTMLInputElement | null, value: string): void {
  if (!input) throw new Error('Expected settings input')
  const setter = Object.getOwnPropertyDescriptor(
    HTMLInputElement.prototype,
    'value'
  )?.set
  setter?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function setSelectValue(select: HTMLSelectElement | null, value: string): void {
  if (!select) throw new Error('Expected settings select')
  const setter = Object.getOwnPropertyDescriptor(
    HTMLSelectElement.prototype,
    'value'
  )?.set
  setter?.call(select, value)
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function text(container: HTMLElement): string {
  return container.textContent?.replace(/\s+/g, ' ') ?? ''
}

function managedSkillDescriptor({
  trusted,
  enabled
}: {
  trusted: boolean
  enabled: boolean
}): ManagedSkillDescriptor {
  const revision = 'revision-1'
  return {
    scope: 'user',
    id: 'lab-policy',
    workspaceRootPath: null,
    description: 'Apply reviewed laboratory writing conventions.',
    revision,
    trusted,
    enabled,
    fileCount: 2,
    totalBytes: 4_096
  }
}

function managedSkillReview(): ManagedSkillInstallReview {
  return {
    scope: 'user',
    id: 'lab-policy',
    workspaceRootPath: null,
    description: 'Apply reviewed laboratory writing conventions.',
    archiveFileName: 'lab-policy.zip',
    fileCount: 2,
    totalBytes: 4_096,
    reviewId: 'review-1',
    operation: 'install',
    files: ['SKILL.md', 'references/policy.md'],
    entrypointPreview: '---\nname: lab-policy\ndescription: Policy.\n---\n\n# Lab Policy\n',
    entrypointPreviewTruncated: false
  }
}

function managedSkillContentReview(skill: ManagedSkillDescriptor): ManagedSkillContentReview {
  return {
    ...skill,
    files: ['SKILL.md', 'references/policy.md'],
    entrypointPreview: '---\nname: lab-policy\ndescription: Policy.\n---\n\n# Lab Policy\n',
    entrypointPreviewTruncated: false
  }
}

const values: AppSettingsValues = {
  uiScale: 1,
  colorTheme: 'system',
  locale: 'system',
  whitespaceHintDisplay: 'symbol',
  documentBlockControlMode: 'off',
  documentEnterBehavior: 'paragraph-break',
  smoothCaretAnimationEnabled: true,
  automaticPreambleEntryEnabled: false,
  externalEditAnimationMode: 'adaptive',
  mathConversion: 'native-typst',
  sourceFontFamily: '"SFMono-Regular", "Cascadia Code", "Fira Code", Menlo, monospace',
  terminalFontFamily: '"SFMono-Regular", "SF Mono", Menlo, Monaco, Consolas, monospace',
  sourceFontSize: 13,
  aiFontSize: 11
}
