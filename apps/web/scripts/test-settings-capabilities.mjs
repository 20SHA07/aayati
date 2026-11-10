// Render the shipped Settings components: unavailable options must explain
// themselves without offering inert switches or a silent reciter replacement.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import * as appModel from '../app/app-model.ts';
import * as practiceTools from '../app/practice-tools.ts';

const require = createRequire(import.meta.url);
const icon = () => null;
const noop = () => {};
const renderedToggles = [];
const dependencies = {
  react: React,
  'react/jsx-runtime': require('react/jsx-runtime'),
  'lucide-react': new Proxy({}, { get: () => icon }),
  './app-model': appModel,
  './data': { chapters: require('quran-json/dist/chapters/en/index.json') },
  '../public/quran-pages-v1/597.json': JSON.parse(readFileSync(new URL('../public/quran-pages-v1/597.json', import.meta.url), 'utf8')),
  'quran-json/dist/chapters/en/95.json': require('quran-json/dist/chapters/en/95.json'),
  './recitation-sessions': {},
  './use-recitation-sessions': {},
  './use-recitation-warning': { previewRecitationWarning: noop },
  './practice-tools': practiceTools,
  './use-word-audio': {
    SEGMENT_RECITERS: {},
    fetchSegmentCatalog: async () => ({ version: 1, reciters: [] }),
    reciterNames: () => practiceTools.practiceReciters.map((reciter) => reciter.name),
    isKnownReciter: (name) => practiceTools.isPracticeReciter(name),
  },
  './mushaf-scripts': { defaultMushafScriptId: 'qpc-v1' },
  './bug-report-list': { BugReportList: icon },
  './demo-data': { buildDemoSessions: () => [], isDemoSession: () => false },
  './quran-resources': { fetchTranslationCatalog: async () => ({ version: 1, translations: [] }), fetchTafsirCatalog: async () => ({ version: 1, tafsirs: [] }), fetchTranslation: async () => null, fetchTafsirChapter: async () => null, fetchRevelationOrder: async () => ({}), translationLabel: (_catalog, id) => (id === 'quran-en' ? 'Saheeh International' : id) },
  './ui': {
    BrandMark: icon,
    Sheet: ({ children }) => React.createElement('section', null, children),
    SubpageHeader: ({ title }) => React.createElement('h1', null, title),
    RadioRow: ({ title, selected }) => React.createElement('button', { role: 'radio', 'aria-checked': selected }, title),
    SettingRow: ({ title }) => React.createElement('button', null, title),
    Toggle: (props) => { renderedToggles.push(props); return React.createElement('button', { role: 'switch', 'aria-checked': props.value, 'aria-label': props.label }); },
  },
};
const exports = {};
const source = ts.transpileModule(readFileSync(new URL('../app/settings-pages.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;
vm.runInNewContext(source, { exports, require(name) { assert.ok(name in dependencies, `Unexpected dependency ${name}`); return dependencies[name]; } });
const page = (settingKey, preferences = {}, updatePreferences = noop) => renderToStaticMarkup(React.createElement(exports.SettingDetailPage, {
  settingKey, preferences: { ...appModel.defaultPreferences, ...preferences }, updatePreferences, onBack: noop,
}));

test('Find my starting place is enabled by default and its switch updates the actual preference', () => {
  assert.equal(appModel.defaultPreferences.autoFindStart, true);
  renderedToggles.length = 0;
  const changes = [];
  const html = page('recitation', {}, (patch) => changes.push(patch));
  const control = renderedToggles.find((toggle) => toggle.label === 'Find my starting place');
  assert.ok(control);
  assert.equal(control.value, true);
  control.onChange(false);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].autoFindStart, false);
  assert.deepEqual(Object.keys(changes[0]), ['autoFindStart']);
  assert.match(html, /Common phrases need a few more words/);
  assert.match(html, /Paused sessions with saved words, chosen practice ranges, and review retries keep their place/);
  assert.match(page('recitation', { autoFindStart: false }), /aria-checked="false" aria-label="Find my starting place"/);
});

test('unimplemented feedback pages have an explanation and no working-looking toggle', () => {
  for (const settingKey of ['session-feedback', 'connection-feedback', 'testing-feedback']) {
    const html = page(settingKey);
    assert.match(html, /Not available/);
    assert.doesNotMatch(html, /role="switch"/);
  }
  const mistake = page('mistake-feedback');
  assert.equal((mistake.match(/role="switch"/g) ?? []).length, 2);
  assert.match(mistake, /Play a sound/);
  assert.match(mistake, /Vibrate my device/);
});

test('Tajweed coloring is configurable and scoped to the text layouts', () => {
  renderedToggles.length = 0;
  const changes = [];
  const html = page('marking', { tajweedColors: true }, (patch) => changes.push(patch));
  const control = renderedToggles.find((toggle) => toggle.label === 'Show Tajweed colors');
  assert.ok(control, 'the Tajweed switch is rendered');
  assert.equal(control.value, true);
  control.onChange(false);
  assert.equal(changes.length, 1);
  assert.equal(changes[0].tajweedColors, false);
  assert.match(html, /Quran Text and Translation layouts/);
  assert.match(html, /aria-label="Highlight mistake history"/);
  assert.match(html, /aria-label="Show similar phrases"/);
});

test('Settings shows only playable catalog reciters and openly identifies a legacy unavailable choice', () => {
  const reciters = page('reciters');
  for (const { name } of practiceTools.practiceReciters) assert.ok(reciters.includes(name));
  assert.doesNotMatch(reciters, /Yasser Al-Dosari/);
  assert.match(reciters, /Listening needs internet/);
  const listening = page('listening', { reciter: 'Yasser Al-Dosari', speed: 1.75 });
  assert.match(listening, /Yasser Al-Dosari — unavailable/);
  assert.match(listening, /aria-pressed="true"[^>]*>1\.75x/);
  assert.doesNotMatch(listening, /Hold down the green button/);
});

test('audio page states current capability before offering any action', () => {
  const audio = page('delete-audio');
  assert.match(audio, /No microphone recordings are saved/);
  assert.doesNotMatch(audio, /permanently deleted|existing recitations/);
});
