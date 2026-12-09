import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const buildTarget = (process.env.VITE_BUILD_TARGET ?? 'all').trim().toLowerCase();
  const outDir =
    buildTarget === 'public'
      ? path.resolve(__dirname, 'dist/public')
      : buildTarget === 'admin'
        ? path.resolve(__dirname, 'dist/admin')
        : path.resolve(__dirname, 'dist');

  const input: Record<string, string> =
    buildTarget === 'public'
      ? {public: path.resolve(__dirname, 'index.html')}
      : buildTarget === 'admin'
        ? {admin: path.resolve(__dirname, 'admin.html')}
        : {
            public: path.resolve(__dirname, 'index.html'),
            admin: path.resolve(__dirname, 'admin.html'),
          };

  return {
    plugins: [
      react(),
      tailwindcss(),
      // Prepare isolated build artifacts (copy public assets and Cloudflare Pages SPA/header files).
      {
        name: 'prepare-portal-build-artifacts',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error || !fs.existsSync(outDir)) {
            return;
          }

          if (buildTarget !== 'admin') {
            const srcAssets = path.resolve(__dirname, 'src/assets');
            const destAssets = path.resolve(outDir, 'src/assets');
            if (fs.existsSync(srcAssets)) {
              fs.cpSync(srcAssets, destAssets, {recursive: true, force: true});
            }
          }

          if (buildTarget === 'admin') {
            const builtAdminHtml = path.resolve(outDir, 'admin.html');
            const cfSpaIndexHtml = path.resolve(outDir, 'index.html');
            if (fs.existsSync(builtAdminHtml)) {
              fs.copyFileSync(builtAdminHtml, cfSpaIndexHtml);
            }
            fs.writeFileSync(
              path.resolve(outDir, '_headers'),
              [
                '/*',
                '  X-Robots-Tag: noindex, nofollow',
                '  X-Content-Type-Options: nosniff',
                '  Referrer-Policy: strict-origin-when-cross-origin',
                '  X-Frame-Options: DENY',
                '',
              ].join('\n'),
              'utf-8',
            );
          } else if (buildTarget === 'public') {
            fs.writeFileSync(
              path.resolve(outDir, '_headers'),
              [
                '/*',
                '  X-Content-Type-Options: nosniff',
                '  Referrer-Policy: strict-origin-when-cross-origin',
                '',
              ].join('\n'),
              'utf-8',
            );
          }
        },
      },
    ],
    build: {
      outDir,
      emptyOutDir: true,
      rollupOptions: {
        input,
      },
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      allowedHosts: [
        '.rentcam.com',
        '.run.app',
        'admin.localhost',
        'localhost',
        '127.0.0.1',
      ],
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});
