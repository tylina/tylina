import { createBrowserSkillResourceReader } from '../../../../../packages/agent-tools/src/skill-assets'
import { loadCoreSkillInstructions } from '../../../../../packages/agent-tools/src/skills'
export async function verifySkills() {
  const requests: string[] = []
  const reader = createBrowserSkillResourceReader(new URL('/', location.href), { fetch: (...args) => {
    requests.push(String(args[0])); return fetch(...args)
  } })
  try {
    if (requests.length) throw new Error('Creating a Skill reader eagerly fetched content')
    const core = await loadCoreSkillInstructions(reader.read)
    const slides = await reader.read({ path: 'typst-slides/SKILL.md' })
    const index = await reader.read({ path: '_shared/docs/index.json' })
    const count = requests.length
    const repeated = await reader.read({ path: 'typst-slides/SKILL.md' })
    if (requests.length !== count) throw new Error('A cached Skill was fetched again')
    const rejected = await reader.read({ path: '../outside.md' })
    return { core, slides: slides.available, index: index.available, cached: repeated.available,
      rejected: !rejected.available, requests: requests.length }
  } finally { reader.dispose() }
}
