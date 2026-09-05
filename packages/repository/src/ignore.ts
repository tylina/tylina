import ignore, { type Ignore } from 'ignore'

/** Evaluate nested .gitignore files from root to leaf, including excluded parent directories. */
export function gitIgnore(files: { path: string; text: string }[]): (path: string) => boolean {
  const rules = new Map<string, Ignore>()
  for (const file of files) {
    const segments = file.path.split('/')
    if (segments.pop() === '.gitignore') rules.set(segments.join('/'), ignore({ ignorecase: false }).add(file.text))
  }
  return (path) => {
    const segments = path.split('/')
    for (let end = 1; end <= segments.length; end++) {
      let ignored = false
      for (let base = 0; base < end; base++) {
        const matcher = rules.get(segments.slice(0, base).join('/'))
        if (!matcher) continue
        const result = matcher.test(segments.slice(base, end).join('/') + (end < segments.length ? '/' : ''))
        if (result.ignored) ignored = true
        else if (result.unignored) ignored = false
      }
      if (ignored) return true
    }
    return false
  }
}
