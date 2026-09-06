import { createContext } from 'react'
import type { SourceLensInputHandoff } from './input-handoff'

export const SourceLensInputHandoffContext = createContext<{
  handoff: SourceLensInputHandoff
  commandsPending: boolean
  compositionActive: boolean
} | null>(null)
