/// <reference types="vite/client" />

declare const __TYLINA_TYPST_VERSION__: string

declare module '*.css' {
  const stylesheet: string
  export default stylesheet
}
