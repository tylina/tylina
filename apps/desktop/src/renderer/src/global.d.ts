export {}

declare global {
  interface Window {
    tylina?: {
      platform: NodeJS.Platform
    }
  }
}
