/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Base URL of the API; empty or unset means same origin (dev proxy). */
  readonly VITE_API_URL?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** Frontend version from package.json, injected by Vite (see vite.config.ts). */
declare const __APP_VERSION__: string
