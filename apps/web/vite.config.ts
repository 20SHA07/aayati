import { sites } from '@openai/sites-vite-plugin';
import tailwindcss from '@tailwindcss/postcss';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vinext from 'vinext';
import { defineConfig, type Plugin } from 'vite';
import hostingConfig from './.openai/hosting.json';

const SITE_CREATOR_PLACEHOLDER_DATABASE_ID =
  '00000000-0000-4000-8000-000000000000';

const { d1, r2 } = hostingConfig;

// macOS Seatbelt blocks FSEvents, so Codex previews need polling for HMR.
const isCodexSeatbeltSandbox = process.env.CODEX_SANDBOX === 'seatbelt';

// Serve the large LFS translation/tafsir assets straight from
// packages/quran-data so they stay out of public/ and the build output.
// Production hosts them via NEXT_PUBLIC_QURAN_RESOURCES_BASE or a
// HIFZ_SYNC_LARGE_ASSETS=1 build (see AGENTS.md).
const quranDataAssets = fileURLToPath(
  new URL('../../packages/quran-data/assets', import.meta.url),
);
const quranResourceDirs: Record<string, string> = {
  '/translations/': path.join(quranDataAssets, 'translations'),
  '/tafsir/': path.join(quranDataAssets, 'tafsir'),
  '/word-translations/': path.join(quranDataAssets, 'word-translations'),
};
// Catalog files are optional: a missing directory (e.g. the QUL word-by-word
// import has not run) must answer with an empty catalog instead of a 404 so
// the browser console stays clean.
const quranEmptyCatalogs: Record<string, string> = {
  '/translations/': 'translations',
  '/tafsir/': 'tafsirs',
  '/word-translations/': 'wordTranslations',
};

function hifzQuranResources(): Plugin {
  return {
    name: 'hifz-quran-resources',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const url = req.url ?? '';
        const prefix = Object.keys(quranResourceDirs).find((p) => url.startsWith(p));
        if (!prefix) return next();
        let pathname: string;
        try {
          pathname = decodeURIComponent(url.split('?')[0]);
        } catch {
          return next();
        }
        const base = quranResourceDirs[prefix];
        const filePath = path.resolve(base, pathname.slice(prefix.length));
        if (!filePath.startsWith(base + path.sep)) return next();
        const exists = (() => {
          try {
            return fs.statSync(filePath).isFile();
          } catch {
            return false;
          }
        })();
        if (!exists) {
          if (pathname.slice(prefix.length) === 'catalog.json') {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
            return res.end(JSON.stringify({ version: 1, [quranEmptyCatalogs[prefix]]: [] }));
          }
          return next();
        }
        res.setHeader(
          'Content-Type',
          filePath.endsWith('.json')
            ? 'application/json; charset=utf-8'
            : 'application/octet-stream',
        );
        res.setHeader('Cache-Control', 'no-cache');
        if (req.method === 'HEAD') return res.end();
        fs.createReadStream(filePath).pipe(res);
      });
    },
  };
}

// Cross-origin isolation, so the voice engine's WebAssembly can use several CPU
// threads (SharedArrayBuffer needs it). `credentialless` rather than
// `require-corp`: cross-site media that sends no CORP header (the everyayah.com
// verse audio) keeps loading. Safari does not support it and would stay on one
// thread, so it gets `require-corp`; the audio is then requested with CORS. Production gets the same headers from next.config.ts and
// public/_headers.
function hifzIsolation(): Plugin {
  return {
    name: 'hifz-isolation',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const agent = req.headers['user-agent'] ?? '';
        const safari = /iPhone|iPad|iPod/.test(agent) || (/Safari\//.test(agent) && !/Chrome|Chromium|Edg\//.test(agent));
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', safari ? 'require-corp' : 'credentialless');
        next();
      });
    },
  };
}

const localBindingConfig = {
  main: 'vinext/server/app-router-entry',
  compatibility_flags: ['nodejs_compat'],
  d1_databases: d1
    ? [
        {
          binding: d1,
          database_name: 'site-creator-d1',
          database_id: SITE_CREATOR_PLACEHOLDER_DATABASE_ID,
        },
      ]
    : [],
  r2_buckets: r2
    ? [
        {
          binding: r2,
          bucket_name: 'site-creator-r2',
        },
      ]
    : [],
};

export default defineConfig(async () => {
  // Keep Wrangler and Miniflare state project-local. These are non-secret tool
  // settings; application environment belongs in ignored `.env*` files.
  process.env.WRANGLER_WRITE_LOGS ??= 'false';
  process.env.WRANGLER_LOG_PATH ??= '.wrangler/logs';
  process.env.MINIFLARE_REGISTRY_PATH ??= '.wrangler/registry';

  // Wrangler snapshots its log path while the Cloudflare plugin is imported.
  const { cloudflare } = await import('@cloudflare/vite-plugin');

  return {
    css: { postcss: { plugins: [tailwindcss()] } },
    // Use this checkout's shared code: in a git worktree node_modules links to the main one.
    resolve: { alias: [{ find: /^@hifz\/recitation-core$/, replacement: fileURLToPath(new URL('../../packages/recitation-core/src/index.ts', import.meta.url)) }] },
    server: isCodexSeatbeltSandbox
      ? { watch: { useFsEvents: false, usePolling: true } }
      : undefined,
    plugins: [
      hifzIsolation(),
      vinext(),
      hifzQuranResources(),
      sites(),
      cloudflare({
        viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
        config: localBindingConfig,
      }),
    ],
  };
});
