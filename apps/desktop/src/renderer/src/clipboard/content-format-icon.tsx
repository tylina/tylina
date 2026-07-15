import {
  IconBrandHtml5,
  IconBraces,
  IconMarkdown,
  IconTex,
  IconTxt,
  type IconProps
} from '@tabler/icons-react'
import type { JSX } from 'react'
import type { ContentInputFormat } from './content-import-model'

export function ContentFormatIcon({
  format,
  ...props
}: IconProps & { format: ContentInputFormat }): JSX.Element {
  const Icon = {
    plain: IconTxt,
    markdown: IconMarkdown,
    typst: IconBraces,
    html: IconBrandHtml5,
    tex: IconTex
  }[format]
  return <Icon {...props} />
}
