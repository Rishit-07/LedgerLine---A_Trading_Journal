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
function preloadRouteEntries() {
  return {
    name: 'ledgerline-route-preload',
    transformIndexHtml: { order: 'post', handler(html, { bundle }) {
      if (!bundle) return html;
      const routes = {};
      for (const [path, module] of [['/auth', 'auth'], ['/about', 'pages/about']]) {
        const entry = Object.values(bundle).find((item) => item.type === 'chunk'
          && item.facadeModuleId?.endsWith('/src/' + module + '.js'));
        if (!entry) throw new Error('Route chunk missing from the client build: ' + path);
        routes[path] = ['/' + entry.fileName, ...[...(entry.viteMetadata?.importedCss ?? [])].map(name => '/' + name)];
      }
      // Only fetch the entry and its styles for the current route.
      return html.replace('/* __LEDGERLINE_ROUTE_ASSETS__ */ {}', () => JSON.stringify(routes));
    } },
  };
}
const proxy = { '/api': 'http://127.0.0.1:8787' };
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [initialRouteSkeleton(), preloadRouteEntries(), tailwindcss(), cloudflare()],
  // The workspace has legacy optional React peers. Orb and its renderer must share React.
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    dedupe: ['react', 'react-dom'],
  },
  server: { proxy },
  preview: { proxy },
});
