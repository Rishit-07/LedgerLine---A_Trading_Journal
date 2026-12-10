import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';
import { startupSkeletonModel } from './src/skeleton-layouts.js';

const version = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8')).version ?? '';

function initialRouteSkeleton() {
  return {
    name: 'ledgerline-route-skeleton',
    transformIndexHtml: { order: 'pre', handler(html) {
      // A callback avoids special replacement handling for dollar signs in function source.
      return html.replace('/* __LEDGERLINE_ROUTE_SKELETON__ */', () => startupSkeletonModel());
    } },
  };
}
const proxy = { '/api': 'http://127.0.0.1:8787' };
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [initialRouteSkeleton(), tailwindcss(), cloudflare()],
  // The workspace has legacy optional React peers. Orb and its renderer must share React.
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    dedupe: ['react', 'react-dom'],
  },
  server: { proxy },
  preview: { proxy },
});
