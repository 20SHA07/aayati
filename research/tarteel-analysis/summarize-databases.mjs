// Supplemental, read-only SQLite inspection; this is not REA Evidence.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = dirname(fileURLToPath(import.meta.url));
const result = { evidenceType: 'supplemental static SQLite queries', platforms: {} };
for (const platform of ['android', 'ios']) {
  const databases = {};
  for (const name of ['quran-data', 'search-data', 'reciter-audio-timing']) {
    const path = resolve(root, platform, 'raw', `${name}.sqlite`);
    const sha256 = createHash('sha256').update(readFileSync(path)).digest('hex');
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      const schema = db.prepare("SELECT type,name,sql FROM sqlite_schema WHERE sql IS NOT NULL ORDER BY type,name").all();
      const tables = schema.filter(r => r.type === 'table' && !r.sql.startsWith('CREATE VIRTUAL TABLE'));
      const rowCounts = Object.fromEntries(tables.map(t => [t.name, db.prepare(`SELECT COUNT(*) AS n FROM "${t.name.replaceAll('"','""')}"`).get().n]));
      databases[name] = { sha256, schema, rowCounts };
      if (name === 'quran-data') databases[name].wordRanges = db.prepare('SELECT COUNT(*) AS rows, COUNT(DISTINCT surah_number) AS surahs, MIN(word_number_all) AS firstGlobalWord, MAX(word_number_all) AS lastGlobalWord FROM words').get();
    } finally { db.close(); }
  }
  result.platforms[platform] = databases;
}
writeFileSync(resolve(root, 'database-comparison.json'), JSON.stringify(result, null, 2) + '\n');
for (const name of ['quran-data', 'search-data', 'reciter-audio-timing']) console.log(JSON.stringify({name, identicalBytes:result.platforms.android[name].sha256 === result.platforms.ios[name].sha256, androidCounts:result.platforms.android[name].rowCounts, iosCounts:result.platforms.ios[name].rowCounts}));
