import { execFileSync } from 'node:child_process'

export function sampleElectronProcessMemory(
  rootPid,
  {
    platform = process.platform,
    readProcessTable = () => readSystemProcessTable(platform)
  } = {}
) {
  if (!Number.isInteger(rootPid) || rootPid <= 0) {
    throw new Error('Electron memory sampling requires a positive root pid')
  }
  const records = readProcessTable()
  const tree = collectProcessTree(records, rootPid)
  if (tree.length === 0) {
    throw new Error(`Electron process tree ${rootPid} was not found`)
  }

  const rssBytesByRole = {}
  for (const record of tree) {
    const role = classifyElectronProcess(record, rootPid)
    rssBytesByRole[role] =
      (rssBytesByRole[role] ?? 0) + record.rssBytes
  }
  return {
    totalRssBytes: tree.reduce(
      (total, record) => total + record.rssBytes,
      0
    ),
    processCount: tree.length,
    rssBytesByRole
  }
}

export function parsePosixProcessTable(output) {
  return output
    .split(/\r?\n/u)
    .map((line) => {
      const match = line.match(
        /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(.*)$/u
      )
      if (!match) return null
      return {
        pid: Number(match[1]),
        parentPid: Number(match[2]),
        rssBytes: Number(match[3]) * 1024,
        command: match[4]
      }
    })
    .filter((record) => record !== null)
}

export function collectProcessTree(records, rootPid) {
  const childrenByParent = new Map()
  for (const record of records) {
    const children = childrenByParent.get(record.parentPid) ?? []
    children.push(record)
    childrenByParent.set(record.parentPid, children)
  }

  const root = records.find((record) => record.pid === rootPid)
  if (!root) return []
  const result = []
  const pending = [root]
  const visited = new Set()
  while (pending.length > 0) {
    const record = pending.shift()
    if (!record || visited.has(record.pid)) continue
    visited.add(record.pid)
    result.push(record)
    pending.push(...(childrenByParent.get(record.pid) ?? []))
  }
  return result
}

export function classifyElectronProcess(record, rootPid) {
  const command = record.command ?? ''
  if (command.includes('tylina-tinymist')) return 'sidecar'
  if (/(?:^|[\\/])tinymist(?:\.exe)?(?:\s|$)/iu.test(command)) return 'lsp'
  if (command.includes('--type=renderer')) return 'renderer'
  if (command.includes('--type=gpu-process')) return 'gpu'
  if (command.includes('--type=utility')) return 'utility'
  if (
    command.includes('Electron.app/Contents/MacOS/Electron') ||
    /(?:^|[\\/])electron(?:\.exe)?(?:\s|$)/iu.test(command)
  ) {
    return 'electron-main'
  }
  if (command.includes('electron-vite')) return 'dev-server'
  return record.pid === rootPid ? 'launcher' : 'other'
}

function readSystemProcessTable(platform) {
  if (platform === 'win32') {
    return readWindowsProcessTable()
  }
  const output = execFileSync(
    'ps',
    ['-axo', 'pid=,ppid=,rss=,command='],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  )
  return parsePosixProcessTable(output)
}

function readWindowsProcessTable() {
  const script = [
    'Get-CimInstance Win32_Process',
    'Select-Object ProcessId,ParentProcessId,WorkingSetSize,Name,CommandLine',
    'ConvertTo-Json -Compress'
  ].join(' | ')
  const output = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', script],
    { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }
  ).trim()
  if (!output) return []
  const parsed = JSON.parse(output)
  const rows = Array.isArray(parsed) ? parsed : [parsed]
  return rows.map((row) => ({
    pid: Number(row.ProcessId),
    parentPid: Number(row.ParentProcessId),
    rssBytes: Number(row.WorkingSetSize),
    command: row.CommandLine || row.Name || ''
  }))
}
