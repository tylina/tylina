import { readBenchmarkResultLine } from './report.mjs'

export function createBenchmarkSuiteOutputParser({ onOutput, onResult }) {
  let buffer = ''

  function emit(line, ending = '') {
    const result = readBenchmarkResultLine(line)
    if (result) {
      onResult(result)
      return
    }
    onOutput(`${line}${ending}`)
  }

  return {
    push(chunk) {
      buffer += chunk
      for (;;) {
        const lineEnd = buffer.indexOf('\n')
        if (lineEnd < 0) return
        emit(buffer.slice(0, lineEnd), '\n')
        buffer = buffer.slice(lineEnd + 1)
      }
    },
    finish() {
      if (buffer) emit(buffer)
      buffer = ''
    }
  }
}
