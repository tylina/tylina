import { createPnpmCommand } from '../lib/suite-command.mjs'

export function createElectronViteCommand({
  mode,
  remoteDebuggingPort,
  appArguments = []
}) {
  if (mode !== 'dev' && mode !== 'preview') {
    throw new Error('Electron Vite mode must be dev or preview')
  }
  if (
    !Number.isSafeInteger(remoteDebuggingPort) ||
    remoteDebuggingPort < 1 ||
    remoteDebuggingPort > 65_535
  ) {
    throw new Error('Electron DevTools port must be a valid TCP port')
  }

  return createPnpmCommand([
    '--filter',
    '@tylina/desktop',
    'exec',
    'electron-vite',
    mode,
    ...(mode === 'preview' ? ['--skipBuild'] : []),
    '--',
    `--remote-debugging-port=${remoteDebuggingPort}`,
    ...appArguments
  ])
}
