import { defineConfig } from 'vite';

export default defineConfig({
  // Relative asset paths: the game is served from a sub-path on GitHub Pages
  // (https://<user>.github.io/tablet-fps/).
  base: './',
  // Bind IPv4 explicitly: the default `localhost` binds ::1 only on macOS,
  // which the capture harness (127.0.0.1) cannot reach.
  // `hmr: false` when the capture harness owns the server (OW_NO_HMR=1): a file
  // saved by a concurrently-working agent otherwise reloads the page mid-capture
  // and playwright fails with "Execution context was destroyed".
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    hmr: process.env.OW_NO_HMR ? false : undefined,
  },
  preview: { host: '127.0.0.1' },
  build: {
    target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 4096,
    // The base guns ship as their own chunk; map props and skin models are already one chunk per file, fetched on demand (claude.ai artifacts take at most 16 MB a file).
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.endsWith('/weapons/models/guns.json')) return 'guns';
        },
      },
    },
  },
  // Large binary game assets served verbatim.
  assetsInclude: ['**/*.ktx2', '**/*.hdr', '**/*.exr', '**/*.bin', '**/*.glb'],
});
