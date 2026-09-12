import { spawn } from 'node:child_process'
import { access, mkdir, readFile, rename } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopRootPath = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const themesRootPath = join(
  desktopRootPath,
  '..',
  '..',
  'integrations',
  'tylina-skill',
  'skills',
  '_shared',
  'slides',
  'themes'
)
const previewRootPath = join(
  desktopRootPath,
  '..',
  '..',
  'integrations',
  'tylina-skill',
  'resources',
  'template-previews',
  'slides'
)
const typstCommand = process.env.TYLINA_TYPST_BIN?.trim() || 'typst'
const previewCreationTimestamp = '1785628800'
const concurrency = readPositiveInteger(
  process.env.TYLINA_THEME_PREVIEW_CONCURRENCY,
  2
)
const tiers = [
  { directory: 'custom-canvas', tier: 'canvas' },
  { directory: 'custom-plain', tier: 'plain' },
  { directory: 'custom-rich', tier: 'rich' }
]

const themes = []
for (const { directory, tier } of tiers) {
  const index = JSON.parse(await readFile(join(themesRootPath, directory, 'index.json'), 'utf8'))
  for (const entry of index.themes ?? []) {
    if (typeof entry?.name !== 'string' || !isPortableSegment(entry.name)) continue
    const sourceDirPath = join(themesRootPath, directory, entry.name)
    if (!await hasRequiredThemeFiles(sourceDirPath)) continue
    themes.push({
      sourceDirPath,
      outputPath: join(previewRootPath, tier, `${entry.name}.png`),
      label: `${tier}/${entry.name}`
    })
  }
}

themes.sort((left, right) => left.label.localeCompare(right.label, 'en'))
let nextIndex = 0
let completed = 0
const failures = []

await Promise.all(Array.from(
  { length: Math.min(concurrency, themes.length) },
  async () => {
    while (nextIndex < themes.length) {
      const theme = themes[nextIndex]
      nextIndex += 1
      try {
        await renderTheme(theme)
        completed += 1
        process.stdout.write(`Rendered ${completed}/${themes.length}: ${theme.label}\n`)
      } catch (error) {
        failures.push(`${theme.label}: ${formatError(error)}`)
      }
    }
  }
))

if (failures.length > 0) {
  throw new Error(`Failed to render ${failures.length} slide themes:\n${failures.join('\n')}`)
}

process.stdout.write(`Rendered ${themes.length} bundled slide theme previews.\n`)

async function renderTheme({ sourceDirPath, outputPath }) {
  await mkdir(dirname(outputPath), { recursive: true })
  const temporaryPath = `${outputPath}.tmp-${process.pid}.png`
  await execute(typstCommand, [
    'compile',
    '--pages',
    '1',
    '--ppi',
    '60',
    '--creation-timestamp',
    previewCreationTimestamp,
    'demo.typ',
    temporaryPath
  ], sourceDirPath)
  await rename(temporaryPath, outputPath)
}

async function execute(command, args, cwd) {
  await new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      cwd,
      env: process.env,
      stdio: ['ignore', 'ignore', 'pipe']
    })
    let stderr = ''
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.once('error', reject)
    child.once('exit', (code, signal) => {
      if (code === 0) {
        resolvePromise()
        return
      }
      reject(new Error(
        stderr.trim() || `${command} exited with ${code ?? signal ?? 'unknown status'}`
      ))
    })
  })
}

async function hasRequiredThemeFiles(themeDirPath) {
  return (await Promise.all([
    pathExists(join(themeDirPath, 'demo.typ')),
    pathExists(join(themeDirPath, 'template.typ')),
    pathExists(join(themeDirPath, 'theme.md'))
  ])).every(Boolean)
}

async function pathExists(path) {
  try {
    await access(path)
    return true
  } catch {
    return false
  }
}

function isPortableSegment(value) {
  return value !== '.' && value !== '..' && !value.includes('/') && !value.includes('\\')
}

function readPositiveInteger(value, fallback) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error)
}
