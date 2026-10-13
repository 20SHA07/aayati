// Regenerate assets/recitation-segments/catalog.json from the per-reciter
// packs in that directory. Runs after import-qul-recitation.mjs (which calls
// the same function) or standalone:
//
//   node scripts/generate-segments-catalog.mjs
import { writeSegmentsCatalog } from './import-qul-recitation.mjs';

const catalog = await writeSegmentsCatalog();
console.log(`wrote assets/recitation-segments/catalog.json: ${catalog.reciters.length} reciters`);
