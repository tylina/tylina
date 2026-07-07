import type { MenuItemConstructorOptions } from 'electron'

import type { TemplateRecentEntry } from '../shared/template-gallery'

export function createTemplateGallerySubmenu({
  recentTemplates,
  onOpenGallery,
  onOpenRecentTemplate
}: {
  recentTemplates: TemplateRecentEntry[]
  onOpenGallery: () => void
  onOpenRecentTemplate: (template: TemplateRecentEntry) => void
}): MenuItemConstructorOptions[] {
  return [
    {
      label: 'Open Template Gallery...',
      click: onOpenGallery
    },
    { type: 'separator' },
    ...(recentTemplates.length > 0
      ? recentTemplates.map((template) => ({
          label: `${template.name} ${template.version}`,
          click: () => onOpenRecentTemplate(template)
        }))
      : [{ label: 'No Recent Templates', enabled: false }])
  ]
}
