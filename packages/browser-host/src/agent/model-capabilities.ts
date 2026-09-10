const deepseekV4 = new Set(['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-v4-flash-vision-exp'])
// Official /models and Chat Completions verified 2026-09-10: low/high/max accepted,
// invalid efforts rejected. These are API parameter capabilities, not harness requirements.
const deepseekReasoning = new Set([...deepseekV4, 'deepseek-flash'])

function isOfficialDeepseekEndpoint(baseUrl: string): boolean {
  const url = new URL(baseUrl)
  return url.origin === 'https://api.deepseek.com' && ['', '/', '/v1', '/v1/'].includes(url.pathname)
}

export function supportsDeepseekReasoningEffort(baseUrl: string, model: string): boolean {
  return isOfficialDeepseekEndpoint(baseUrl) && deepseekReasoning.has(model)
}
