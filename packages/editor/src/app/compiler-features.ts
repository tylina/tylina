import { useSyncExternalStore } from 'react'
import {
  compilerFeaturesKey, normalizeExperimentalCompilerFeatures,
  type ExperimentalCompilerFeature
} from '@tylina/document-intelligence'
import type { EditorState } from '../editor/state'

export const COMPILER_FEATURES_STORAGE_KEY = 'tylina.experimentalCompilerFeatures'
const changed = 'tylina:compiler-features-changed'
function readKey(): string {
  try { return compilerFeaturesKey(JSON.parse(localStorage.getItem(COMPILER_FEATURES_STORAGE_KEY) ?? '[]')) }
  catch { return '[]' }
}
export function readCompilerFeatures(): ExperimentalCompilerFeature[] {
  return normalizeExperimentalCompilerFeatures(JSON.parse(readKey()))
}
export function subscribeCompilerFeatures(listener: () => void): () => void {
  const onStorage = (event: StorageEvent) => {
    if (event.key === COMPILER_FEATURES_STORAGE_KEY || event.key === null) listener()
  }
  window.addEventListener(changed, listener)
  window.addEventListener('storage', onStorage)
  return () => { window.removeEventListener(changed, listener); window.removeEventListener('storage', onStorage) }
}
export function updateCompilerFeatures(features: ExperimentalCompilerFeature[]): void {
  localStorage.setItem(COMPILER_FEATURES_STORAGE_KEY, compilerFeaturesKey(features))
  window.dispatchEvent(new Event(changed))
}
export function useCompilerFeatures(): ExperimentalCompilerFeature[] {
  const key = useSyncExternalStore(subscribeCompilerFeatures, readKey, () => '[]')
  return normalizeExperimentalCompilerFeatures(JSON.parse(key))
}
export function applyCompilerFeatures(state: EditorState, features = readCompilerFeatures()): EditorState {
  if (compilerFeaturesKey(state.workspace.experimentalFeatures) === compilerFeaturesKey(features)) return state
  return { ...state, workspace: { ...state.workspace, experimentalFeatures: features } }
}
