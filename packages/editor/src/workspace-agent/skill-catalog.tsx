import IconBook2 from '@tabler/icons-react/dist/esm/icons/IconBook2.mjs'
import IconBooks from '@tabler/icons-react/dist/esm/icons/IconBooks.mjs'
import IconBug from '@tabler/icons-react/dist/esm/icons/IconBug.mjs'
import IconChartBar from '@tabler/icons-react/dist/esm/icons/IconChartBar.mjs'
import IconCode from '@tabler/icons-react/dist/esm/icons/IconCode.mjs'
import IconFileText from '@tabler/icons-react/dist/esm/icons/IconFileText.mjs'
import IconFileCv from '@tabler/icons-react/dist/esm/icons/IconFileCv.mjs'
import IconFlask from '@tabler/icons-react/dist/esm/icons/IconFlask.mjs'
import IconLanguage from '@tabler/icons-react/dist/esm/icons/IconLanguage.mjs'
import IconLayoutBoard from '@tabler/icons-react/dist/esm/icons/IconLayoutBoard.mjs'
import IconListCheck from '@tabler/icons-react/dist/esm/icons/IconListCheck.mjs'
import IconMathFunction from '@tabler/icons-react/dist/esm/icons/IconMathFunction.mjs'
import IconMicroscope from '@tabler/icons-react/dist/esm/icons/IconMicroscope.mjs'
import IconMusic from '@tabler/icons-react/dist/esm/icons/IconMusic.mjs'
import IconNotes from '@tabler/icons-react/dist/esm/icons/IconNotes.mjs'
import IconPresentation from '@tabler/icons-react/dist/esm/icons/IconPresentation.mjs'
import IconPhoto from '@tabler/icons-react/dist/esm/icons/IconPhoto.mjs'
import IconSitemap from '@tabler/icons-react/dist/esm/icons/IconSitemap.mjs'
import IconSchool from '@tabler/icons-react/dist/esm/icons/IconSchool.mjs'
import IconTable from '@tabler/icons-react/dist/esm/icons/IconTable.mjs'
import IconBriefcase from '@tabler/icons-react/dist/esm/icons/IconBriefcase.mjs'
import IconWriting from '@tabler/icons-react/dist/esm/icons/IconWriting.mjs'
import type { JSX } from 'react'

import type { TranslationKey } from '@tylina/editor-host/locale'
import type {
  WorkspaceAgentSkillId,
  WorkspaceAgentSkillTarget
} from '@tylina/editor-host/workspace-agent-skills'

export type WorkspaceAgentSkillIconName =
  | 'writing'
  | 'summary'
  | 'notes'
  | 'report'
  | 'slides'
  | 'cv'
  | 'poster'
  | 'social'
  | 'diagnostics'
  | 'academic'
  | 'research'
  | 'science'
  | 'linguistics'
  | 'office'
  | 'education'
  | 'music'
  | 'book'
  | 'math'
  | 'table'
  | 'chart'
  | 'diagram'
  | 'code'

export interface WorkspaceAgentSkillPresentation {
  id: WorkspaceAgentSkillId
  icon: WorkspaceAgentSkillIconName
  titleKey: TranslationKey
  descriptionKey: TranslationKey
  promptKey: TranslationKey
  rank: Record<WorkspaceAgentSkillTarget, number>
}

