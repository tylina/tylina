#!/usr/bin/env node

import {
  PROTOCOL_VERSION,
  agent,
  ndJsonStream
} from '@agentclientprotocol/sdk'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Readable, Writable } from 'node:stream'

const sessionId = 'fixture-session'
let hasSession = false
let sessionCwd = null
const stream = ndJsonStream(
  Writable.toWeb(process.stdout),
  Readable.toWeb(process.stdin)
)

agent({ name: 'tylina-resume-fixture' })
  .onRequest('initialize', () => ({
    protocolVersion: PROTOCOL_VERSION,
    agentCapabilities: {
      sessionCapabilities: {
        list: {},
        resume: {},
        delete: {}
      }
    },
    agentInfo: {
      name: 'tylina-resume-fixture',
      title: 'Resume Fixture',
      version: '1.0.0'
    }
  }))
  .onRequest('session/new', ({ params }) => {
    hasSession = true
    sessionCwd = params.cwd
    return {
      sessionId,
      configOptions: []
    }
  })
  .onRequest('session/resume', ({ params }) => {
    if (!hasSession || params.sessionId !== sessionId) {
      throw new Error('Unknown fixture session')
    }
    return {
      configOptions: []
    }
  })
  .onRequest('session/list', ({ params }) => ({
    sessions: Array.from({ length: 4 }, (_value, index) => ({
      sessionId: `fixture-recent-${index + 1}`,
      cwd: params.cwd,
      title: `Fixture recent ${index + 1}`,
      updatedAt: `2026-07-${29 - index}T08:00:00.000Z`
    }))
  }))
  .onRequest('session/delete', ({ params }) => {
    if (!hasSession || params.sessionId !== sessionId) {
      throw new Error('Unknown fixture session')
    }
    hasSession = false
    return {}
  })
  .onRequest('session/prompt', async (context) => {
    if (!hasSession || context.params.sessionId !== sessionId) {
      throw new Error('Unknown fixture session')
    }
    const notify = (update) => context.client.notify('session/update', {
      sessionId,
      update
    })
    await notify({
      sessionUpdate: 'agent_thought_chunk',
      content: {
        type: 'text',
        text: '先检查 **文档结构** 与已有内容。'
      }
    })
    await notify({
      sessionUpdate: 'tool_call',
      toolCallId: 'fixture-read',
      title: '读取当前文档',
      kind: 'read',
      status: 'pending',
      rawInput: { path: 'main.typ' },
      locations: [{ path: '/workspace/main.typ' }]
    })
    if (process.env.TYLINA_ACP_FIXTURE_EDIT === '1') {
      await new Promise((resolveDelay) => setTimeout(resolveDelay, 600))
    }
    await notify({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'fixture-read',
      status: 'completed',
      rawOutput: { result: '读取完成' }
    })
    if (process.env.TYLINA_ACP_FIXTURE_EDIT === '1' && sessionCwd) {
      const mainFilePath = resolve(sessionCwd, 'main.typ')
      await notify({
        sessionUpdate: 'tool_call',
        toolCallId: 'fixture-edit',
        title: '编辑 main.typ',
        kind: 'edit',
        status: 'pending',
        locations: [{ path: mainFilePath, line: 1 }]
      })
      const previousSource = await readFile(mainFilePath, 'utf8')
      await writeFile(
        mainFilePath,
        `${previousSource}= Agent review fixture\n\nFirst checkpoint.\n`,
        'utf8'
      )
      await notify({
        sessionUpdate: 'tool_call_update',
        toolCallId: 'fixture-edit',
        status: 'completed',
        locations: [{ path: mainFilePath, line: 1 }]
      })
    }
    await notify({
      sessionUpdate: 'agent_thought_chunk',
      content: {
        type: 'text',
        text: '再验证排版结果并整理回复。'
      }
    })
    await notify({
      sessionUpdate: 'tool_call',
      toolCallId: 'fixture-validate',
      title: 'mcp.Tylina.tylina_validate_document',
      kind: 'execute',
      status: 'pending',
      rawInput: {
        server: 'Tylina',
        tool: 'tylina_validate_document',
        arguments: {}
      },
      locations: [{ path: '/workspace/main.typ', line: 1 }]
    })
    await notify({
      sessionUpdate: 'tool_call_update',
      toolCallId: 'fixture-validate',
      status: 'completed',
      rawOutput: {
        result: {
          structuredContent: { valid: true, mainFile: 'main.typ' }
        },
        error: null
      }
    })
    await notify({
      sessionUpdate: 'usage_update',
      used: 179_313,
      size: 258_400,
      cost: null
    })
    await notify({
      sessionUpdate: 'agent_message_chunk',
      content: {
        type: 'text',
        text: [
          '## 检查结果',
          '',
          '- 已完成 **Markdown** 排版',
          '- 支持 ~~旧内容~~ 与 `inline code`',
          '',
          '| 项目 | 状态 |',
          '| --- | --- |',
          '| 文档 | 正常 |',
          '| 预览 | 正常 |',
          '',
          '> 工具过程已收拢。',
          '',
          '可继续查看 [main.typ](main.typ)。'
        ].join('\n')
      }
    })
    return { stopReason: 'end_turn' }
  })
  .onNotification('session/cancel', () => {})
  .connect(stream)
