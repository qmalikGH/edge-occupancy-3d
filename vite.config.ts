import { fileURLToPath } from 'node:url';
import { defineConfig, loadEnv, type HtmlTagDescriptor, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { imprintFrom, renderLegal, type Imprint } from './src/legal/imprint.ts';

/**
 * The address the site is served at, for link previews (Open Graph needs absolute image URLs).
 * SITE_URL wins (any host, may include a sub-path); on Vercel, VERCEL_PROJECT_PRODUCTION_URL is set during every
 * build (the project's shortest production domain, without https://). Neither set: no absolute tags.
 */
function siteUrl(env: Record<string, string>): string | undefined {
  const raw = env.SITE_URL?.trim() || (env.VERCEL_PROJECT_PRODUCTION_URL?.trim() ? `https://${env.VERCEL_PROJECT_PRODUCTION_URL.trim()}` : '');
  if (!raw) return undefined;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`SITE_URL / VERCEL_PROJECT_PRODUCTION_URL is not a URL: "${raw}"`);
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error(`The site URL must start with https:// – got "${raw}"`);
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

const isLegalPage = (path: string): boolean => path.endsWith('/legal.html');

/** Adds the link-preview tags that need the site's absolute address (see index.html for the rest); not on legal.html. */
function linkPreview(site: string | undefined): Plugin {
  return {
    name: 'edge-link-preview',
    transformIndexHtml(_html, ctx): HtmlTagDescriptor[] {
      if (!site || isLegalPage(ctx.path)) return [];
      const image = `${site}/og-image.jpg`;
      const meta = (attrs: Record<string, string>): HtmlTagDescriptor => ({ tag: 'meta', attrs, injectTo: 'head' });
      return [
        { tag: 'link', attrs: { rel: 'canonical', href: `${site}/` }, injectTo: 'head' },
        meta({ property: 'og:url', content: `${site}/` }),
        meta({ property: 'og:image', content: image }),
        meta({ property: 'og:image:width', content: '1200' }),
        meta({ property: 'og:image:height', content: '630' }),
        meta({ property: 'og:image:alt', content: '3D model of the office building at night on its island, windows lit' }),
        meta({ name: 'twitter:image', content: image }),
      ];
    },
  };
}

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
      rolldownOptions: { input: { main: page('./index.html'), legal: page('./legal.html') } },
    },
  };
});
