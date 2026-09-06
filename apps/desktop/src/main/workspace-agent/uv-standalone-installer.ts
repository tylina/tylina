import { net } from 'electron'
import { createStandaloneUvInstaller as createInstaller } from '@tylina/node-runtime/uv-installer'
export { createUvInstallerPlan } from '@tylina/node-runtime/uv-installer'

export function createStandaloneUvInstaller(options: { platform: NodeJS.Platform; env?: NodeJS.ProcessEnv }) {
  return createInstaller({ ...options, fetchInstaller: (url, request) =>
    net.fetch(url, { ...request, bypassCustomProtocolHandlers: true }) })
}
