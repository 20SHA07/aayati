// Render test for the mic-start RecitationModeSheet: choosing an option
// persists recitationMode, closes the sheet and reports the mode; the
// "Ask me every time" checkbox writes askRecitationMode.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { defaultPreferences } from '../app/app-model.ts';

const code = ts.transpileModule(readFileSync(new URL('../app/recitation-mode-sheet.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function host({ preferences = {} } = {}) {
  let cursor = 0; let tree;
  const slots = [];
  let current = { ...defaultPreferences, ...preferences };
  const calls = { updates: [], choices: [], closed: 0 };
  const react = {
    useState(initial) {
      const index = cursor++; if (!slots[index]) slots[index] = { value: typeof initial === 'function' ? initial() : initial };
      return [slots[index].value, (update) => { slots[index].value = typeof update === 'function' ? update(slots[index].value) : update; }];
    },
    useRef(value) { const index = cursor++; if (!slots[index]) slots[index] = { current: value }; return slots[index]; },
    useEffect(callback) { cursor++; const slot = (slots[cursor - 1] ??= {}); if (!slot.ran) { slot.ran = true; callback(); } },
  };
  const jsx = (type, props, key) => ({ type, props: props ?? {}, key });
  const exports = {};
  vm.runInNewContext(code, {
    exports,
    require(name) {
      const deps = {
        react,
        'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: Symbol.for('fragment') },
        'lucide-react': new Proxy({}, { get: (_target, n) => `Icon:${String(n)}` }),
        './ui': { Sheet: 'Sheet' },
      };
      assert.ok(name in deps, `Unexpected dependency: ${name}`);
      return deps[name];
    },
    console,
  });
  const props = {
    get preferences() { return current; },
    updatePreferences(patch) { calls.updates.push(patch); current = { ...current, ...patch }; },
    onChoose(mode) { calls.choices.push(mode); },
    onClose() { calls.closed++; },
  };
  function render() { cursor = 0; tree = exports.RecitationModeSheet(props); }
  function nodes(predicate, root = tree) {
    if (!root || typeof root !== 'object') return [];
    if (Array.isArray(root)) return root.flatMap((child) => nodes(predicate, child));
    return [...(predicate(root) ? [root] : []), ...nodes(predicate, root.props?.children ?? null)];
  }
  const text = (root) => root == null || typeof root === 'boolean' ? '' : typeof root !== 'object' ? String(root) : Array.isArray(root) ? root.map(text).join('') : text(root.props?.children);
  return {
    calls, nodes, text: () => text(tree),
    render() { render(); },
    async clickOption(title) {
      const found = nodes((node) => node.type === 'button' && text(node).startsWith(title));
      assert.equal(found.length, 1, `option ${title}`);
      found[0].props.onClick();
      render();
    },
    toggleAsk(value) {
      const box = nodes((node) => node.type === 'input' && node.props.type === 'checkbox');
      assert.equal(box.length, 1);
      box[0].props.onChange({ target: { checked: value } });
    },
  };
}

test('each option reports its mode and persists recitationMode', async () => {
  for (const mode of ['recitation', 'tajweed']) {
    const h = host();
    h.render();
    const title = mode === 'tajweed' ? 'Recitation + Tajweed' : 'RecitationFollow my words';
    await h.clickOption(title);
    assert.deepEqual(h.calls.choices, [mode]);
    assert.equal(h.calls.updates.at(-1).recitationMode, mode);
    assert.equal(h.calls.closed, 1);
  }
});

test('the ask-every-time checkbox writes askRecitationMode and the honest note is shown', async () => {
  const h = host();
  h.render();
  assert.match(h.text(), /Ask me every time/);
  assert.match(h.text(), /does not grade your pronunciation/);
  h.toggleAsk(false);
  assert.equal(h.calls.updates.at(-1).askRecitationMode, false);
  h.toggleAsk(true);
  assert.equal(h.calls.updates.at(-1).askRecitationMode, true);
});
