/// <reference types="vite/client" />

/** Short commit hash, injected by vite.config.ts. */
declare const __BUILD_SHA__: string
/** Build date (YYYY-MM-DD), injected by vite.config.ts. */
declare const __BUILD_DATE__: string
/** Game version, Major.Minor.Patch.Build, read from the VERSION file by vite.config.ts. */
declare const __GAME_VERSION__: string

/** Hash of every customer and item model's contents, worked out by vite.config.ts: it moves only when a model does. */
declare const __MODELS_HASH__: string

interface Window {
  /** Set when the first frame with the environment has rendered (used by npm run shots). */
  __lombardReady?: boolean
  /** Read-only snapshot of the game state (debugging and npm run shots). */
  __lombardState?: () => import('./game/state').GameState
}
