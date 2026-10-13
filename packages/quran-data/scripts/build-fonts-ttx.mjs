// Wrapper: run build_qcf_fonts_from_ttx.py with the voice-pack venv python when
// it exists (it has fonttools+brotli), else fall back to `python` on PATH.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const venvPython = join(root, '..', 'voice-pack', 'build', 'venv', 'Scripts', 'python.exe');
const python = existsSync(venvPython) ? venvPython : 'python';
const result = spawnSync(python, [join(root, 'scripts', 'build_qcf_fonts_from_ttx.py'), ...process.argv.slice(2)], {
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
