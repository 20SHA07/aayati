import type { NextConfig } from 'next';

// Cross-origin isolation lets the voice engine run its WebAssembly on several
// threads. `credentialless` keeps cross-site media (everyayah.com verse audio)
// loading; the same headers are in public/_headers for static files and in
// vite.config.ts for the dev server.
const isolation = [
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Embedder-Policy', value: 'credentialless' },
];
// Safari ignores `credentialless`; it needs `require-corp` to get threads. The
// verse audio is requested with CORS, so it still loads. The first rule wins.
const safariIsolation = [{ key: 'Cross-Origin-Embedder-Policy', value: 'require-corp' }];
const onSafari = [{ type: 'header' as const, key: 'user-agent', value: '(?:.*(iPhone|iPad|iPod).*|(?!.*(Chrome|Chromium|Edg/)).*Safari/.*)' }];

const nextConfig: NextConfig = {
  async headers() {
    // '/' is listed on its own: the bare home page is not matched by '/:path*' here.
    return [{ source: '/', has: onSafari, headers: safariIsolation }, { source: '/:path*', has: onSafari, headers: safariIsolation },
      { source: '/', headers: isolation }, { source: '/:path*', headers: isolation }];
  },
};

export default nextConfig;
