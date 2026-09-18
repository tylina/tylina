import { z } from 'zod'
import { batchDependencyError, type ToolBatchCall } from './batch-dependencies'

export interface ToolResult {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>
  structuredContent?: object
  isError?: boolean
  /** Host-only MCP metadata. It is not rendered into model-facing tool content. */
  _meta?: Record<string, unknown>
}
export interface ToolAnnotations {
  title: string; readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean
}
export interface ToolInvocationContext {
  signal?: AbortSignal
  /** Calls emitted in the current model response, when the host can observe them. */
  batch?: { calls: readonly ToolBatchCall[]; currentIndex: number }
}
export type PortableToolInputSchema = Exclude<
  Parameters<typeof z.fromJSONSchema>[0],
  boolean
>
export interface ToolDefinition {
  name: string
  description: string
  inputSchema: PortableToolInputSchema
  annotations: ToolAnnotations
}
export interface RegisteredTool {
  name: string
  description: string
  inputSchema: z.ZodObject
  annotations: ToolAnnotations
  execute(input: unknown, context?: ToolInvocationContext): Promise<ToolResult>
}

/** One validated catalog drives MCP registration and browser function calling. */
export class ToolRegistry {
  private readonly entries = new Map<string, RegisteredTool>()
  registerTool<Schema extends z.ZodObject>(name: string, configuration: {
    description: string; inputSchema: Schema; annotations: ToolAnnotations
  }, execute: (input: z.output<Schema>, context: ToolInvocationContext) => Promise<ToolResult>): void {
    if (this.entries.has(name)) throw new Error(`Tool already registered: ${name}`)
    const inputSchema = configuration.inputSchema.strict()
    this.entries.set(name, { name, ...configuration, inputSchema,
      execute: async (input, context = {}) => {
        context.signal?.throwIfAborted()
        try {
          return await execute(
            inputSchema.parse(input) as z.output<Schema>,
            context
          )
        } catch (error) {
          if (error instanceof z.ZodError) throw readableInputError(error)
          throw error
        }
      } })
  }
  tools(): RegisteredTool[] { return [...this.entries.values()] }
  definitions(): ToolDefinition[] {
    return this.tools().map(({ name, description, inputSchema, annotations }) => {
      const schema = z.toJSONSchema(inputSchema, { io: 'input' })
      // Zod attaches non-enumerable Standard Schema functions. Transports receive only the JSON Schema data.
      const portable = JSON.parse(JSON.stringify(schema)) as PortableToolInputSchema
      return { name, description, inputSchema: portable, annotations }
    })
  }
  async call(name: string, input: unknown, context?: ToolInvocationContext): Promise<ToolResult> {
    const tool = this.entries.get(name)
    if (!tool) throw new Error(`Unknown Tylina tool: ${name}`)
    const dependencyError = context?.batch
      ? batchDependencyError(context.batch.calls, context.batch.currentIndex)
      : null
    if (dependencyError) {
      return { isError: true, content: [{ type: 'text', text: `Tool deferred: ${dependencyError}` }] }
    }
    return await tool.execute(input, context)
  }
}

function readableInputError(error: z.ZodError): Error {
  const issues = error.issues.slice(0, 12).map((issue) => {
    const path = issue.path.length
      ? issue.path.reduce<string>((rendered, part) => typeof part === 'number'
        ? `${rendered}[${part}]`
        : `${rendered}${rendered ? '.' : ''}${String(part)}`, '')
      : 'arguments'
    return boundedErrorText(`${path}: ${issue.message}`, 512)
  })
  if (error.issues.length > issues.length) {
    issues.push(`${error.issues.length - issues.length} additional issue(s) omitted`)
  }
  return new Error(boundedErrorText(`Invalid tool arguments. ${issues.join('; ')}`, 4_096))
}

function boundedErrorText(value: string, limit: number): string {
  if (value.length <= limit) return value
  const suffix = '… [truncated]'
  return value.slice(0, limit - suffix.length) + suffix
}
