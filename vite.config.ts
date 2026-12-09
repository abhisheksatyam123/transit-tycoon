import { defineConfig, type Plugin } from 'vite';
import { cpSync } from 'node:fs';

/** The game fetches assets/opengfx/* by runtime URL, so copy the folder as-is next to the bundle. */
const copyGameAssets = (): Plugin => ({
  name: 'tt-copy-assets',
  apply: 'build',
  closeBundle() { cpSync('assets', 'dist-vite/assets', { recursive: true }); },
});

// Dev: `bun server.js` (5173, multiplayer WS + API) and `bunx vite --port 5174` side by side.
const BUN = process.env.TT_BUN_URL || 'http://localhost:5173';
export default defineConfig({
  root: '.',
  publicDir: false,
  plugins: [copyGameAssets()],
  server: {
    port: 5174,
    proxy: {
      '/ws': { target: BUN, ws: true, changeOrigin: true },
      '/api': { target: BUN, changeOrigin: true },
      '/telemetry': { target: BUN, changeOrigin: true },
    },
  },
  build: { outDir: 'dist-vite', assetsDir: 'vite-assets', emptyOutDir: true, target: 'es2022', sourcemap: true },
});
