// Tajweed colouring for the Unicode reading layouts. Data is the generated
// assets/tajweed-v1.json (see packages/quran-data/docs for provenance): words
// keyed "c:v:p" with `[rule:text]` tokens. Loaded lazily once per session.

export type TajweedSpan = { rule: string | null; text: string };

export const TAJWEED_COLORS: Record<string, string> = {
  ham_wasl: '#AAAAAA',
  slnt: '#AAAAAA',
  laam_shamsiyah: '#AAAAAA',
  custom_alef_maksora: '#AAAAAA',
  madda_normal: '#537FFF',
  madda_permissible: '#4050FF',
  madda_necessary: '#000EBC',
  madda_obligatory: '#2144C1',
  madda_obligatory_monfasel: '#2144C1',
  madda_obligatory_mottasel: '#2144C1',
  qalaqah: '#DD0008',
  ikhafa: '#9400A8',
  ikhafa_shafawi: '#D500B7',
  iqlab: '#26BFFD',
  idgham_ghunnah: '#169777',
  idgham_wo_ghunnah: '#169200',
  idgham_shafawi: '#58B800',
  idgham_mutajanisayn: '#A1A1A1',
  idgham_mutaqaribayn: '#A1A1A1',
  ghunnah: '#FF7E1E',
  // izhar / tafkheem intentionally inherit the surrounding colour.
};

export const TAJWEED_LEGEND: Array<{ rule: string; name: string; note: string }> = [
  { rule: 'ham_wasl', name: 'Hamzat al-wasl', note: 'Silent connecting alif — drop it when joining from the previous word.' },
  { rule: 'slnt', name: 'Silent letter', note: 'Written but not pronounced.' },
  { rule: 'laam_shamsiyah', name: 'Shamsiyyah lām', note: 'The lām of al- merges into a sun letter.' },
  { rule: 'madda_normal', name: 'Natural madd', note: 'Two-beat lengthening.' },
  { rule: 'madda_permissible', name: 'Permissible madd', note: 'May be held two or four beats.' },
  { rule: 'madda_necessary', name: 'Necessary madd', note: 'Held about six beats.' },
  { rule: 'madda_obligatory', name: 'Obligatory madd', note: 'Held four to five beats.' },
  { rule: 'qalaqah', name: 'Qalqalah', note: 'Echoing bounce on ق ط ب ج د.' },
  { rule: 'ikhafa', name: 'Ikhfā’', note: 'Nūn sākinah hidden with nasal sound.' },
  { rule: 'ikhafa_shafawi', name: 'Ikhfā’ shafawī', note: 'Mīm sākinah hidden before ب.' },
  { rule: 'iqlab', name: 'Iqlāb', note: 'Nūn sākinah turns to mīm before ب.' },
  { rule: 'idgham_ghunnah', name: 'Idghām with ghunnah', note: 'Merge with nasal sound into ي ن م و.' },
  { rule: 'idgham_wo_ghunnah', name: 'Idghām without ghunnah', note: 'Merge without nasal sound into ل ر.' },
  { rule: 'idgham_shafawi', name: 'Idghām shafawī', note: 'Mīm sākinah merges into another mīm.' },
  { rule: 'idgham_mutajanisayn', name: 'Idghām mutajānisayn', note: 'Letters of the same articulation point merge.' },
  { rule: 'idgham_mutaqaribayn', name: 'Idghām mutaqāribayn', note: 'Nearby letters merge.' },
  { rule: 'ghunnah', name: 'Ghunnah', note: 'Two-beat nasal sound on ن or م shaddah.' },
];

/** Parse `[rule:text]` markup into flat spans. Unknown/malformed markup is
 * returned as plain text rather than breaking the word. */
export function parseTajweed(marked: string): TajweedSpan[] {
  const spans: TajweedSpan[] = [];
  const pattern = /\[([a-z_0-9-]+):([^\]]*)\]/g;
  let cursor = 0;
  for (const match of marked.matchAll(pattern)) {
    if (match.index > cursor) spans.push({ rule: null, text: marked.slice(cursor, match.index) });
    spans.push({ rule: match[1], text: match[2] });
    cursor = match.index + match[0].length;
  }
  if (cursor < marked.length) spans.push({ rule: null, text: marked.slice(cursor) });
  return spans;
}

type TajweedFile = { version: number; words: Record<string, string> };

let request: Promise<Record<string, string>> | null = null;
/** Fetches /tajweed-v1.json once; resolves to {} when unavailable. */
export function loadTajweedWords(): Promise<Record<string, string>> {
  request ??= fetch('/tajweed-v1.json')
    .then(async (response) => {
      if (!response.ok) return {};
      const data = (await response.json()) as TajweedFile;
      return data && typeof data === 'object' && data.words && typeof data.words === 'object' ? data.words : {};
    })
    .catch(() => ({}));
  return request;
}

export function tajweedSpans(words: Record<string, string> | null, wordKey: string, plain: string): TajweedSpan[] {
  const marked = wordKey ? words?.[wordKey] : undefined;
  return marked ? parseTajweed(marked) : [{ rule: null, text: plain }];
}
