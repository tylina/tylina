import { z } from 'zod'

export interface ToolResult {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>
  structuredContent?: object
  isError?: boolean
}
export interface ToolAnnotations {
  title: string; readOnlyHint: boolean; destructiveHint: boolean; idempotentHint: boolean; openWorldHint: boolean
}
export interface ToolInvocationContext { signal?: AbortSignal }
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
    this.entries.set(name, { name, ...configuration,
      execute: (input, context = {}) => { context.signal?.throwIfAborted(); return execute(configuration.inputSchema.parse(input), context) } })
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
    return tool.execute(input, context)
  }
}
