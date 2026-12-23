import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'

import type {
  EditorSettingsApi,
  EditorSettingsSection
} from '@tylina/editor-host/editor-settings'
import type { WorkspaceAgentApi } from '@tylina/editor-host/workspace-agent'
import { useColorTheme } from '../app/color-theme'
import { useAutomaticPreambleEntry } from '../app/automatic-preamble-entry'
import { useDocumentBlockControlMode } from '../app/document-block-controls'
import { useDocumentEnterBehavior } from '../app/document-enter-behavior'
import { useExternalEditAnimationMode } from '../app/external-edit-animation'
import { useI18n } from '../app/locale'
import { useMathConversionPreference } from '../app/math-conversion'
import { useSmoothCaretAnimation } from '../app/smooth-caret-animation'
import {
  updateEditorTypographyPreferences,
  useEditorTypographyPreferences
} from '../app/typography'
import { useWhitespaceHintDisplay } from '../app/whitespace-hints'
import { useWorkspaceAgentCatalog } from '../workspace-agent/agent-catalog'
import {
  persistPreferredWorkspaceAgentId,
  resolveWorkspaceAgentDefaultId,
  usePreferredWorkspaceAgentId
} from '../workspace-agent/preference'
import {
  AppSettingsModal,
  type AppSettingsUpdate
} from './ui'
import { useConfiguredAgentSettings } from './configured-agents'
import {
  useConfiguredMcpServerSettings
} from './configured-mcp-servers'

export function AppSettingsSurface({
  api,
  agentApi,
  workspaceRootPath = ''
}: {
  api?: EditorSettingsApi
  agentApi?: WorkspaceAgentApi
  workspaceRootPath?: string
}): JSX.Element | null {
  const [openSection, setOpenSection] =
    useState<EditorSettingsSection | null>(null)

  useEffect(() => {
    if (!api) return
    return api.onShowSettings(setOpenSection)
  }, [api])

  if (!api || !openSection) return null
  return (
    <ConnectedAppSettingsModal
      key={openSection}
      api={api}
      agentApi={agentApi}
      workspaceRootPath={workspaceRootPath}
      initialCategory={openSection}
      onClose={() => setOpenSection(null)}
    />
  )
}

function ConnectedAppSettingsModal({
  api,
  agentApi,
  workspaceRootPath,
  initialCategory,
  onClose
}: {
  api: EditorSettingsApi
  agentApi?: WorkspaceAgentApi
  workspaceRootPath: string
  initialCategory: EditorSettingsSection
  onClose(): void
}): JSX.Element {
  const colorTheme = useColorTheme(api).preference
  const locale = useI18n().preference
  const whitespaceHintDisplay = useWhitespaceHintDisplay(api)
  const documentBlockControlMode = useDocumentBlockControlMode(api)
  const documentEnterBehavior = useDocumentEnterBehavior(api)
  const smoothCaretAnimationEnabled = useSmoothCaretAnimation(api)
  const automaticPreambleEntryEnabled = useAutomaticPreambleEntry(api)
  const externalEditAnimationMode = useExternalEditAnimationMode(api)
  const mathConversion = useMathConversionPreference(api).mode
  const { preferences: typography } = useEditorTypographyPreferences(api)
  const agentCatalog = useWorkspaceAgentCatalog({
    api: agentApi,
    enabled: Boolean(agentApi)
  })
  const configuredAgents = useConfiguredAgentSettings({
    api: agentApi?.configuration?.agentProcesses === false ? undefined : agentApi,
    enabled: Boolean(agentApi)
  })
  const configuredMcpServers = useConfiguredMcpServerSettings({
    api: agentApi?.configuration?.mcpProcesses === false ? undefined : agentApi,
    enabled: Boolean(agentApi)
  })
  const preferredAgentId = usePreferredWorkspaceAgentId()
  const defaultAgentId = resolveWorkspaceAgentDefaultId(
    agentCatalog.catalog,
    preferredAgentId
  )

  const handleUpdate = useCallback(async (
    update: AppSettingsUpdate
  ): Promise<void> => {
    switch (update.id) {
      case 'color-theme':
        return api.updateColorTheme(update.value)
      case 'locale':
        return api.updateLocale(update.value)
      case 'whitespace':
        return api.updateWhitespaceHintDisplay(update.value)
      case 'block-controls':
        return api.updateDocumentBlockControlMode(update.value)
      case 'enter-behavior':
        return api.updateDocumentEnterBehavior(update.value)
      case 'smooth-caret':
        return api.updateSmoothCaretAnimation(update.value)
      case 'automatic-preamble-entry':
        return api.updateAutomaticPreambleEntry(update.value)
      case 'external-edits':
        return api.updateExternalEditAnimationMode(update.value)
      case 'math-conversion':
        return api.updateMathConversion(update.value)
      case 'ui-scale':
        return updateEditorTypographyPreferences(api, { uiScale: update.value })
      case 'terminal-font-family':
        return updateEditorTypographyPreferences(api, {
          terminalFontFamily: update.value
        })
      case 'source-font-family':
        return updateEditorTypographyPreferences(api, {
          sourceFontFamily: update.value
        })
      case 'source-font-size':
        return updateEditorTypographyPreferences(api, {
          sourceFontSize: update.value
        })
      case 'ai-font-size':
        return updateEditorTypographyPreferences(api, { aiFontSize: update.value })
    }
  }, [api])

  return (
    <AppSettingsModal
      initialCategory={initialCategory}
      values={{
        uiScale: typography.uiScale,
        colorTheme,
        locale,
        whitespaceHintDisplay,
        documentBlockControlMode,
        documentEnterBehavior,
        smoothCaretAnimationEnabled,
        automaticPreambleEntryEnabled,
        externalEditAnimationMode,
        mathConversion,
        sourceFontFamily: typography.sourceFontFamily,
        terminalFontFamily: typography.terminalFontFamily,
        sourceFontSize: typography.sourceFontSize,
        aiFontSize: typography.aiFontSize
      }}
      agentSettings={agentApi
        ? {
            state: agentCatalog,
            modelConnections: agentApi.modelConnections,
            agentProcesses: agentApi.configuration?.agentProcesses !== false,
            configured: configuredAgents,
            preferredAgentId,
            defaultAgentId,
            onRefresh: () => {
              agentCatalog.refresh()
              configuredAgents.refresh()
            },
            onSelect: persistPreferredWorkspaceAgentId
          }
        : undefined}
      mcpSettings={agentApi
        ? { configured: configuredMcpServers, processes: agentApi.configuration?.mcpProcesses }
        : undefined}
      managedSkills={agentApi?.managedSkills}
      workspaceRootPath={workspaceRootPath}
      onUpdate={handleUpdate}
      onClose={onClose}
    />
  )
}