export const WORKSPACE_AGENT_SKILLS: WorkspaceAgentSkillPresentation[] = [{
  id: 'continue-writing',
  icon: 'writing',
  titleKey: 'agent.skill.continue-writing.title',
  descriptionKey: 'agent.skill.continue-writing.description',
  promptKey: 'agent.skill.continue-writing.prompt',
  rank: { blank: 8, insertion: 0, selection: 6, document: 6 }
}, {
  id: 'improve-writing',
  icon: 'writing',
  titleKey: 'agent.skill.improve-writing.title',
  descriptionKey: 'agent.skill.improve-writing.description',
  promptKey: 'agent.skill.improve-writing.prompt',
  rank: { blank: 9, insertion: 6, selection: 0, document: 1 }
}, {
  id: 'summarize-content',
  icon: 'summary',
  titleKey: 'agent.skill.summarize-content.title',
  descriptionKey: 'agent.skill.summarize-content.description',
  promptKey: 'agent.skill.summarize-content.prompt',
  rank: { blank: 10, insertion: 7, selection: 1, document: 0 }
}, {
  id: 'organize-notes',
  icon: 'notes',
  titleKey: 'agent.skill.organize-notes.title',
  descriptionKey: 'agent.skill.organize-notes.description',
  promptKey: 'agent.skill.organize-notes.prompt',
  rank: { blank: 9, insertion: 1, selection: 2, document: 2 }
}, {
  id: 'write-notes',
  icon: 'notes',
  titleKey: 'agent.skill.write-notes.title',
  descriptionKey: 'agent.skill.write-notes.description',
  promptKey: 'agent.skill.write-notes.prompt',
  rank: { blank: 4, insertion: 5, selection: 7, document: 5 }
}, {
  id: 'typst-authoring',
  icon: 'writing',
  titleKey: 'agent.skill.typst-authoring.title',
  descriptionKey: 'agent.skill.typst-authoring.description',
  promptKey: 'agent.skill.typst-authoring.prompt',
  rank: { blank: 3, insertion: 7, selection: 7, document: 4 }
}, {
  id: 'write-report',
  icon: 'report',
  titleKey: 'agent.skill.write-report.title',
  descriptionKey: 'agent.skill.write-report.description',
  promptKey: 'agent.skill.write-report.prompt',
  rank: { blank: 1, insertion: 2, selection: 7, document: 5 }
}, {
  id: 'write-academic-paper',
  icon: 'academic',
  titleKey: 'agent.skill.write-academic-paper.title',
  descriptionKey: 'agent.skill.write-academic-paper.description',
  promptKey: 'agent.skill.write-academic-paper.prompt',
  rank: { blank: 3, insertion: 5, selection: 7, document: 3 }
}, {
  id: 'write-thesis',
  icon: 'academic',
  titleKey: 'agent.skill.write-thesis.title',
  descriptionKey: 'agent.skill.write-thesis.description',
  promptKey: 'agent.skill.write-thesis.prompt',
  rank: { blank: 3, insertion: 6, selection: 8, document: 3 }
}, {
  id: 'research-literature',
  icon: 'research',
  titleKey: 'agent.skill.research-literature.title',
  descriptionKey: 'agent.skill.research-literature.description',
  promptKey: 'agent.skill.research-literature.prompt',
  rank: { blank: 4, insertion: 5, selection: 3, document: 2 }
}, {
  id: 'audit-citations',
  icon: 'research',
  titleKey: 'agent.skill.audit-citations.title',
  descriptionKey: 'agent.skill.audit-citations.description',
  promptKey: 'agent.skill.audit-citations.prompt',
  rank: { blank: 10, insertion: 6, selection: 3, document: 2 }
}, {
  id: 'write-scientific-document',
  icon: 'science',
  titleKey: 'agent.skill.write-scientific-document.title',
  descriptionKey: 'agent.skill.write-scientific-document.description',
  promptKey: 'agent.skill.write-scientific-document.prompt',
  rank: { blank: 4, insertion: 4, selection: 6, document: 5 }
}, {
  id: 'review-scientific-notation',
  icon: 'science',
  titleKey: 'agent.skill.review-scientific-notation.title',
  descriptionKey: 'agent.skill.review-scientific-notation.description',
  promptKey: 'agent.skill.review-scientific-notation.prompt',
  rank: { blank: 10, insertion: 5, selection: 3, document: 3 }
}, {
  id: 'typeset-linguistics',
  icon: 'linguistics',
  titleKey: 'agent.skill.typeset-linguistics.title',
  descriptionKey: 'agent.skill.typeset-linguistics.description',
  promptKey: 'agent.skill.typeset-linguistics.prompt',
  rank: { blank: 5, insertion: 4, selection: 5, document: 5 }
}, {
  id: 'review-linguistics',
  icon: 'linguistics',
  titleKey: 'agent.skill.review-linguistics.title',
  descriptionKey: 'agent.skill.review-linguistics.description',
  promptKey: 'agent.skill.review-linguistics.prompt',
  rank: { blank: 10, insertion: 5, selection: 3, document: 3 }
}, {
  id: 'write-office-document',
  icon: 'office',
  titleKey: 'agent.skill.write-office-document.title',
  descriptionKey: 'agent.skill.write-office-document.description',
  promptKey: 'agent.skill.write-office-document.prompt',
  rank: { blank: 4, insertion: 4, selection: 7, document: 5 }
}, {
  id: 'review-office-document',
  icon: 'office',
  titleKey: 'agent.skill.review-office-document.title',
  descriptionKey: 'agent.skill.review-office-document.description',
  promptKey: 'agent.skill.review-office-document.prompt',
  rank: { blank: 10, insertion: 5, selection: 4, document: 3 }
}, {
  id: 'write-assignment',
  icon: 'report',
  titleKey: 'agent.skill.write-assignment.title',
  descriptionKey: 'agent.skill.write-assignment.description',
  promptKey: 'agent.skill.write-assignment.prompt',
  rank: { blank: 4, insertion: 4, selection: 7, document: 6 }
}, {
  id: 'create-exam',
  icon: 'education',
  titleKey: 'agent.skill.create-exam.title',
  descriptionKey: 'agent.skill.create-exam.description',
  promptKey: 'agent.skill.create-exam.prompt',
  rank: { blank: 4, insertion: 5, selection: 8, document: 6 }
}, {
  id: 'review-exam',
  icon: 'education',
  titleKey: 'agent.skill.review-exam.title',
  descriptionKey: 'agent.skill.review-exam.description',
  promptKey: 'agent.skill.review-exam.prompt',
  rank: { blank: 10, insertion: 6, selection: 4, document: 4 }
}, {
  id: 'engrave-music',
  icon: 'music',
  titleKey: 'agent.skill.engrave-music.title',
  descriptionKey: 'agent.skill.engrave-music.description',
  promptKey: 'agent.skill.engrave-music.prompt',
  rank: { blank: 6, insertion: 4, selection: 5, document: 7 }
}, {
  id: 'review-music',
  icon: 'music',
  titleKey: 'agent.skill.review-music.title',
  descriptionKey: 'agent.skill.review-music.description',
  promptKey: 'agent.skill.review-music.prompt',
  rank: { blank: 10, insertion: 6, selection: 4, document: 4 }
}, {
  id: 'write-book',
  icon: 'book',
  titleKey: 'agent.skill.write-book.title',
  descriptionKey: 'agent.skill.write-book.description',
  promptKey: 'agent.skill.write-book.prompt',
  rank: { blank: 4, insertion: 6, selection: 8, document: 5 }
}, {
  id: 'quick-slides',
  icon: 'slides',
  titleKey: 'agent.skill.quick-slides.title',
  descriptionKey: 'agent.skill.quick-slides.description',
  promptKey: 'agent.skill.quick-slides.prompt',
  rank: { blank: 2, insertion: 3, selection: 8, document: 8 }
}, {
  id: 'complex-slides',
  icon: 'slides',
  titleKey: 'agent.skill.complex-slides.title',
  descriptionKey: 'agent.skill.complex-slides.description',
  promptKey: 'agent.skill.complex-slides.prompt',
  rank: { blank: 3, insertion: 4, selection: 9, document: 9 }
}, {
  id: 'write-cv',
  icon: 'cv',
  titleKey: 'agent.skill.write-cv.title',
  descriptionKey: 'agent.skill.write-cv.description',
  promptKey: 'agent.skill.write-cv.prompt',
  rank: { blank: 4, insertion: 7, selection: 8, document: 5 }
}, {
  id: 'create-poster',
  icon: 'poster',
  titleKey: 'agent.skill.create-poster.title',
  descriptionKey: 'agent.skill.create-poster.description',
  promptKey: 'agent.skill.create-poster.prompt',
  rank: { blank: 5, insertion: 7, selection: 8, document: 5 }
}, {
  id: 'create-social-cover',
  icon: 'social',
  titleKey: 'agent.skill.create-social-cover.title',
  descriptionKey: 'agent.skill.create-social-cover.description',
  promptKey: 'agent.skill.create-social-cover.prompt',
  rank: { blank: 5, insertion: 7, selection: 8, document: 5 }
}, {
  id: 'typst-diagnostics',
  icon: 'diagnostics',
  titleKey: 'agent.skill.typst-diagnostics.title',
  descriptionKey: 'agent.skill.typst-diagnostics.description',
  promptKey: 'agent.skill.typst-diagnostics.prompt',
  rank: { blank: 8, insertion: 9, selection: 6, document: 4 }
}, {
  id: 'review-academic',
  icon: 'academic',
  titleKey: 'agent.skill.review-academic.title',
  descriptionKey: 'agent.skill.review-academic.description',
  promptKey: 'agent.skill.review-academic.prompt',
  rank: { blank: 10, insertion: 5, selection: 3, document: 3 }
}, {
  id: 'write-math-proof',
  icon: 'math',
  titleKey: 'agent.skill.write-math-proof.title',
  descriptionKey: 'agent.skill.write-math-proof.description',
  promptKey: 'agent.skill.write-math-proof.prompt',
  rank: { blank: 6, insertion: 4, selection: 4, document: 7 }
}, {
  id: 'review-math-proof',
  icon: 'math',
  titleKey: 'agent.skill.review-math-proof.title',
  descriptionKey: 'agent.skill.review-math-proof.description',
  promptKey: 'agent.skill.review-math-proof.prompt',
  rank: { blank: 10, insertion: 4, selection: 4, document: 7 }
}, {
  id: 'write-theorem',
  icon: 'math',
  titleKey: 'agent.skill.write-theorem.title',
  descriptionKey: 'agent.skill.write-theorem.description',
  promptKey: 'agent.skill.write-theorem.prompt',
  rank: { blank: 6, insertion: 4, selection: 4, document: 7 }
}, {
  id: 'build-table',
  icon: 'table',
  titleKey: 'agent.skill.build-table.title',
  descriptionKey: 'agent.skill.build-table.description',
  promptKey: 'agent.skill.build-table.prompt',
  rank: { blank: 5, insertion: 5, selection: 5, document: 6 }
}, {
  id: 'clarify-table',
  icon: 'table',
  titleKey: 'agent.skill.clarify-table.title',
  descriptionKey: 'agent.skill.clarify-table.description',
  promptKey: 'agent.skill.clarify-table.prompt',
  rank: { blank: 9, insertion: 8, selection: 5, document: 6 }
}, {
  id: 'build-chart',
  icon: 'chart',
  titleKey: 'agent.skill.build-chart.title',
  descriptionKey: 'agent.skill.build-chart.description',
  promptKey: 'agent.skill.build-chart.prompt',
  rank: { blank: 5, insertion: 5, selection: 5, document: 6 }
}, {
  id: 'build-diagram',
  icon: 'diagram',
  titleKey: 'agent.skill.build-diagram.title',
  descriptionKey: 'agent.skill.build-diagram.description',
  promptKey: 'agent.skill.build-diagram.prompt',
  rank: { blank: 5, insertion: 5, selection: 5, document: 6 }
}, {
  id: 'write-pseudocode',
  icon: 'code',
  titleKey: 'agent.skill.write-pseudocode.title',
  descriptionKey: 'agent.skill.write-pseudocode.description',
  promptKey: 'agent.skill.write-pseudocode.prompt',
  rank: { blank: 6, insertion: 4, selection: 4, document: 7 }
}]

