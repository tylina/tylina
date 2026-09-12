/** Explicit Typst opt-ins; they do not change the paged editing target. */
export type ExperimentalCompilerFeature = 'html' | 'a11y-extras'
export const EXPERIMENTAL_COMPILER_FEATURES: readonly ExperimentalCompilerFeature[] = ['html', 'a11y-extras']

export function normalizeExperimentalCompilerFeatures(value: unknown): ExperimentalCompilerFeature[] {
  return Array.isArray(value) ? EXPERIMENTAL_COMPILER_FEATURES.filter(feature => value.includes(feature)) : []
}

export function compilerFeaturesKey(value: readonly ExperimentalCompilerFeature[] | undefined): string {
  return JSON.stringify(normalizeExperimentalCompilerFeatures(value))
}
