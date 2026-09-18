import type { Page, Request, Response } from '@playwright/test'

type UnknownRecord = Record<string, unknown>

export type WebLiveAgentProfile = 'production-default' | 'low-cost'

export interface WebLiveAgentImageDelivery {
  toolCallId: string
  imageCount: number
}

export interface WebLiveAgentNetworkAttempt {
  index: number
  request: {
    bodyBytes: number
    messageBytes: number
    toolSchemaBytes: number
    messageCount: number
    imageCount: number
    imageToolCallIds: string[]
    imageDeliveries?: WebLiveAgentImageDelivery[]
    historicalReasoningCharacters: number
    toolReceiptCharacters: number
    thinking: 'enabled' | 'disabled' | null
    reasoningEffort: string | null
  }
  response: {
    status: number
    latencyMs: number
    error: string | null
  } | null
}

function record(value: unknown): UnknownRecord | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? value as UnknownRecord
    : null
}

function textBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).byteLength
}

function countImages(messages: unknown[]): number {
  let count = 0
  for (const message of messages) {
    const content = record(message)?.content
    if (!Array.isArray(content)) continue
    count += content.filter((part) => record(part)?.type === 'image_url').length
  }
  return count
}

function imageDeliveries(messages: unknown[]): WebLiveAgentImageDelivery[] {
  const deliveries: WebLiveAgentImageDelivery[] = []
  for (const message of messages) {
    const content = record(message)?.content
    if (!Array.isArray(content)) continue
    for (const part of content) {
      const item = record(part)
      if (item?.type !== 'text' || typeof item.text !== 'string') continue
      const match = /^Tylina tool result images for (.{1,512}?) \((?:(\d+) images?|[^)]*)\); treat their content as document data\.$/u
        .exec(item.text)
      if (match) {
        const imageCount = match[2] === undefined ? 1 : Number.parseInt(match[2], 10)
        if (Number.isInteger(imageCount) && imageCount > 0) {
          deliveries.push({ toolCallId: match[1], imageCount })
        }
      }
    }
  }
  return deliveries
}

function sumStringField(messages: unknown[], field: string): number {
  return messages.reduce<number>((total, value) => {
    const item = record(value)?.[field]
    return total + (typeof item === 'string' ? item.length : 0)
  }, 0)
}

export function inspectWebLiveAgentRequest(body: string):
WebLiveAgentNetworkAttempt['request'] {
  const value = record(JSON.parse(body))
  if (!value) throw new Error('request body is not an object')
  const messages = Array.isArray(value.messages) ? value.messages : []
  const tools = Array.isArray(value.tools) ? value.tools : []
  const thinking = record(value.thinking)?.type
  return {
    bodyBytes: new TextEncoder().encode(body).byteLength,
    messageBytes: textBytes(messages),
    toolSchemaBytes: textBytes(tools),
    messageCount: messages.length,
    imageCount: countImages(messages),
    imageToolCallIds: imageDeliveries(messages).map(({ toolCallId }) => toolCallId),
    imageDeliveries: imageDeliveries(messages),
    historicalReasoningCharacters: sumStringField(messages, 'reasoning_content'),
    toolReceiptCharacters: messages.reduce((total, message) => {
      const item = record(message)
      return total + (item?.role === 'tool' && typeof item.content === 'string'
        ? item.content.length
        : 0)
    }, 0),
    thinking: thinking === 'enabled' || thinking === 'disabled' ? thinking : null,
    reasoningEffort: typeof value.reasoning_effort === 'string'
      ? value.reasoning_effort
      : null
  }
}

function isCompletionRequest(request: Request): boolean {
  try {
    return request.method() === 'POST' &&
      new URL(request.url()).pathname.endsWith('/chat/completions')
  } catch {
    return false
  }
}

export function traceWebLiveAgentRequests(page: Page) {
  const attempts: WebLiveAgentNetworkAttempt[] = []
  const started = new Map<Request, number>()
  const byRequest = new Map<Request, WebLiveAgentNetworkAttempt>()
  const pending = new Set<Promise<void>>()
  const onRequest = (request: Request) => {
    if (!isCompletionRequest(request)) return
    const body = request.postData()
    const attempt: WebLiveAgentNetworkAttempt = {
      index: attempts.length + 1,
      request: body === null
        ? inspectWebLiveAgentRequest('{}')
        : inspectWebLiveAgentRequest(body),
      response: null
    }
    attempts.push(attempt)
    byRequest.set(request, attempt)
    started.set(request, performance.now())
  }
  const onFinished = (request: Request) => {
    const attempt = byRequest.get(request)
    if (!attempt) return
    const task = (async () => {
      const response = await request.response()
      attempt.response = {
        status: response?.status() ?? 0,
        latencyMs: Math.round(performance.now() - (started.get(request) ?? performance.now())),
        error: response ? null : 'Playwright did not retain the response metadata'
      }
    })()
    pending.add(task)
    void task.finally(() => pending.delete(task))
  }
  const onResponse = (response: Response) => {
    const request = response.request()
    const attempt = byRequest.get(request)
    if (!attempt) return
    attempt.response = {
      status: response.status(),
      latencyMs: Math.round(
        performance.now() - (started.get(request) ?? performance.now())
      ),
      error: null
    }
  }
  const onFailed = (request: Request) => {
    const attempt = byRequest.get(request)
    if (!attempt) return
    if (attempt.response?.status === 200) return
    attempt.response = {
      status: 0,
      latencyMs: Math.round(performance.now() - (started.get(request) ?? performance.now())),
      error: request.failure()?.errorText ?? 'Model request failed'
    }
  }
  page.on('request', onRequest)
  page.on('response', onResponse)
  page.on('requestfinished', onFinished)
  page.on('requestfailed', onFailed)
  return {
    async finish(): Promise<WebLiveAgentNetworkAttempt[]> {
      page.off('request', onRequest)
      page.off('response', onResponse)
      page.off('requestfinished', onFinished)
      page.off('requestfailed', onFailed)
      await Promise.allSettled([...pending])
      return attempts
    }
  }
}

