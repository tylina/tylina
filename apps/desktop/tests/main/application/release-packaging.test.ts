import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, test } from 'vitest'

import desktopPackage from '../../../package.json'

const releaseWorkflowPath = fileURLToPath(
  new URL('../../../../../.github/workflows/release.yml', import.meta.url)
)
const adhocEntitlementsPath = fileURLToPath(
  new URL('../../../resources/entitlements.mac.adhoc.plist', import.meta.url)
)
const electronBuilderConfigPath = fileURLToPath(
  new URL('../../../electron-builder.yml', import.meta.url)
)

describe('desktop release packaging', () => {
  test('ad-hoc signs and verifies macOS bundles when release credentials are absent', () => {
    const workflow = readFileSync(releaseWorkflowPath, 'utf8')
    const entitlements = readFileSync(adhocEntitlementsPath, 'utf8')

    expect(workflow).toContain('-c.mac.identity=-')
    expect(workflow).toContain('codesign --verify --deep --strict')
    expect(entitlements).toContain('com.apple.security.cs.allow-jit')
    expect(entitlements).toContain('com.apple.security.cs.disable-library-validation')
  })

  test('audits release size and loads the packaged native terminal module', () => {
    const workflow = readFileSync(releaseWorkflowPath, 'utf8')

    expect(workflow).toContain(
      'pnpm audit:desktop-package -- --require-artifact'
    )
    expect(workflow).toContain(
      'node benchmarks/electron/packaged-terminal-smoke.mjs'
    )
  })

  test('verifies packaged MCP on every platform with a virtual display on Linux', () => {
    const workflow = readFileSync(releaseWorkflowPath, 'utf8')

    expect(workflow).toContain("if: matrix.platform != 'Linux'")
    expect(workflow).toContain("if: matrix.platform == 'Linux'")
    expect(workflow).toContain('run: node benchmarks/electron/packaged-mcp-smoke.mjs')
    expect(workflow).toContain('run: xvfb-run -a node benchmarks/electron/packaged-mcp-smoke.mjs')
  })

  test('packages only dependencies that must remain as physical runtime files', () => {
    expect(desktopPackage.dependencies).toEqual({
      '@napi-rs/canvas': '1.0.9',
      'node-pty': '1.2.0-beta.14'
    })
    expect(desktopPackage.devDependencies).toMatchObject({
      '@agentclientprotocol/codex-acp': '1.1.7',
      '@modelcontextprotocol/client': '2.0.0',
      '@modelcontextprotocol/server': '2.0.0',
      '@tylina/document-intelligence': 'workspace:*',
      'monaco-editor': '0.55.1',
      'onnxruntime-web': '1.17.1',
      'react': '^19.2.7'
    })

    const config = readFileSync(electronBuilderConfigPath, 'utf8')
    expect(config).toContain('from: node_modules/@agentclientprotocol/codex-acp')
    expect(config).toContain('to: agents/codex-acp')
    expect(config).not.toContain('node_modules/@openai/codex')
    expect(config).toContain('out/renderer/ocr/tesseract/**/*')
    expect(config).toContain('node_modules/@napi-rs/canvas/**/*')
    expect(config).toContain('node_modules/@napi-rs/canvas-*/**/*')
  })

  test('keeps only supported UI locales in packaged Electron', () => {
    const config = readFileSync(electronBuilderConfigPath, 'utf8')

    expect(config).toContain('compression: maximum')
    expect(config).toContain('electronLanguages:')
    expect(config).toContain('  - en')
    expect(config).toContain('  - zh_CN')
    expect(config).toContain('  - zh_TW')
  })
})
