/// <reference types="vite/client" />

declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** Base URL of the Vision API. Empty = same origin (nginx / Vite proxy). */
  readonly VITE_API_URL?: string;
}
