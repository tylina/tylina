import { useCallback, useEffect, useState } from 'react'
import type { JSX } from 'react'

import type { EditorSettingsApi } from '../../../shared/editor-settings'
import type { WorkspaceAgentApi } from '../../../shared/workspace-agent'
import { useColorTheme } from '../app/color-theme'
import { useDocumentBlockControlMode } from '../app/document-block-controls'
import { useDocumentEnterBehavior } from '../app/document-enter-behavior'
import { useExternalEditAnimationMode } from '../app/external-edit-animation'
import { useI18n } from '../app/locale'
import { useMathConversionPreference } from '../app/math-conversion'
import { useSmoothCaretAnimation } from '../app/smooth-caret-animation'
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
  agentApi
}: {
  api?: EditorSettingsApi
  agentApi?: WorkspaceAgentApi
}): JSX.Element | null {
  const [isOpen, setIsOpen] = useState(false)

  useEffect(() => {
    if (!api) return
    return api.onShowSettings(() => setIsOpen(true))
  }, [api])

  if (!api || !isOpen) return null
  return (
    <ConnectedAppSettingsModal
      api={api}
      agentApi={agentApi}
      onClose={() => setIsOpen(false)}
    />
  )
}

function ConnectedAppSettingsModal({
  api,
  agentApi,
  onClose
}: {
  api: EditorSettingsApi
  agentApi?: WorkspaceAgentApi
  onClose(): void
}): JSX.Element {
  const colorTheme = useColorTheme(api).preference
  const locale = useI18n().preference
  const whitespaceHintDisplay = useWhitespaceHintDisplay(api)
  const documentBlockControlMode = useDocumentBlockControlMode(api)
  const documentEnterBehavior = useDocumentEnterBehavior(api)
  const smoothCaretAnimationEnabled = useSmoothCaretAnimation(api)
  const externalEditAnimationMode = useExternalEditAnimationMode(api)
  const mathConversion = useMathConversionPreference(api).mode
  const agentCatalog = useWorkspaceAgentCatalog({
    api: agentApi,
    enabled: Boolean(agentApi)
  })
  const configuredAgents = useConfiguredAgentSettings({
    api: agentApi,
    enabled: Boolean(agentApi)
  })
  const configuredMcpServers = useConfiguredMcpServerSettings({
    api: agentApi,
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
      case 'external-edits':
        return api.updateExternalEditAnimationMode(update.value)
      case 'math-conversion':
        return api.updateMathConversion(update.value)
    }
  }, [api])

  return (
    <AppSettingsModal
      values={{
        colorTheme,
        locale,
        whitespaceHintDisplay,
        documentBlockControlMode,
        documentEnterBehavior,
        smoothCaretAnimationEnabled,
        externalEditAnimationMode,
        mathConversion
      }}
      agentSettings={agentApi
        ? {
            state: agentCatalog,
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
        ? { configured: configuredMcpServers }
        : undefined}
      onUpdate={handleUpdate}
      onClose={onClose}
    />
  )
}
