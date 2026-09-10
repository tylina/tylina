const deepseekV4 = new Set(['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-v4-flash-vision-exp'])
// Official /models and Chat Completions verified 2026-09-10: low/high/max accepted,
// invalid efforts rejected. This identifier is not in the pinned Pi model catalog.
const deepseekReasoning = new Set([...deepseekV4, 'deepseek-flash'])

function isOfficialDeepseekEndpoint(baseUrl: string): boolean {
  const url = new URL(baseUrl)
  return url.origin === 'https://api.deepseek.com' && ['', '/', '/v1', '/v1/'].includes(url.pathname)
}

/** Exact provider identities; compatible API model lists alone do not describe capabilities. */
export function isKnownDeepseekV4(baseUrl: string, model: string): boolean {
  return isOfficialDeepseekEndpoint(baseUrl) && deepseekV4.has(model)
}

export function supportsDeepseekReasoningEffort(baseUrl: string, model: string): boolean {
  return isOfficialDeepseekEndpoint(baseUrl) && deepseekReasoning.has(model)
}

export const supportsPiHarness = isKnownDeepseekV4
