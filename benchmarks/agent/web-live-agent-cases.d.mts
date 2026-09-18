export interface WebLiveAgentCase {
  id: string
  electronCaseId: string | null
  sourceCaseId?: string
  skillId: string
  target: 'blank' | 'document'
  prompt: string
  coverage: 'smoke' | 'full'
  mutationExpectation: 'required' | 'forbidden'
  initialFiles: Record<string, string>
  requiredSourceFragments: string[]
  forbiddenSourceFragments: string[]
  requiredMainFileFragments: string[]
  forbiddenMainFileFragments: string[]
  expectedResponseFragments: string[]
  requiredResourcePaths: string[]
  requiredWorkspaceReadPaths: string[]
  requiredCommands: string[]
  requiredCommandSequence: string[]
  forbiddenCommands: string[]
  requireMainFileSwitch: boolean
  expectedPageCount: number | null
  maxPages: number | null
  maxToolCalls: number
  maxFailedToolCalls: number
  maxModelAttempts: number
  maxTotalTokens: number
  expectedFinalTextFileCount: number
  expectedFinalResourceCount: number
  maxFinalFolderCount: number
}

export const WEB_LIVE_AGENT_CASES: WebLiveAgentCase[]
export function selectWebLiveAgentCases(
  ids?: string[],
  coverage?: 'smoke' | 'full'
): WebLiveAgentCase[]
