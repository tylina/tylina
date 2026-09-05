import type {
  PackagePrefixModel,
  PackagePrefixPreset,
  TheorionBlockKind,
  TheorionVariant
} from '@tylina/document-intelligence'
import {
  THEORION_CALLOUT_KINDS,
  THEORION_FRAME_KINDS,
  THEORION_REASONING_KINDS
} from '@tylina/document-intelligence'

export const PACKAGE_PREFIX_CATALOG: ReadonlyArray<{
  id: PackagePrefixPreset
  version: string
  label: string
}> = [
  { id: 'cheq', version: '0.4.0', label: 'Cheq' },
  { id: 'codly', version: '1.3.0', label: 'Codly' },
  { id: 'zebraw', version: '0.6.3', label: 'Zebraw' },
  { id: 'theorion', version: '0.6.0', label: 'Theorion' },
  { id: 'cetz', version: '0.5.2', label: 'CeTZ' },
  { id: 'fletcher', version: '0.5.8', label: 'Fletcher' },
  { id: 'merman', version: '0.1.0', label: 'Merman' },
  { id: 'lovelace', version: '0.3.1', label: 'Lovelace' }
]

export const THEORION_VARIANT_COLORS: Record<TheorionVariant, string> = {
  simple: '#596579',
  fancy: '#4778c5',
  rainbow: '#b24da4',
  clouds: '#54a3ad'
}

export type TheorionBlockFamily = 'statement' | 'reasoning' | 'callout'

export const THEORION_BLOCK_GROUPS: ReadonlyArray<{
  id: TheorionBlockFamily
  kinds: readonly TheorionBlockKind[]
}> = [
  { id: 'statement', kinds: THEORION_FRAME_KINDS },
  { id: 'reasoning', kinds: THEORION_REASONING_KINDS },
  { id: 'callout', kinds: THEORION_CALLOUT_KINDS }
]

export function theorionBlockSupportsNumbering(kind: TheorionBlockKind): boolean {
  return (THEORION_FRAME_KINDS as readonly TheorionBlockKind[]).includes(kind)
}

export function createDefaultPackagePrefixModel(): PackagePrefixModel {
  return {
    preset: 'theorion',
    theorionVariant: 'fancy',
    cheqExtras: false,
    codlyLanguages: true,
    zebrawTheme: 'default',
    mermanMode: 'function'
  }
}