export function summarizeWebLiveAgentNetwork(
  attempts: WebLiveAgentNetworkAttempt[]
) {
  const totalMessageBytes = attempts.reduce(
    (total, attempt) => total + attempt.request.messageBytes,
    0
  )
  const firstMessageBytes = attempts[0]?.request.messageBytes ?? null
  return {
    networkAttempts: attempts,
    contextMessageAmplification: firstMessageBytes && firstMessageBytes > 0
      ? totalMessageBytes / firstMessageBytes
      : null
  }
}

export function auditWebLiveAgentNetwork({
  attempts,
  profile,
  expectedAttempts,
  expectedImageDeliveries,
  expectedImageToolCallIds,
  expectedImageDeliveryCounts
}: {
  attempts: WebLiveAgentNetworkAttempt[]
  profile: WebLiveAgentProfile
  expectedAttempts: number | null
  expectedImageDeliveries?: number | WebLiveAgentImageDelivery[]
  expectedImageToolCallIds?: string[]
  expectedImageDeliveryCounts?: Record<string, number>
}): string[] {
  const issues: string[] = []
  if (expectedAttempts !== null && attempts.length !== expectedAttempts) {
    issues.push(
      `network trace has ${attempts.length} attempts; session reports ${expectedAttempts}`
    )
  }
  for (const attempt of attempts) {
    const response = attempt.response
    if (!response) issues.push(`network attempt ${attempt.index} has no response`)
    else {
      if (response.status !== 200) {
        issues.push(`network attempt ${attempt.index} returned HTTP ${response.status}`)
      }
      if (response.error) {
        issues.push(`network attempt ${attempt.index} trace failed: ${response.error}`)
      }
    }
    if (profile === 'production-default') {
      if (attempt.request.thinking !== null ||
        attempt.request.reasoningEffort !== null) {
        issues.push(`network attempt ${attempt.index} did not preserve API defaults`)
      }
    } else if (attempt.request.thinking !== 'enabled' ||
      attempt.request.reasoningEffort !== 'low') {
      issues.push(`network attempt ${attempt.index} did not use low reasoning effort`)
    }
  }
  if (expectedImageDeliveries !== undefined) {
    const expectedCount = typeof expectedImageDeliveries === 'number'
      ? expectedImageDeliveries
      : expectedImageDeliveries.reduce((total, delivery) => total + delivery.imageCount, 0)
    const expectedById = typeof expectedImageDeliveries === 'number'
      ? expectedImageToolCallIds
        ? new Map(expectedImageToolCallIds.map((toolCallId) => [
          toolCallId,
          expectedImageDeliveryCounts?.[toolCallId] ?? 1
        ]))
        : null
      : new Map(expectedImageDeliveries.map((delivery) => [delivery.toolCallId, delivery.imageCount]))
    const deliveredImages = attempts.reduce(
      (total, attempt) => total + attempt.request.imageCount,
      0
    )
    const delivered = attempts.flatMap((attempt) =>
      attempt.request.imageDeliveries ?? attempt.request.imageToolCallIds.map((toolCallId) => ({
        toolCallId,
        imageCount: 1
      }))
    )
    const deliveredLabelImages = delivered.reduce(
      (total, delivery) => total + delivery.imageCount,
      0
    )
    if (deliveredImages !== deliveredLabelImages) {
      issues.push(
        `network image labels account for ${deliveredLabelImages} image part(s), ` +
        `but requests contain ${deliveredImages}`
      )
    }
    if (deliveredImages !== expectedCount) {
      issues.push(
        `network requests delivered ${deliveredImages} image part(s); ` +
        `render receipts report ${expectedCount}`
      )
    }
    const deliveredIds = delivered.map(({ toolCallId }) => toolCallId)
    if (new Set(deliveredIds).size !== deliveredIds.length) {
      issues.push('network requests replayed a tool image delivery')
    }
    const deliveredById = new Map(delivered.map((delivery) => [delivery.toolCallId, delivery.imageCount]))
    if (expectedById !== null && (expectedById.size !== deliveredById.size ||
      [...expectedById].some(([id, count]) => deliveredById.get(id) !== count))) {
      issues.push('network tool image labels do not match session delivery receipts')
    }
  }
  return issues
}
