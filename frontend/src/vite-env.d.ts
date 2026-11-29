/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the API; empty or unset means same origin (dev proxy). */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
