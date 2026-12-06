/**
 * Build-time helper for legal.html (legal notice and privacy policy). The operator's name, address and email come
 * from environment variables, so they never enter the repository. Used by vite.config.ts; pure, so it is tested.
 */

export const IMPRINT_VARS = ['IMPRINT_NAME', 'IMPRINT_ADDRESS', 'IMPRINT_EMAIL'] as const;
export type ImprintVar = (typeof IMPRINT_VARS)[number];

/** The operator data, or null where a variable is not set. */
export interface Imprint {
  name: string | null;
  /** One entry per line of the address. */
  address: string[] | null;
  email: string | null;
}

const EMAIL = /^[^\s@<>"'&]+@[^\s@<>"'&]+\.[^\s@<>"'&]+$/;

/**
 * Reads the operator data. A production build on Vercel (VERCEL_ENV=production) must have all three, so the live
 * site never shows an empty legal notice; every other build gets visible placeholders. An email that is not an
 * address stops every build.
 */
export function imprintFrom(env: Record<string, string | undefined>): Imprint {
  const value = (key: ImprintVar): string | null => env[key]?.trim() || null;
  const missing = IMPRINT_VARS.filter((key) => value(key) === null);
  if (missing.length > 0 && env.VERCEL_ENV === 'production') {
    throw new Error(`${missing.join(', ')} must be set for a production build: the legal notice needs them (see README › Put it online).`);
  }
  const email = value('IMPRINT_EMAIL');
  if (email !== null && !EMAIL.test(email)) throw new Error(`IMPRINT_EMAIL is not an email address: "${email}"`);
  const address = value('IMPRINT_ADDRESS');
  return {
    name: value('IMPRINT_NAME'),
    address: address === null ? null : address.split(/\r?\n|\|/).map((line) => line.trim()).filter(Boolean),
    email,
  };
}

const ENTITIES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const escapeHtml = (text: string): string => text.replace(/[&<>"']/g, (c) => ENTITIES[c] ?? c);

const notSet = (key: ImprintVar): string => `<span class="unset">[not set: ${key}]</span>`;

/** Fills the placeholders `<!--imprint:name-->`, `<!--imprint:address-->` and `<!--imprint:email-->` in legal.html. */
export function renderLegal(html: string, imprint: Imprint): string {
  const fill: Record<string, string> = {
    name: imprint.name === null ? notSet('IMPRINT_NAME') : escapeHtml(imprint.name),
    address: imprint.address === null ? notSet('IMPRINT_ADDRESS') : imprint.address.map(escapeHtml).join('<br />'),
    email: imprint.email === null ? notSet('IMPRINT_EMAIL') : `<a href="mailto:${escapeHtml(imprint.email)}">${escapeHtml(imprint.email)}</a>`,
  };
  let out = html;
  for (const [key, replacement] of Object.entries(fill)) {
    const placeholder = `<!--imprint:${key}-->`;
    if (!out.includes(placeholder)) throw new Error(`legal.html has no ${placeholder}`);
    out = out.split(placeholder).join(replacement);
  }
  return out;
}
