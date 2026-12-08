import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const SERVER = `http://127.0.0.1:${process.env.PORT ?? 4317}`;

/**
 * Excalidraw loads its hand-drawn fonts from esm.sh unless `EXCALIDRAW_ASSET_PATH` points at a
 * local copy. Serve them from node_modules in dev and copy them into the build, so the
 * whiteboard works offline and makes no third-party requests.
 */
const EXCALIDRAW_BASE = '/excalidraw-assets/'; // also set in features/workspace/whiteboard
function excalidrawAssets(): Plugin {
  const src = fileURLToPath(new URL('../../node_modules/@excalidraw/excalidraw/dist/prod', import.meta.url));
  let outDir = 'dist';
  return {
    name: 'excalidraw-assets',
    configResolved: (c) => void (outDir = path.resolve(c.root, c.build.outDir)),
    configureServer(server) {
      server.middlewares.use(EXCALIDRAW_BASE, (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]!).replace(/^\/+/, '');
        const file = path.resolve(src, rel);
        if (!rel.startsWith('fonts/') || !file.startsWith(src + path.sep) || !fs.existsSync(file))
          return next();
        res.setHeader('Content-Type', file.endsWith('.woff2') ? 'font/woff2' : 'application/octet-stream');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        fs.createReadStream(file).pipe(res);
      });
    },
    writeBundle() {
      fs.cpSync(path.join(src, 'fonts'), path.join(outDir, EXCALIDRAW_BASE, 'fonts'), { recursive: true });
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), excalidrawAssets()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  worker: { format: 'es' },
  // The workspace libraries load lazily; pre-bundle them up front so the dev server never has to
  // re-optimise (and reload the page) in the middle of an interview.
  optimizeDeps: {
    include: [
      '@monaco-editor/react',
      'monaco-editor/editor/editor.api',
      'monaco-editor/features/register.all',
      'monaco-editor/languages/definitions/register.all',
      'mermaid',
      'shiki/core',
      'shiki/engine/javascript',
      'shiki/langs',
      '@excalidraw/excalidraw',
    ],
  },
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': SERVER,
      '/ws': { target: SERVER.replace('http', 'ws'), ws: true },
    },
  },
});
