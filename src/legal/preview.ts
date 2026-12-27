/**
 * Build-time helper for link previews (Open Graph, X): the tags that need the site's absolute address. The rest stands in the pages themselves.
 * Pure, so the test can run it; used by vite.config.ts.
 */

interface Preview { address: string; image: string; alt: string }
/** The pages one can share. legal.html is not among them: it has the operator's address and stays out of search results. */
const PAGES: Record<string, Preview> = {
  'index.html': { address: '', image: 'og-twin.jpg', alt: 'An office building in 3D with its fifteen floors apart; a pump has stopped, the upper floors are orange and red, blue lines show people moving to other floors' },
  'cooling.html': { address: 'cooling.html', image: 'og-start.jpg', alt: 'An office building in 3D with its floors apart, most of them orange: two of five cooling units have failed' },
  'explore.html': { address: 'explore.html', image: 'og-image.jpg', alt: '3D model of the office building at night on its island, windows lit' },
};

/**
 * The address the site is served at. SITE_URL wins (any host, may include a sub-path); on Vercel, VERCEL_PROJECT_PRODUCTION_URL is set during
 * every build (the project's shortest production domain, without https://). Neither set: no absolute tags.
 */
export function siteUrl(env: Record<string, string>): string | undefined {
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

export interface Tag { tag: 'link' | 'meta'; attrs: Record<string, string>; injectTo: 'head' }

/** `path`: the page as Vite names it, like "/index.html". */
export function previewTags(site: string | undefined, path: string): Tag[] {
  const page = PAGES[path.replace(/^.*\//, '') || 'index.html'];
  if (!site || !page) return [];
  const address = `${site}/${page.address}`, image = `${site}/${page.image}`;
  const meta = (attrs: Record<string, string>): Tag => ({ tag: 'meta', attrs, injectTo: 'head' });
  return [
    { tag: 'link', attrs: { rel: 'canonical', href: address }, injectTo: 'head' },
    meta({ property: 'og:url', content: address }),
    meta({ property: 'og:image', content: image }),
    meta({ property: 'og:image:width', content: '1200' }),
    meta({ property: 'og:image:height', content: '630' }),
    meta({ property: 'og:image:alt', content: page.alt }),
    meta({ name: 'twitter:image', content: image }),
  ];
}