export function getWorkspaceAgentSkill(
  id: WorkspaceAgentSkillId
): WorkspaceAgentSkillPresentation {
  return WORKSPACE_AGENT_SKILLS.find((skill) => skill.id === id) ??
    WORKSPACE_AGENT_SKILLS[0]
}

export function filterWorkspaceAgentSkills({
  query,
  target,
  translate
}: {
  query: string
  target: WorkspaceAgentSkillTarget
  translate(key: TranslationKey): string
}): WorkspaceAgentSkillPresentation[] {
  const terms = normalizeSkillSearchText(query).split(' ').filter(Boolean)
  return WORKSPACE_AGENT_SKILLS
    .filter((skill) => {
      if (terms.length === 0) return true
      const text = normalizeSkillSearchText([
        translate(skill.titleKey),
        translate(skill.descriptionKey)
      ].join(' '))
      return terms.every((term) => skillSearchTextMatchesTerm(text, term))
    })
    .sort((left, right) => left.rank[target] - right.rank[target])
}

export function WorkspaceAgentSkillIcon({
  name,
  size
}: {
  name: WorkspaceAgentSkillIconName
  size: number
}): JSX.Element {
  const props = { size, stroke: 1.7, 'aria-hidden': true }
  switch (name) {
    case 'writing':
      return <IconWriting {...props} />
    case 'summary':
      return <IconListCheck {...props} />
    case 'notes':
      return <IconNotes {...props} />
    case 'report':
      return <IconFileText {...props} />
    case 'slides':
      return <IconPresentation {...props} />
    case 'cv':
      return <IconFileCv {...props} />
    case 'poster':
      return <IconLayoutBoard {...props} />
    case 'social':
      return <IconPhoto {...props} />
    case 'diagnostics':
      return <IconBug {...props} />
    case 'academic':
      return <IconBook2 {...props} />
    case 'research':
      return <IconMicroscope {...props} />
    case 'science':
      return <IconFlask {...props} />
    case 'linguistics':
      return <IconLanguage {...props} />
    case 'office':
      return <IconBriefcase {...props} />
    case 'education':
      return <IconSchool {...props} />
    case 'music':
      return <IconMusic {...props} />
    case 'book':
      return <IconBooks {...props} />
    case 'math':
      return <IconMathFunction {...props} />
    case 'table':
      return <IconTable {...props} />
    case 'chart':
      return <IconChartBar {...props} />
    case 'diagram':
      return <IconSitemap {...props} />
    case 'code':
      return <IconCode {...props} />
  }
}

function normalizeSkillSearchText(value: string): string {
  return value.normalize('NFKC').trim().toLocaleLowerCase().replace(/\s+/g, ' ')
}

function skillSearchTextMatchesTerm(text: string, term: string): boolean {
  if (!/^[a-z0-9][a-z0-9-]*$/u.test(term)) {
    return text.includes(term)
  }
  return text
    .match(/[\p{L}\p{N}]+/gu)
    ?.some((token) => token.startsWith(term)) ?? false
}
