const deepseekV4 = new Set(['deepseek-v4-flash', 'deepseek-v4-pro', 'deepseek-v4-flash-vision-exp'])

/** Exact provider identities; compatible API model lists alone do not describe capabilities. */
export function isKnownDeepseekV4(baseUrl: string, model: string): boolean {
  const url = new URL(baseUrl)
  return url.origin === 'https://api.deepseek.com' && ['', '/', '/v1', '/v1/'].includes(url.pathname) && deepseekV4.has(model)
}

export const supportsPiHarness = isKnownDeepseekV4
