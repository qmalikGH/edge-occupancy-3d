import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { escapeHtml, imprintFrom, renderLegal } from './imprint';

// Made-up operator data only (hard rule 4: no real names or addresses in the repository).
const env = {
  IMPRINT_NAME: 'Alex Example',
  IMPRINT_ADDRESS: 'Sample Street 1 | 12345 Sampletown\nGermany',
  IMPRINT_EMAIL: 'alex@example.org',
};
const page = '<p><!--imprint:name--><br /><!--imprint:address--></p><p>Email: <!--imprint:email--></p>';

describe('legal notice data', () => {
  it('reads the three variables; the address splits at line breaks and |', () => {
    expect(imprintFrom(env)).toEqual({
      name: 'Alex Example',
      address: ['Sample Street 1', '12345 Sampletown', 'Germany'],
      email: 'alex@example.org',
    });
  });

  it('fills the page, one address line per line, the email as a link', () => {
    expect(renderLegal(page, imprintFrom(env))).toBe(
      '<p>Alex Example<br />Sample Street 1<br />12345 Sampletown<br />Germany</p>' +
        '<p>Email: <a href="mailto:alex@example.org">alex@example.org</a></p>',
    );
  });

  it('escapes HTML in the values', () => {
    const html = renderLegal(page, imprintFrom({ ...env, IMPRINT_NAME: 'A <b>"Bold"</b> & Co' }));
    expect(html).toContain('A &lt;b&gt;&quot;Bold&quot;&lt;/b&gt; &amp; Co');
    expect(escapeHtml("it's")).toBe('it&#39;s');
  });

  it('escapes HTML in the address lines too', () => {
    expect(renderLegal(page, imprintFrom({ ...env, IMPRINT_ADDRESS: 'A <b> | B & C' }))).toContain('A &lt;b&gt;<br />B &amp; C');
  });

  it('shows visible placeholders outside production when values are missing or blank', () => {
    const html = renderLegal(page, imprintFrom({ IMPRINT_NAME: '  ', VERCEL_ENV: 'preview' }));
    expect(html).toContain('[not set: IMPRINT_NAME]');
    expect(html).toContain('[not set: IMPRINT_ADDRESS]');
    expect(html).toContain('[not set: IMPRINT_EMAIL]');
    expect(html).not.toContain('mailto:');
  });

  it('stops a production build that lacks a value and names it', () => {
    expect(() => imprintFrom({ ...env, IMPRINT_EMAIL: '', VERCEL_ENV: 'production' })).toThrow(/^IMPRINT_EMAIL must be set/);
    expect(() => imprintFrom({ VERCEL_ENV: 'production' })).toThrow('IMPRINT_NAME, IMPRINT_ADDRESS, IMPRINT_EMAIL must be set');
    expect(imprintFrom({ ...env, VERCEL_ENV: 'production' }).name).toBe('Alex Example');
  });

  it('stops every build on an email that is not an address', () => {
    expect(() => imprintFrom({ ...env, IMPRINT_EMAIL: 'alex at example.org' })).toThrow('IMPRINT_EMAIL is not an email address');
    expect(() => imprintFrom({ ...env, IMPRINT_EMAIL: 'a"b@example.org' })).toThrow('IMPRINT_EMAIL is not an email address');
  });

  it('the real legal.html has every placeholder, noindex and no link-preview tags', () => {
    const html = renderLegal(readFileSync(new URL('../../legal.html', import.meta.url), 'utf8'), imprintFrom(env));
    expect(html).not.toContain('<!--imprint:');
    expect(html).toContain('Alex Example<br />Sample Street 1');
    expect(html).toContain('<meta name="robots" content="noindex" />');
    expect(html).not.toMatch(/rel="canonical"|og:url|og:image/);
    expect(html).toMatch(/id="imprint"[\s\S]*id="privacy"/);
  });

  it('fails when the page lacks a placeholder', () => {
    expect(() => renderLegal('<p><!--imprint:name--></p>', imprintFrom(env))).toThrow('legal.html has no <!--imprint:address-->');
  });
});
