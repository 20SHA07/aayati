// Pluggable mushaf script registry. Reads assets/mushaf-manifest.json (served
// at /mushaf-manifest.json) once per session; falls back to the built-in
// qpc-v1 definition so behaviour is identical when the manifest is absent.

export type MushafScript = {
  id: string;
  name: string;
  kind: 'glyph' | 'text';
  pages: number;
  linesPerPage: number;
  pagesPath: string;
  fontsPath: string;
  fontFile: string | null;
  fontFamilyPrefix: string | null;
  fontFamily: string | null;
  pageEndOrdinals?: number[];
  source?: string;
  edition?: string;
};
export type MushafManifest = { version: number; default: string; scripts: MushafScript[] };

const fallbackScript: MushafScript = {
  id: 'qpc-v1',
  name: 'Madani (Uthman Taha 1405H) — QPC V1',
  kind: 'glyph',
  pages: 604,
  linesPerPage: 15,
  pagesPath: 'quran-pages-v1',
  fontsPath: 'quran-fonts/v1',
  fontFile: null,
  fontFamilyPrefix: 'qcf-p',
  fontFamily: null,
};
const fallbackManifest: MushafManifest = { version: 1, default: 'qpc-v1', scripts: [fallbackScript] };

function parseScript(value: unknown): MushafScript | null {
  if (!value || typeof value !== 'object') return null;
  const script = value as Partial<MushafScript>;
  if (typeof script.id !== 'string' || typeof script.pagesPath !== 'string') return null;
  if (script.kind !== 'glyph' && script.kind !== 'text') return null;
  return {
    id: script.id,
    name: typeof script.name === 'string' ? script.name : script.id,
    kind: script.kind,
    pages: typeof script.pages === 'number' ? script.pages : 604,
    linesPerPage: typeof script.linesPerPage === 'number' ? script.linesPerPage : 15,
    pagesPath: script.pagesPath,
    fontsPath: typeof script.fontsPath === 'string' ? script.fontsPath : `quran-fonts/${script.id}`,
    fontFile: typeof script.fontFile === 'string' ? script.fontFile : null,
    fontFamilyPrefix: typeof script.fontFamilyPrefix === 'string' ? script.fontFamilyPrefix : null,
    fontFamily: typeof script.fontFamily === 'string' ? script.fontFamily : null,
    pageEndOrdinals: Array.isArray(script.pageEndOrdinals) ? script.pageEndOrdinals : undefined,
    source: typeof script.source === 'string' ? script.source : undefined,
    edition: typeof script.edition === 'string' ? script.edition : undefined,
  };
}

export function parseMushafManifest(value: unknown): MushafManifest {
  if (!value || typeof value !== 'object') return fallbackManifest;
  const manifest = value as Partial<MushafManifest>;
  const scripts = (Array.isArray(manifest.scripts) ? manifest.scripts : []).map(parseScript).filter((script): script is MushafScript => !!script);
  if (!scripts.length) return fallbackManifest;
  const fallback = scripts.find((script) => script.id === manifest.default) ?? scripts[0];
  return { version: 1, default: fallback.id, scripts };
}

let manifestRequest: Promise<MushafManifest> | null = null;
export function fetchMushafManifest(): Promise<MushafManifest> {
  manifestRequest ??= fetch('/mushaf-manifest.json')
    .then(async (response) => (response.ok ? parseMushafManifest(await response.json()) : fallbackManifest))
    .catch(() => fallbackManifest);
  return manifestRequest;
}

export function resolveMushafScript(manifest: MushafManifest, id?: string | null): MushafScript {
  return manifest.scripts.find((script) => script.id === id) ?? manifest.scripts.find((script) => script.id === manifest.default) ?? manifest.scripts[0] ?? fallbackScript;
}
export const fallbackMushafManifest = fallbackManifest;

export function mushafPageUrl(script: MushafScript, page: number) {
  return `/${script.pagesPath}/${page}.json`;
}

/** The script whose glyphs carry their own tajweed colours (COLR font). CSS
 * `color` does not reach them, so themes and hiding go through font-palette. */
export const TAJWEED_FONT_SCRIPT = 'qpc-v4-tajweed';

/** Palette rules for one colour page font: the font's own dark palette, and an
 * all-transparent one for hidden words. */
export function colorFontPaletteRules(family: string) {
  const blank = Array.from({ length: 16 }, (_, index) => `${index} transparent`).join(', ');
  return [
    `@font-palette-values --tajweed-dark { font-family: "${family}"; base-palette: 1; }`,
    `@font-palette-values --tajweed-blank { font-family: "${family}"; override-colors: ${blank}; }`,
  ];
}

/** Font family registered for a page (glyph) or the whole script (text). */
export function mushafFontFamily(script: MushafScript, page: number) {
  return script.kind === 'text' ? (script.fontFamily ?? `${script.id}-text`) : `${script.fontFamilyPrefix ?? `${script.id}-p`}${page}`;
}

export function mushafFontUrl(script: MushafScript, page: number) {
  if (script.kind === 'text') return script.fontFile ? `/${script.fontsPath}/${script.fontFile}` : null;
  return `/${script.fontsPath}/p${page}.woff2`;
}

/** CSS font-family stack for a page. Text scripts fall back to common
 * system Arabic/Nastaliq fonts when no bundled fontFile is set. */
export function mushafFontStack(script: MushafScript, page: number) {
  const family = mushafFontFamily(script, page);
  return script.kind === 'text'
    ? `"${family}", "Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Noto Naskh Arabic", serif`
    : `"${family}"`;
}
