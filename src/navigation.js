// Pure URL and volume-rail models for the archive shell.
// Kept free of DOM and free of the dictionary data modules so they are
// testable under the Node runner and reusable across entry points.

/**
 * Build the A–B through Y–Z rail items from the 13 exported `RANGES`.
 * Empty ranges stay present but disabled — the rail always shows every shelf
 * slot so its position never jumps between data sets.
 */
export function volumeRailItems(ranges) {
  return ranges.map((range) => ({
    folder: range.folder,
    label: range.label,
    count: range.terms.length,
    letters: [...range.letters],
    disabled: range.terms.length === 0,
  }));
}

/**
 * Interpret a startup/popstate location into a single route intent.
 * Precedence: Map (?map=… then ?view=map), term (?term=… then /term/<slug>/),
 * volume (?volume=…), and finally the library.
 */
export function parseAppLocation({ pathname = '/', search = '' } = {}) {
  const params = new URLSearchParams(search);

  const mapTerm = params.get('map');
  if (mapTerm) return { view: 'map', slug: mapTerm, folder: null };
  if (params.get('view') === 'map') return { view: 'map', slug: null, folder: null };

  const pathMatch = pathname.match(/\/term\/([^/]+)\/?$/i);
  const pathTerm = pathMatch ? safeDecode(pathMatch[1]) : null;
  const term = params.get('term') || pathTerm;
  if (term) return { view: 'term', slug: term, folder: null };

  const path = params.get('path');
  if (path) return { view: 'path', slug: path, folder: null };
  if (params.get('view') === 'paths') return { view: 'paths', slug: null, folder: null };
  if (params.get('view') === 'today') return { view: 'today', slug: null, folder: null };
  if (params.get('view') === 'coverage') return { view: 'coverage', slug: null, folder: null };
  if (params.get('view') === 'request') return { view: 'request', slug: params.get('term') || null, folder: null };

  const folder = params.get('volume');
  if (folder) return { view: 'volume', slug: null, folder };

  return { view: 'library', slug: null, folder: null };
}

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Filter entries inside the currently open volume for instant jump-to-term
 * without paginating through hundreds of entries. Prefix matches rank first.
 */
export function filterVolumeTerms(terms = [], query = '', { limit = 12 } = {}) {
  const q = String(query || '').trim().toLowerCase();
  if (!q) return [];
  const prefix = [];
  const contains = [];
  for (const entry of terms) {
    const name = String(entry?.term || '').toLowerCase();
    const aliases = Array.isArray(entry?.aka) ? entry.aka.map((a) => String(a).toLowerCase()) : [];
    const cat = String(entry?.category || '').toLowerCase();
    if (name.startsWith(q) || aliases.some((a) => a.startsWith(q))) {
      prefix.push(entry);
    } else if (name.includes(q) || aliases.some((a) => a.includes(q)) || cat.includes(q)) {
      contains.push(entry);
    }
  }
  return [...prefix, ...contains].slice(0, limit);
}

