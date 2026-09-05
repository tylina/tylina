import IconBrandHtml5 from '@tabler/icons-react/dist/esm/icons/IconBrandHtml5.mjs'
import IconMarkdown from '@tabler/icons-react/dist/esm/icons/IconMarkdown.mjs'
import IconTex from '@tabler/icons-react/dist/esm/icons/IconTex.mjs'
import IconTxt from '@tabler/icons-react/dist/esm/icons/IconTxt.mjs'
import type { IconProps } from '@tabler/icons-react'
import type { JSX } from 'react'
import type { ContentInputFormat } from './content-import-model'

function TypstIcon({
  size = 24,
  color = 'currentColor',
  stroke: _stroke,
  ...props
}: IconProps): JSX.Element {
  return (
    <svg
      {...props}
      width={size}
      height={size}
      viewBox="-0.5 -0.5 15 25.5"
      fill={color}
      xmlns="http://www.w3.org/2000/svg"
    >
      <path d="M7.88785 18.1481c0 1.1324.16248 1.8923.48745 2.2797.32496.3874.91581.5811 1.7725.5811.8863 0 2.0237-.447 3.4122-1.341l.8863 1.4751c-2.5998 2.1754-4.74159 3.2631-6.42551 3.2631-1.68392 0-3.01334-.4023-3.98824-1.2069C3.05765 22.3648 2.5702 20.9046 2.5702 18.8186V7.10728H.35451L0 5.45338l2.5702-.80459V2.45849L7.88785 0v4.91699l5.22905-.4023-.4875 2.90549-4.74155-.1788Z" />
    </svg>
  )
}

export function ContentFormatIcon({
  format,
  ...props
}: IconProps & { format: ContentInputFormat }): JSX.Element {
  const Icon = {
    plain: IconTxt,
    markdown: IconMarkdown,
    typst: TypstIcon,
    html: IconBrandHtml5,
    tex: IconTex
  }[format]
  return <Icon {...props} aria-hidden="true" data-content-format-icon={format} />
}
