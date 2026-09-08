export interface FontAxis {
  tag: string
  min: number
  max: number
  default: number
}

export interface FontVariant {
  name: string
  style: string
  weight: number | null
  stretch: number | null
  axes: FontAxis[]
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
    stretch: typeof value.stretch === 'number' ? value.stretch : null,
    axes: Array.isArray(value.axes) ? value.axes.flatMap(normalizeFontAxis) : []
  }]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function normalizeFontAxis(value: unknown): FontAxis[] {
  if (!isRecord(value) || typeof value.tag !== 'string' || value.tag.length !== 4 ||
      typeof value.min !== 'number' || !Number.isFinite(value.min) ||
      typeof value.max !== 'number' || !Number.isFinite(value.max) ||
      typeof value.default !== 'number' || !Number.isFinite(value.default) ||
      value.min > value.max || value.default < value.min || value.default > value.max) return []
  return [{ tag: value.tag, min: value.min, max: value.max, default: value.default }]
}

export function fontWeightLabel(variant: FontVariant): string {
  const weight = variant.axes.find((axis) => axis.tag === 'wght')
  if (weight) return weight.min === weight.max ? `Weight ${weight.min}` : `Weight ${weight.min}–${weight.max}`
  return variant.weight !== null ? `Weight ${variant.weight}` : variant.name
}
