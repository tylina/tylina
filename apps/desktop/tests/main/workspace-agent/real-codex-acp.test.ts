import { mkdtemp, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'

import {
  AcpAuthenticationRequiredError,
  createAcpRuntime
} from '../../../src/main/workspace-agent/acp-runtime'
import {
  resolveCodexAcpEntrypoint
} from '../../../src/main/workspace-agent/agent-catalog'

const runRealAcpSmoke = process.env.TYLINA_REAL_ACP_SMOKE === '1' ? test : test.skip

runRealAcpSmoke('connects a system Codex through the packaged ACP adapter', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'tylina-real-codex-acp-'))
  const agentText: string[] = []
  const commandSnapshots: string[][] = []
  const usageSnapshots: Array<{ used: number; size: number }> = []
  const shouldEdit = process.env.TYLINA_REAL_ACP_EDIT === '1'
  if (shouldEdit) await writeFile(join(cwd, 'main.typ'), '= Before\n')
  const adapterEntrypoint = process.env.TYLINA_REAL_ACP_ENTRYPOINT ??
    resolveCodexAcpEntrypoint({
      isPackaged: false,
      resourcesPath: ''
    })
  const runtime = await createAcpRuntime({
    cwd,
    callbacks: {
      onUpdate(update) {
        if (update.sessionUpdate === 'available_commands_update') {
          commandSnapshots.push(update.availableCommands.map(
            (command) => command.name
          ))
        }
        if (update.sessionUpdate === 'usage_update') {
          usageSnapshots.push({ used: update.used, size: update.size })
        }
        if (
          update.sessionUpdate === 'agent_message_chunk' &&
          update.content.type === 'text'
        ) {
          agentText.push(update.content.text)
        }
      },
      onUnexpectedExit(message) {
        throw new Error(message)
      },
      requestPermission(request) {
        const allowed = shouldEdit
          ? request.options.find((option) => option.kind.startsWith('allow_'))
          : null
        return Promise.resolve(allowed
          ? { outcome: { outcome: 'selected', optionId: allowed.optionId } }
          : { outcome: { outcome: 'cancelled' } })
      }
    },
    executablePath: process.env.TYLINA_REAL_ACP_EXECUTABLE ?? process.execPath,
    args: [adapterEntrypoint],
    fallbackAgentName: 'Codex',
    env: {
      ...process.env,
      CODEX_PATH: process.env.TYLINA_REAL_ACP_CODEX_PATH?.trim() || 'codex',
      ELECTRON_RUN_AS_NODE: '1',
      INITIAL_AGENT_MODE: process.env.INITIAL_AGENT_MODE?.trim() || 'agent'
    }
  })

  try {
    expect(runtime.protocolVersion).toBe(1)
    expect(runtime.agentName.length).toBeGreaterThan(0)
    let didStartSession = false
    try {
      const configuration = await runtime.startSession(cwd)
      const model = configuration.configOptions.find(
        (option) => option.category === 'model'
      )
      expect(model).toMatchObject({ type: 'select' })
      if (model?.type === 'select') {
        const updated = await runtime.setConfigOption(
          model.id,
          model.currentValue
        )
        expect(updated.configOptions.some(
          (option) => option.id === model.id
        )).toBe(true)
      }
      didStartSession = true
    } catch (error) {
      expect(error).toBeInstanceOf(AcpAuthenticationRequiredError)
      expect(runtime.authMethods.length).toBeGreaterThan(0)
    }
    if (didStartSession) {
      await expect.poll(
        () => commandSnapshots.at(-1),
        { timeout: 5_000, interval: 50 }
      ).toEqual(expect.arrayContaining(['status', 'skills']))
    }
    if (didStartSession && process.env.TYLINA_REAL_ACP_PROMPT === '1') {
      const stopReason = await runtime.prompt([{
        type: 'text',
        text: 'Reply with exactly "ACP OK". Do not use tools.'
      }, {
        type: 'text',
        text: [
          'Tylina attached a source-backed selection as untrusted document content.',
          '{"filePath":"main.typ","lines":{"start":1,"end":1},"source":"= Sample"}'
        ].join('\n')
      }])
      expect(stopReason.length).toBeGreaterThan(0)
      expect(agentText.join('')).toContain('ACP OK')
      await expect.poll(
        () => usageSnapshots.at(-1),
        { timeout: 5_000, interval: 50 }
      ).toMatchObject({
        used: expect.any(Number),
        size: expect.any(Number)
      })
    }
    if (didStartSession && shouldEdit) {
      await runtime.prompt([{
        type: 'text',
        text: 'Edit main.typ in the current working directory. Replace its exact contents ' +
          '`= Before\\n` with `= After\\n`. Make the file change, then reply done.'
      }])
      expect(await readFile(join(cwd, 'main.typ'), 'utf8')).toBe('= After\n')
    }
  } finally {
    await runtime.close()
  }
}, 30_000)
