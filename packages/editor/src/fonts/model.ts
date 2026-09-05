export interface FontVariant {
  name: string
  style: string
  weight: number | null
  stretch: number | null
}

export interface FontFamily {
  name: string
  variants: FontVariant[]
}

export function normalizeFontResource(value: unknown): FontFamily[] {
  if (!isRecord(value) || !Array.isArray(value.families)) {
    throw new Error('Tinymist returned an invalid font resource')
  }

  return value.families
    .flatMap((candidate) => {
      if (!isRecord(candidate) || typeof candidate.name !== 'string') {
        return []
      }
      const variants = Array.isArray(candidate.infos)
        ? candidate.infos.flatMap(normalizeFontVariant)
        : []
      return [{ name: candidate.name, variants }]
    })
    .sort((left, right) => left.name.localeCompare(right.name))
}

export function filterFontFamilies(families: FontFamily[], query: string): FontFamily[] {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  if (!normalizedQuery) {
    return families
  }
  return families.filter((family) =>
    `${family.name} ${family.variants.map((variant) => variant.style).join(' ')}`
      .toLocaleLowerCase()
      .includes(normalizedQuery)
  )
}

export function createTypstFontStyleSetting(fontName: string): string {
  return `#set text(font: ${JSON.stringify(fontName)})`
}

function normalizeFontVariant(value: unknown): FontVariant[] {
  if (!isRecord(value) || typeof value.name !== 'string') {
    return []
  }
  return [{
    name: value.name,
    style: typeof value.style === 'string' ? value.style : 'normal',
    weight: typeof value.weight === 'number' ? value.weight : null,
    stretch: typeof value.stretch === 'number' ? value.stretch : null
  }]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}
