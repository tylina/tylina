export const DESKTOP_RUNTIME_BUILD_REVISION = 'size-optimized-v1'

export function createDesktopRuntimeBuildEnvironment(env = process.env) {
  return {
    ...env,
    CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '1',
    CARGO_PROFILE_RELEASE_LTO: 'thin',
    CARGO_PROFILE_RELEASE_PANIC: 'abort',
    CARGO_PROFILE_RELEASE_STRIP: 'symbols'
  }
}
