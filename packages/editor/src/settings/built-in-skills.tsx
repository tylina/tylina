import IconSparkles from '@tabler/icons-react/dist/esm/icons/IconSparkles.mjs'
import type { JSX } from 'react'

import { useI18n } from '../app/locale'
import {
  WORKSPACE_AGENT_SKILLS,
  WorkspaceAgentSkillIcon
} from '../workspace-agent/skill-catalog'

export function BuiltInSkillSettingsItem(): JSX.Element {
  const { t } = useI18n()
  return (
    <article
      className="appSettingsBuiltInSkills"
      data-settings-item="built-in-skills"
    >
      <header>
        <span aria-hidden="true">
          <IconSparkles size={16} stroke={1.7} />
        </span>
        <span>
          <strong>{t('settings.builtInSkills')}</strong>
          <small>{t('settings.builtInSkillsDescription')}</small>
        </span>
        <em>{t('settings.builtInSkillsCount', {
          count: WORKSPACE_AGENT_SKILLS.length
        })}</em>
      </header>
      <div>
        {WORKSPACE_AGENT_SKILLS.map((skill) => (
          <div key={skill.id} data-settings-built-in-skill={skill.id}>
            <span aria-hidden="true">
              <WorkspaceAgentSkillIcon name={skill.icon} size={14} />
            </span>
            <span>
              <strong>{t(skill.titleKey)}</strong>
              <small>{t(skill.descriptionKey)}</small>
            </span>
          </div>
        ))}
      </div>
      <footer>{t('settings.builtInSkillsHint')}</footer>
    </article>
  )
}
