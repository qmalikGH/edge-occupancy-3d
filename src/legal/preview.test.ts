import { existsSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'vite';
import { describe, expect, it, vi } from 'vitest';
import { previewTags, siteUrl } from './preview';

const value = (path: string, name: string, site = 'https://example.org/sub') => previewTags(site, path).find((t) => [t.attrs.rel, t.attrs.property, t.attrs.name].includes(name))?.attrs;

describe('link previews', () => {
  it('take the address from SITE_URL, then from Vercel, else none', () => {
    expect(siteUrl({ SITE_URL: 'https://a.example/sub/ ', VERCEL_PROJECT_PRODUCTION_URL: 'b.example' })).toBe('https://a.example/sub');
    expect(siteUrl({ VERCEL_PROJECT_PRODUCTION_URL: 'b.example' })).toBe('https://b.example');
    expect(siteUrl({})).toBeUndefined();
    expect(() => siteUrl({ SITE_URL: 'ftp://a.example' })).toThrow('https://');
    expect(() => siteUrl({ SITE_URL: 'a.example' })).toThrow('not a URL');
  });

  it('name each page by its own address and picture, also under a sub-path', () => {
    for (const path of ['/index.html', '/', '/sub/index.html']) {
      expect(value(path, 'canonical')?.href).toBe('https://example.org/sub/');
      expect(value(path, 'og:image')?.content).toBe('https://example.org/sub/og-twin.jpg');
    }
    expect(value('/cooling.html', 'og:image')?.content).toBe('https://example.org/sub/og-start.jpg');
    expect(value('/explore.html', 'canonical')?.href).toBe('https://example.org/sub/explore.html');
    expect(value('/explore.html', 'twitter:image')?.content).toBe('https://example.org/sub/og-image.jpg');
    expect(previewTags(undefined, '/index.html')).toEqual([]);
    expect(previewTags('https://example.org', '/legal.html')).toEqual([]);
  });

  it('have pictures small enough for messengers', () => {
    for (const f of ['public/og-twin.jpg', 'public/og-start.jpg', 'public/og-image.jpg']) {
      expect(existsSync(f)).toBe(true);
      expect(statSync(f).size).toBeLessThan(300_000);
    }
  });
});

describe('the public pages', () => {
  const twin = readFileSync('index.html', 'utf8'), cooling = readFileSync('cooling.html', 'utf8'), explore = readFileSync('explore.html', 'utf8');
  it('have a title, a description and preview texts of their own, and may be found', () => {
    const of = (html: string) => [/<title>(.+)<\/title>/, /name="description" content="(.+?)"/, /og:title" content="(.+?)"/, /og:description" content="(.+?)"/].map((r) => r.exec(html)?.[1]);
    const all = [twin, cooling, explore].map(of);
    for (const x of all.flat()) expect(x?.length).toBeGreaterThan(20);
    for (const i of [0, 1, 2, 3]) expect(new Set(all.map((x) => x[i])).size).toBe(3);
    for (const html of [twin, cooling, explore]) expect(html).not.toContain('noindex');
  });

  it('the cooling failure says what is simulated, names the sources, and leads to the app, the legal notice and privacy', () => {
    expect(cooling).toMatch(/class="note">Simulated · scripted, no AI yet · not affiliated with/);
    for (const link of ['explore.html', 'legal.html#imprint', 'legal.html#privacy', 'https://docs.3dbag.nl/en/copyright', 'https://www.openstreetmap.org/copyright']) expect(cooling).toContain(`href="${link}"`);
  });

  it('the twin says that it is simulated, names the sources, and leads to the legal notice and privacy', () => {
    expect(twin).toMatch(/class="note">Simulated digital twin.*all people are invented.*not affiliated with/);
    for (const link of ['legal.html#imprint', 'legal.html#privacy', 'https://docs.3dbag.nl/en/copyright', 'https://www.openstreetmap.org/copyright']) expect(twin).toContain(`href="${link}"`);
  });

  it('get their own address and picture from vite.config.ts; legal.html gets none', async () => {
    vi.stubEnv('SITE_URL', 'https://example.org/sub');
    const vite = await createServer({ server: { middlewareMode: true, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
    try {
      const page = (name: string) => vite.transformIndexHtml(`/${name}`, readFileSync(name, 'utf8'));
      const [a, b, c] = await Promise.all([page('index.html'), page('explore.html'), page('legal.html')]);
      expect(a).toContain('<link rel="canonical" href="https://example.org/sub/">');
      expect(a).toContain('content="https://example.org/sub/og-twin.jpg"');
      expect(b).toContain('<link rel="canonical" href="https://example.org/sub/explore.html">');
      expect(b).toContain('content="https://example.org/sub/og-image.jpg"');
      expect(c).not.toMatch(/canonical|og:/);
    } finally {
      await vite.close();
      vi.unstubAllEnvs();
    }
  });
});
