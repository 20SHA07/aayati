// Freeze local measurement inputs; no download, upload, or production edits.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { values } = parseArgs({ options: { output: { type: 'string' }, fixtures: { type: 'string' } } });
if (!values.output || !values.fixtures) throw new Error('Use --output <new snapshot dir> --fixtures <manifest.json>');
const destination = path.resolve(values.output);
if (fs.existsSync(destination)) throw new Error('Snapshot destination already exists');
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const records = [], files = [];
function save(relative, bytes, source) {
  const target = path.join(destination, relative);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, bytes, { flag: 'wx' });
  records.push({ path: relative, source, sha256: hash(bytes), bytes: Buffer.byteLength(bytes) });
  files.push({ path: path.relative(root, target).replaceAll('\\', '/'), sha256: hash(bytes), bytes: Buffer.byteLength(bytes) });
}
const packRoot = path.join(root, 'apps/web/public/offline-recitation');
const manifestBytes = fs.readFileSync(path.join(packRoot, 'model-manifest.json'));
const pack = JSON.parse(manifestBytes);
save('pack/model-manifest.json', manifestBytes, 'apps/web/public/offline-recitation/model-manifest.json');
for (const file of [...pack.files, { path: 'sample.wav' }]) {
  const original = path.resolve(packRoot, file.path);
  if (!original.startsWith(packRoot + path.sep)) throw new Error('Invalid pack member path');
  const bytes = fs.readFileSync(original);
  if (file.sha256 && hash(bytes) !== file.sha256) throw new Error(`Pack bytes disagree with manifest: ${file.path}`);
  save(`pack/${file.path}`, bytes, path.relative(root, original));
}
const worker = fs.readFileSync(path.join(packRoot, 'recognizer-worker.js'));
save('worker.js', worker, 'apps/web/public/offline-recitation/recognizer-worker.js');
const adjustments = [];
for (const name of ['benchmark-recitation-worker.cjs', 'replay-recitation-realtime.cjs']) {
  const original = path.join(root, 'apps/web/scripts', name);
  let source = fs.readFileSync(original, 'utf8');
  const originalHash = hash(source);
  const appPath = path.relative(destination, path.join(root, 'apps/web')).replaceAll('\\', '/');
  const rootPath = path.relative(destination, root).replaceAll('\\', '/');
  if (name.startsWith('benchmark')) {
    const appAnchor = "const app = path.resolve(__dirname, '..');";
    const assetAnchor = "const assets = path.join(app, 'public/offline-recitation');";
    if (!source.includes(appAnchor) || !source.includes(assetAnchor)) throw new Error('Unrecognized harness layout; inspect relocation manually');
    source = source.replace(appAnchor, `const app = path.resolve(__dirname, '${appPath}');`).replace(assetAnchor, "const assets = path.join(__dirname, 'pack');");
  } else {
    const rootAnchor = "const root = path.resolve(__dirname, '../../..');";
    if (!source.includes(rootAnchor)) throw new Error('Unrecognized paced harness layout');
    source = source.replace(rootAnchor, `const root = path.resolve(__dirname, '${rootPath}');`);
  }
  adjustments.push({ file: name, originalSha256: originalHash, adjustment: 'Only app/root/asset path constants relocated; measurement and worker scheduling code retained.' });
  save(name, source, path.relative(root, original));
}
const fixturePath = path.resolve(values.fixtures), fixtureRoot = path.dirname(fixturePath);
const fixtureBytes = fs.readFileSync(fixturePath), fixtures = JSON.parse(fixtureBytes);
save('fixtures/manifest.json', fixtureBytes, path.relative(root, fixturePath));
for (const fixture of fixtures.fixtures) {
  const original = path.resolve(fixtureRoot, fixture.path);
  if (!original.startsWith(fixtureRoot + path.sep)) throw new Error('Invalid fixture member path');
  const bytes = fs.readFileSync(original);
  if (fixture.sha256 && hash(bytes) !== fixture.sha256) throw new Error(`Fixture hash mismatch: ${fixture.id}`);
  save(`fixtures/${fixture.path}`, bytes, path.relative(root, original));
}
const coreRoot = path.join(root, 'packages/recitation-core/src');
for (const file of [...fs.readdirSync(coreRoot).filter(file => /\.(ts|js)$/.test(file)).map(file => path.join(coreRoot, file)), path.join(root, 'packages/quran-data/assets/quran-reference-v1.json')]) {
  const bytes = fs.readFileSync(file);
  files.push({ path: path.relative(root, file).replaceAll('\\', '/'), sha256: hash(bytes), bytes: bytes.length });
}
save('snapshot.json', JSON.stringify({ capturedAt: new Date().toISOString(), records, adjustments }, null, 2) + '\n', 'freeze-inputs.mjs');
fs.writeFileSync(path.join(destination, 'provenance.json'), JSON.stringify({ capturedAt: new Date().toISOString(), workerSha256: hash(worker), files }, null, 2) + '\n', { flag: 'wx' });
console.log(JSON.stringify({ destination, files: files.length, workerSha256: hash(worker), packVersion: pack.packVersion }));
