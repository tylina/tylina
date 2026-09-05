import { diff3Merge } from 'node-diff3'
import { decodeEditableUtf8Text } from '@tylina/editor-host/workspace-text-content'
import { gitObject, gitTreeObjects, type GitFile, type GitObject } from './objects'

export interface GitMergeConflict {
  path: string
  kind: 'content' | 'binary' | 'delete-modify' | 'file-directory'
  base: GitFile[]
  local: GitFile[]
  remote: GitFile[]
  suggestion?: string
}
export interface GitTreeMerge {
  files: GitFile[]
  objects: GitObject[]
  conflicts: GitMergeConflict[]
}
export type GitMergeChoice = 'local' | 'remote' | 'base' | { text: string }

/** Plan only: neither conflict markers nor an incomplete merge enter the working copy. */
export async function mergeGitTrees(input: { base: GitFile[]; local: GitFile[]; remote: GitFile[] },
  readBlob: (oid: string) => Promise<Uint8Array<ArrayBuffer>>, signal: AbortSignal): Promise<GitTreeMerge> {
  // Validate each tree independently before deriving a combined file set.
  await Promise.all([gitTreeObjects(input.base), gitTreeObjects(input.local), gitTreeObjects(input.remote)])
  const maps = { base: new Map(input.base.map((file) => [file.path, file])),
    local: new Map(input.local.map((file) => [file.path, file])), remote: new Map(input.remote.map((file) => [file.path, file])) }
  const result: GitTreeMerge = { files: [], objects: [], conflicts: [] }
  const same = (left?: GitFile, right?: GitFile) => left?.sha === right?.sha && left?.mode === right?.mode
  for (const path of [...new Set([...maps.base.keys(), ...maps.local.keys(), ...maps.remote.keys()])].sort()) {
    signal.throwIfAborted()
    const base = maps.base.get(path), local = maps.local.get(path), remote = maps.remote.get(path)
    const add = (file?: GitFile) => { if (file) result.files.push(file) }
    const conflict = (kind: GitMergeConflict['kind']) => result.conflicts.push({ path, kind,
      base: base ? [base] : [], local: local ? [local] : [], remote: remote ? [remote] : [] })
    if (same(local, remote)) { add(local); continue }
    if (same(base, local)) { add(remote); continue }
    if (same(base, remote)) { add(local); continue }
    if (!local || !remote) { conflict('delete-modify'); continue }
    const mode = local.mode === remote.mode ? local.mode : base?.mode === local.mode ? remote.mode
      : base?.mode === remote.mode ? local.mode : null
    if (!mode) { conflict('content'); continue }
    if (local.sha === remote.sha) { add({ ...local, mode }); continue }
    if (local.sha === base?.sha) { add({ ...remote, mode }); continue }
    if (remote.sha === base?.sha) { add({ ...local, mode }); continue }
    const [original, ours, theirs] = await Promise.all([base ? readBlob(base.sha) : new Uint8Array(), readBlob(local.sha), readBlob(remote.sha)])
    signal.throwIfAborted()
    const before = decodeEditableUtf8Text(original, path), left = decodeEditableUtf8Text(ours, path), right = decodeEditableUtf8Text(theirs, path)
    if (before === null || left === null || right === null) { conflict('binary'); continue }
    const merged = diff3Merge(lines(left), lines(before), lines(right), { excludeFalseConflicts: true })
    if (merged.some((part) => part.conflict)) {
      conflict('content')
      result.conflicts.at(-1)!.suggestion = merged.flatMap((part) => part.ok ?? part.conflict!.a).join('')
      continue
    }
    const bytes = new TextEncoder().encode(merged.flatMap((part) => part.ok ?? []).join(''))
    const object = await gitObject('blob', bytes)
    result.objects.push(object); add({ path, sha: object.oid, mode })
  }
  // A file and a directory at the same path form one conflict, not competing per-file choices.
  const paths = new Set([...result.files.map((file) => file.path), ...result.conflicts.map((conflict) => conflict.path)])
  const directories = new Set<string>()
  for (const path of paths) {
    const segments = path.split('/')
    for (let count = 1; count < segments.length; count++) {
      const parent = segments.slice(0, count).join('/')
      if (paths.has(parent)) directories.add(parent)
    }
  }
  const outer = [...directories].filter((path) => ![...directories].some((other) => other !== path && within(other, path)))
  for (const path of outer) {
    result.files = result.files.filter((file) => !within(path, file.path))
    result.conflicts = result.conflicts.filter((conflict) => !within(path, conflict.path))
    result.conflicts.push({ path, kind: 'file-directory', base: input.base.filter((file) => within(path, file.path)),
      local: input.local.filter((file) => within(path, file.path)), remote: input.remote.filter((file) => within(path, file.path)) })
  }
  result.conflicts.sort((a, b) => a.path.localeCompare(b.path))
  signal.throwIfAborted()
  return result
}

export async function resolveGitTreeMerge(merge: GitTreeMerge, choices: Readonly<Record<string, GitMergeChoice>>): Promise<{ files: GitFile[]; objects: GitObject[] }> {
  const files = [...merge.files], objects = [...merge.objects]
  for (const conflict of merge.conflicts) {
    const choice = choices[conflict.path]
    if (choice && typeof choice === 'object' && typeof choice.text === 'string' && conflict.suggestion !== undefined) {
      const object = await gitObject('blob', new TextEncoder().encode(choice.text))
      objects.push(object)
      const mode = conflict.local[0].mode === conflict.base[0]?.mode ? conflict.remote[0].mode : conflict.local[0].mode
      files.push({ path: conflict.path, sha: object.oid, mode })
    } else if (choice === 'local' || choice === 'remote' || choice === 'base') files.push(...conflict[choice])
    else throw new Error(`Resolve the conflict in ${conflict.path}`)
  }
  await gitTreeObjects(files)
  return { files, objects }
}
function within(parent: string, path: string): boolean { return path === parent || path.startsWith(`${parent}/`) }
/** Preserve each line ending, BOM and missing final newline; no whitespace normalization. */
function lines(text: string): string[] {
  const parts = text.split('\n')
  return parts.flatMap((part, index) => index < parts.length - 1 ? [`${part}\n`] : part ? [part] : [])
}
