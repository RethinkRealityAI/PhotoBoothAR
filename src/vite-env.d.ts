/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  readonly VITE_ADMIN_PASSCODE: string;
  readonly VITE_EVENT?: string;
  readonly VITE_TURNSTILE_SITE_KEY?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

// The package ships no types; lib/voiceFilter.ts narrows the module itself.
declare module '@jitsi/rnnoise-wasm/dist/rnnoise.js' {
  const create: (opts: { locateFile?: () => string; wasmBinary?: ArrayBuffer | Uint8Array }) => Promise<unknown>;
  export default create;
}
