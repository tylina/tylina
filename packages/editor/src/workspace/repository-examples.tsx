import IconArrowUpRight from '@tabler/icons-react/dist/esm/icons/IconArrowUpRight.mjs'
import type { WorkspaceLinkOpenRequest } from '@tylina/editor-host/workspace-links'
import { useI18n } from '../app/locale'

// The Fletcher manual currently uses removed Typst symbol modifiers; open its upstream flowchart instead.
// Upstream examples keep their repository tree and original main file intact.
export const REPOSITORY_EXAMPLES = [
  { name: 'math', repository: 'johanvx/typst-undergradmath', main: 'undergradmath.typ' },
  { name: 'fletcher', repository: 'Jollywatt/typst-fletcher', main: 'docs/gallery/04-io-flowchart.typ', ref: 'v0.5.8' },
  { name: 'ieee', repository: 'typst/templates', main: 'main.typ', directory: 'charged-ieee/template' },
  { name: 'fonts', repository: 'Myriad-Dreamin/gistd', main: 'samples/noto-sans-sc.typ' },
  { name: 'slides', repository: 'touying-typ/touying', main: 'examples/simple.typ', view: 'slides' }
] as const

export function RepositoryExamples({ busy, onOpen }: {
  busy: boolean
  onOpen(request: Omit<WorkspaceLinkOpenRequest, 'id'>): void
}) {
  const { t } = useI18n()
  return <section className="workspaceRepositoryExamples" aria-label={t('links.examples')}>
    <h3>{t('links.examples')}</h3>
    {REPOSITORY_EXAMPLES.map((example) => <button type="button" key={example.name} disabled={busy}
      onClick={() => onOpen({ dependenciesOnly: true, directory: 'directory' in example ? example.directory : undefined, url: `https://github.com/${example.repository}`, ref: 'ref' in example ? example.ref : 'main', main: example.main,
        view: 'view' in example ? example.view : 'document' })}>
      <span><strong>{t(`links.example.${example.name}`)}</strong><small>{example.repository}{'ref' in example ? ` · ${example.ref}` : ''}</small></span>
      <IconArrowUpRight size={16} stroke={1.6} aria-hidden="true" />
    </button>)}
  </section>
}
