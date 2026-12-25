import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { imprintFrom, renderLegal, type Imprint } from './src/legal/imprint.ts';
import { previewTags, siteUrl } from './src/legal/preview.ts';

const isLegalPage = (path: string): boolean => path.endsWith('/legal.html');

/** Adds the link-preview tags that need the site's absolute address (see the pages for the rest); not on legal.html. */
const linkPreview = (site: string | undefined): Plugin => ({ name: 'edge-link-preview', transformIndexHtml: (_html, ctx) => previewTags(site, ctx.path) });

/** Fills the operator's name, address and email into legal.html (from IMPRINT_* variables, see src/legal/imprint.ts). */
function legalPage(imprint: Imprint): Plugin {
  return {
    name: 'edge-legal-page',
    transformIndexHtml: {
      order: 'pre',
      handler: (html, ctx) => (isLegalPage(ctx.path) ? renderLegal(html, imprint) : html),
    },
  };
}

// base './' keeps all asset paths relative, so the build runs from any host or sub-path (Vercel, GitHub Pages, …).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', ['SITE_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_ENV', 'IMPRINT_']);
  const page = (file: string) => fileURLToPath(new URL(file, import.meta.url));
  return {
    base: './',
    plugins: [react(), linkPreview(siteUrl(env)), legalPage(imprintFrom(env))],
    build: {
      chunkSizeWarningLimit: 1200,
      rolldownOptions: { input: { start: page('./index.html'), cooling: page('./cooling.html'), explore: page('./explore.html'), legal: page('./legal.html') } },
    },
  };
});
