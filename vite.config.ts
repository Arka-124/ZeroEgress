import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'
import fs from 'node:fs'
import path from 'node:path'
import { noEvalWawoff2Plugin } from './vite-plugins/wawoff2NoEval.ts'

const TESSDATA_LANGS = ['eng', 'spa', 'fra', 'deu'] as const;

/**
 * Content-Security-Policy for the production web build. It turns "zero egress" from
 * audited into enforced: the browser refuses every request to another origin.
 * Keep in step with app.security.csp in src-tauri/tauri.conf.json.
 * `blob:` scripts are needed because ffmpeg.wasm loads its core from a blob URL.
 */
const WEB_CSP = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "connect-src 'self' blob: data:",
  "img-src 'self' data: blob:",
  "media-src 'self' data: blob:",
  "font-src 'self' data:",
  // Inline CSS is allowed (user HTML previews and React style props need it). It cannot
  // send data out: remote stylesheets, images and fonts are still blocked below/above.
  "style-src 'self' 'unsafe-inline'",
  "frame-src 'self' blob: data:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "manifest-src 'self'",
].join('; ');

/**
 * Adds the CSP meta tag at build time only: Vite's dev server injects inline scripts
 * and styles for hot reload, which this policy would block.
 */
function webCspPlugin(): Plugin {
  return {
    name: 'zeroegress-web-csp',
    apply: 'build',
    transformIndexHtml(html) {
      // The desktop build gets its policy from tauri.conf.json instead. That one also
      // allows the app's own IPC bridge (ipc: / http://ipc.localhost), which this
      // stricter web policy would refuse. Tauri sets TAURI_ENV_PLATFORM for its builds.
      if (process.env.TAURI_ENV_PLATFORM) return html;
      return html.replace(
        '<head>',
        `<head>
    <meta http-equiv="Content-Security-Policy" content="${WEB_CSP}" />`
      );
    },
  };
}

/**
 * Serves and bundles Tesseract .traineddata.gz language models locally from node_modules
 * so OCR operates 100% air-gapped with zero external CDN requests.
 */
function localTessdataPlugin(): Plugin {
  const resolveLangFile = (lang: string) =>
    path.resolve(
      process.cwd(),
      'node_modules',
      '@tesseract.js-data',
      lang,
      '4.0.0_best_int',
      `${lang}.traineddata.gz`
    );

  return {
    name: 'zeroegress-local-tessdata',
    configureServer(server) {
      server.middlewares.use('/tessdata', (req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0].replace(/^\/+/, '');
        const match = cleanUrl.match(/^([a-z]{3})\.traineddata\.gz$/);
        if (!match) return next();
        const filePath = resolveLangFile(match[1]);
        if (!fs.existsSync(filePath)) return next();
        res.setHeader('Content-Type', 'application/gzip');
        res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        fs.createReadStream(filePath).pipe(res);
      });
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir || path.resolve(process.cwd(), 'dist');
      const tessDir = path.join(outDir, 'tessdata');
      fs.mkdirSync(tessDir, { recursive: true });
      for (const lang of TESSDATA_LANGS) {
        const srcFile = resolveLangFile(lang);
        if (fs.existsSync(srcFile)) {
          fs.copyFileSync(srcFile, path.join(tessDir, `${lang}.traineddata.gz`));
        }
      }
    },
  };
}

export default defineConfig({
  base: '/',
  plugins: [
    react(),
    tailwindcss(),
    localTessdataPlugin(),
    webCspPlugin(),
    noEvalWawoff2Plugin(),
    VitePWA({
      registerType: 'autoUpdate',
      manifest: {
        name: 'ZeroEgress - Private PDF & File Tools',
        short_name: 'ZeroEgress',
        description: '100% Client-Side Private File Utilities: Image Converter, PDF Tools, and more.',
        theme_color: '#09090b',
        background_color: '#09090b',
        display: 'standalone',
        icons: [
          {
            src: '/favicon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
          {
            src: '/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,ico,png,svg,woff2,wasm,gz}'],
        // The link-preview card is for social sites, not for offline use.
        globIgnores: ['og-image.png'],
        maximumFileSizeToCacheInBytes: 40 * 1024 * 1024,
        clientsClaim: true,
        skipWaiting: true,
        runtimeCaching: [
          {
            // Cache-First strategy for local WebAssembly binaries, FFmpeg core, and Tessdata models
            urlPattern: ({ url, sameOrigin }) =>
              sameOrigin &&
              (url.pathname.endsWith('.wasm') ||
                url.pathname.includes('/ffmpeg/') ||
                url.pathname.includes('/tessdata/')),
            handler: 'CacheFirst',
            options: {
              cacheName: 'zeroegress-wasm-cache',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 365, // 1 year
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Cache-First strategy for Web Workers
            urlPattern: ({ request, url }) =>
              request.destination === 'worker' ||
              url.pathname.includes('dataWorker') ||
              url.pathname.includes('worker'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'zeroegress-workers-cache',
              expiration: {
                maxEntries: 20,
                maxAgeSeconds: 60 * 60 * 24 * 30, // 30 days
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Cache-First strategy for typography and fonts
            urlPattern: ({ request, url }) =>
              request.destination === 'font' ||
              /\.(?:woff|woff2|eot|ttf|otf)$/.test(url.pathname),
            handler: 'CacheFirst',
            options: {
              cacheName: 'zeroegress-fonts-cache',
              expiration: {
                maxEntries: 30,
                maxAgeSeconds: 60 * 60 * 24 * 365,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
          {
            // Stale-While-Revalidate strategy for core UI script and style bundles
            urlPattern: ({ request, url }) =>
              request.destination === 'script' ||
              request.destination === 'style' ||
              /\.(?:js|css)$/.test(url.pathname),
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'zeroegress-bundles-cache',
              expiration: {
                maxEntries: 60,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
            },
          },
        ],
      },
    }),
  ],
  server: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  preview: {
    headers: {
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  },
  optimizeDeps: {
    exclude: ['@ffmpeg/ffmpeg', '@ffmpeg/util'],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id: string) {
          if (id.includes('node_modules/pdf-lib')) {
            return 'pdf-engine';
          }
          if (id.includes('node_modules/jszip')) {
            return 'zip-engine';
          }
          if (id.includes('@ffmpeg/ffmpeg') || id.includes('@ffmpeg/util')) {
            return 'ffmpeg-core';
          }
        },
      },
    },
  },
})

