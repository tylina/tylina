import { spawn } from 'node:child_process'
import { access, mkdir, readFile, rename } from 'node:fs/promises'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const desktopRootPath = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const scenariosRootPath = join(
  desktopRootPath,
  '..',
  '..',
  'integrations',
  'tylina-skill',
  'skills',
  '_shared',
  'scenarios'
)
const previewRootPath = join(
  desktopRootPath,
  '..',
  '..',
  'integrations',
  'tylina-skill',
  'resources',
  'template-previews',
  'scenarios'
)
const typstCommand = process.env.TYLINA_TYPST_BIN?.trim() || 'typst'
const previewCreationTimestamp = '1785628800'
const concurrency = readPositiveInteger(
  process.env.TYLINA_SCENARIO_PREVIEW_CONCURRENCY,
  2
)
const scenarioPpi = {
  academic: 48,
  cv: 60,
  education: 48,
  longform: 48,
  poster: 20,
  'social-cover': 36,
  tables: 48,
  'theorem-proof': 48
}

const catalog = JSON.parse(await readFile(join(scenariosRootPath, 'index.json'), 'utf8'))
const templates = []
for (const scenarioDefinition of catalog.scenarios ?? []) {
  const scenario = scenarioDefinition?.id
  if (!Object.hasOwn(scenarioPpi, scenario)) continue
  const indexPath = resolveContainedPath(scenariosRootPath, scenarioDefinition.index)
  const index = JSON.parse(await readFile(indexPath, 'utf8'))
  if (index.scenario !== scenario) {
    throw new Error(`Scenario index mismatch: ${scenario}`)
  }
  for (const entry of index.entries ?? []) {
    if (!isPortableSegment(entry?.id) || typeof entry?.entry !== 'string') continue
    const sourcePath = resolveContainedPath(join(scenariosRootPath, scenario), entry.entry)
    if (!await pathExists(sourcePath)) continue
    templates.push({
      sourceDirPath: dirname(sourcePath),
      sourceName: sourcePath.slice(dirname(sourcePath).length + 1),
      outputPath: join(previewRootPath, scenario, `${entry.id}.png`),
      label: `${scenario}/${entry.id}`,
      ppi: scenarioPpi[scenario]
    })
  }
}

templates.sort((left, right) => left.label.localeCompare(right.label, 'en'))
let nextIndex = 0
let completed = 0
const failures = []

await Promise.all(Array.from(
  { length: Math.min(concurrency, templates.length) },
  async () => {
    while (nextIndex < templates.length) {
      const template = templates[nextIndex]
      nextIndex += 1
      try {
        await renderTemplate(template)
        completed += 1
        process.stdout.write(`Rendered ${completed}/${templates.length}: ${template.label}\n`)
      } catch (error) {
        failures.push(`${template.label}: ${formatError(error)}`)
      }
    }
  }
))

if (failures.length > 0) {
  throw new Error(`Failed to render ${failures.length} scenario templates:\n${failures.join('\n')}`)
}

process.stdout.write(`Rendered ${templates.length} bundled scenario template previews.\n`)

async function renderTemplate({ sourceDirPath, sourceName, outputPath, ppi }) {
  await mkdir(dirname(outputPath), { recursive: true })
  const temporaryPath = `${outputPath}.tmp-${process.pid}.png`
  await execute(typstCommand, [
    'compile',
    '--pages',
    '1',
    '--ppi',
    String(ppi),
    '--creation-timestamp',
    previewCreationTimestamp,
    sourceName,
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

function resolveContainedPath(rootPath, portablePath) {
  if (typeof portablePath !== 'string' || portablePath.length === 0) {
    throw new Error('Scenario catalog contains an invalid path')
  }
  const candidatePath = resolve(rootPath, ...portablePath.split('/'))
  const relativePath = relative(rootPath, candidatePath)
  if (isAbsolute(relativePath) || relativePath === '..' || relativePath.startsWith(`..${sep}`)) {
    throw new Error(`Scenario catalog path escapes its root: ${portablePath}`)
  }
  return candidatePath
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
  return typeof value === 'string' &&
    value !== '.' &&
    value !== '..' &&
    !value.includes('/') &&
    !value.includes('\\')
}

function readPositiveInteger(value, fallback) {
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : fallback
}

function formatError(error) {
  return error instanceof Error ? error.message : String(error)
}
