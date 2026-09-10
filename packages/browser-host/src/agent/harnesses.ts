export const browserHarnesses = [
  { id: 'pi', name: 'Pi', description: 'AgentHarness' },
  { id: 'ai-sdk', name: 'AI SDK', description: 'ToolLoopAgent' }
] as const

export function browserHarness(id = 'pi'): 'pi' | 'ai-sdk' {
  if (id !== 'pi' && id !== 'ai-sdk') throw new Error('Choose an available Agent harness')
  return id
}
