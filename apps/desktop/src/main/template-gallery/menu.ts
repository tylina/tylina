import type { MenuItemConstructorOptions } from 'electron'

import type { TemplateRecentEntry } from '@tylina/editor-host/template-gallery'
import { translate, type AppLocale } from '@tylina/editor-host/locale'

const TEMPLATE_MENU_GROUP_LIMIT = 12

export function createTemplateGallerySubmenu({
  favoriteTemplates,
  recentTemplates,
  locale = 'en',
  onOpenGallery,
  onOpenTemplate
}: {
  favoriteTemplates: TemplateRecentEntry[]
  recentTemplates: TemplateRecentEntry[]
  locale?: AppLocale
  onOpenGallery: () => void
  onOpenTemplate: (template: TemplateRecentEntry) => void
}): MenuItemConstructorOptions[] {
  const favoriteItems = createTemplateMenuItems(favoriteTemplates, onOpenTemplate)
  const recentItems = createTemplateMenuItems(recentTemplates, onOpenTemplate)
  const templateItems: MenuItemConstructorOptions[] = []

  templateItems.push(...favoriteItems)
  if (favoriteItems.length > 0 && recentItems.length > 0) {
    templateItems.push({ type: 'separator' })
  }
  templateItems.push(...recentItems)

  return [
    {
      label: translate(locale, 'menu.openTemplates'),
      click: onOpenGallery
    },
    { type: 'separator' },
    ...(templateItems.length > 0
      ? templateItems
      : [{ label: translate(locale, 'menu.noTemplates'), enabled: false }])
  ]
}

function createTemplateMenuItems(
  templates: TemplateRecentEntry[],
  onOpenTemplate: (template: TemplateRecentEntry) => void
): MenuItemConstructorOptions[] {
  return templates.slice(0, TEMPLATE_MENU_GROUP_LIMIT).map((template) => ({
    label: `${template.name} ${template.version}`,
    click: () => onOpenTemplate(template)
  }))
}
