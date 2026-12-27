import { vibeError } from '../errors.gen.ts';
import type { LocationQuery, LocationQueryRaw } from './types.ts';

export interface ParsedLocation {
  /** Percent-encoded, as `URL` encodes it. */
  path: string;
  query: LocationQuery;
  hash: string;
  fullPath: string;
}

const ORIGIN = 'http://vibe.invalid';

/** Parses `raw` relative to `currentPath`; VIBE7114 for an address that a browser reads as another site. */
export function parseLocation(raw: string, currentPath: string): ParsedLocation {
  let url: URL | undefined;
  try {
    url = new URL(raw, ORIGIN + currentPath);
  } catch {}
  if (url?.origin !== ORIGIN) throw vibeError('VIBE7114', { to: raw });
  // `/.//host` normalizes to `//host`, which a browser reads as another origin.
  const path = url.pathname.replace(/^\/+/, '/');
  const entries = new Map<string, string | string[]>();
  for (const [key, value] of url.searchParams) {
    const previous = entries.get(key);
    entries.set(key, previous === undefined ? value : [previous, value].flat());
  }
  // fromEntries defines own properties, so that a `__proto__` key stays a plain key.
  const query: LocationQuery = Object.fromEntries(entries);
  const search = stringifyQuery(query);
  const fullPath = path + (search ? '?' + search : '') + url.hash;
  return { path, query, hash: url.hash, fullPath };
}

/** The query string without `?`; `null` and `undefined` values are dropped. */
export function stringifyQuery(query: LocationQueryRaw): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    for (const item of Array.isArray(value) ? value : [value]) {
      if (item !== null && item !== undefined) search.append(key, String(item));
    }
  }
  return search.toString();
}
