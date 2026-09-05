import { spawn } from 'node:child_process'

import type { SidecarRequest } from '../protocol/sidecar-request'

export function runSidecarProcess({
  command,
  args,
  cwd,
  request
}: {
  command: string
  args: string[]
  cwd?: string
  request: SidecarRequest
}): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    let stdout = ''
    let stderr = ''
    let settled = false

    const fail = (error: Error): void => {
      if (settled) {
        return
      }
      settled = true
      reject(error)
    }

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk
    })
    child.on('error', fail)
    child.on('close', (code: number | null, signal: string | null) => {
      if (settled) {
        return
      }

      if (code !== 0) {
        fail(
          new Error(
            `Tinymist sidecar exited with ${formatExitStatus(code, signal)}\n${stderr.trim()}`
          )
        )
        return
      }

      try {
        const parsed = JSON.parse(stdout)
        settled = true
        resolve(parsed)
      } catch (error) {
        fail(new Error(`Tinymist sidecar returned invalid JSON: ${String(error)}`))
      }
    })
    child.stdin.on('error', fail)
    child.stdin.end(JSON.stringify(request))
  })
}

function formatExitStatus(code: number | null, signal: string | null): string {
  if (code !== null) {
    return `code ${code}`
  }

  return `signal ${signal ?? 'unknown'}`
}
