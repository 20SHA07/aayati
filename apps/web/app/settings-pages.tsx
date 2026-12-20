'use client';

import { previewRecitationWarning } from './use-recitation-warning';

import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell, BookOpen, Bug, Check, ChevronDown, ChevronRight, CircleHelp,
  Cloud, Copy, Database, Download, EyeOff, FileText, Globe,
  Headphones, Highlighter, Info, Languages, LockKeyhole,
  Mail, MessageSquareWarning, Mic2, OctagonAlert, Palette,
  Pause, Play, Share2, Sun, Trash2, Vibrate, Volume2, Waves,
} from 'lucide-react';
import type { ManualSession, Preferences, SettingKey } from './app-model';
import { settingTitles } from './app-model';
import { chapters } from './data';
import previewTranslation from 'quran-json/dist/chapters/en/95.json';
import { RadioRow, SettingRow, Sheet, SubpageHeader, Toggle } from './ui';
import { getProgressStats, localDayKey } from './recitation-sessions';
import { useRecitationSessions } from './use-recitation-sessions';
import { isPracticeSpeed, practiceSpeeds } from './practice-tools';
import { TAJWEED_FONT_SCRIPT, fetchMushafManifest, type MushafScript } from './mushaf-scripts';
import { fetchTafsirCatalog, fetchTranslationCatalog, fetchWordTranslationCatalog, type WordTranslationEntry } from './quran-resources';
import { fetchSegmentCatalog, isKnownReciter, reciterNames, SEGMENT_RECITERS, type SegmentCatalog } from './use-word-audio';
import { BugReportList } from './bug-report-list';
import { buildDemoSessions, isDemoSession } from './demo-data';

type PreferenceProps = { preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void };
type Notice = { title: string; body: ReactNode };

function readLocalChoice(key: string, fallback: string) {
  try { return typeof window === 'undefined' ? fallback : localStorage.getItem(key) ?? fallback; }
  catch { return fallback; }
}

function NoticeSheet({ notice, onClose }: { notice: Notice; onClose: () => void }) {
  return <Sheet onClose={onClose} className="settings-notice"><h1>{notice.title}</h1><div className="notice-copy">{notice.body}</div><button className="primary-action" type="button" onClick={onClose}>Got it</button></Sheet>;
}

function PreferenceRow({ icon, title, description, value, onChange, info }: {
  icon?: ReactNode; title: string; description?: string; value: boolean;
  onChange: (value: boolean) => void; info?: () => void;
}) {
  return <div className="preference-row"><div className="preference-control">{icon ? <span className="preference-icon">{icon}</span> : null}<b>{title}</b>{info ? <button className="preference-info" type="button" onClick={info} aria-label={`About ${title}`}><Info aria-hidden="true" size={21} /></button> : null}<Toggle value={value} onChange={onChange} label={title} /></div>{description ? <p>{description}</p> : null}</div>;
}

function SettingsSection({ title, description, children, className = '' }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return <section className={`settings-detail-section ${className}`}><h2>{title}</h2><div className="detail-card">{children}</div>{description ? <p className="settings-explanation">{description}</p> : null}</section>;
}

export function AccountPage({ onBack }: { onBack: () => void }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [feature, setFeature] = useState(false);
  const [featureText, setFeatureText] = useState(() => readLocalChoice('hifz-feature-request-draft', ''));
  const [draftSaved, setDraftSaved] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const unavailableAccount = (title: string) => setNotice({ title, body: 'You are using a local demo account. Account sign-in and account changes are not connected yet. Your saved goals and reading preferences remain on this device.' });
  const accountLinks = [
    { title: 'About Aayati', icon: <Info />, action: () => setNotice({ title: 'About Aayati', body: <><p>A personal space for reading, reviewing, and memorizing the Quran.</p><p>Read the Madani Mushaf, hide verses to practice, create goals, and keep track of your sessions.</p><p className="notice-muted">Preview edition · Your progress is saved on this device.</p></> }) },
    { title: 'Request a Feature', icon: <MessageSquareWarning />, action: () => { setDraftSaved(false); setFeature(true); } },
    { title: 'Help Center', icon: <CircleHelp />, action: () => setNotice({ title: 'Help Center', body: <><h2>Find a chapter</h2><p>Open the Quran reader and tap the menu. Choose a chapter, Juz, or saved bookmark.</p><h2>Practice memorization</h2><p>Tap the eye icon to hide verses, then reveal words as you practice. The microphone follows your recitation and saves matched-word progress on this device. Microphone audio is only stored if you turn on “Save recitation audio”, and stays on this device.</p><h2>Set a goal</h2><p>Open Goals, choose Start a New Goal, and select the passage and schedule that work for you.</p></> }) },
    { title: 'Share Application', icon: <Share2 />, action: () => setShareUrl(window.location.origin) },
    { title: 'Terms of Service', icon: <ChevronRight />, action: () => setNotice({ title: 'Terms of Service', body: 'This is a personal preview of Aayati. Cloud accounts and external services are not enabled, and every feature is free. Published service terms will be available when those services launch.' }) },
    { title: 'Privacy Policy', icon: <ChevronRight />, action: () => setNotice({ title: 'Privacy Policy', body: <><p>Your reading preferences, goals, and saved sessions are kept in this browser on this device.</p><p>This preview does not upload recitation audio or send it for AI training. You can review the audio choices under Settings → Data Usage.</p></> }) },
    { title: 'Switch to Email Login', icon: <Mail />, action: () => unavailableAccount('Switch to Email Login') },
    { title: 'Delete Account', icon: <Trash2 />, danger: true, action: () => setNotice({ title: 'Delete Account', body: 'There is no cloud account connected to this preview, so there is no account to delete. No data has been removed.' }) },
  ];
  async function copyLink() {
    try { await navigator.clipboard.writeText(shareUrl ?? window.location.origin); setShareUrl(null); setNotice({ title: 'Link copied', body: 'The address is copied. Because this app is running locally, the link works only on this computer.' }); }
    catch { setNotice({ title: 'Copy the address', body: <p>Select and copy this address: <code>{shareUrl}</code></p> }); setShareUrl(null); }
  }
  function saveDraft() {
    try { localStorage.setItem('hifz-feature-request-draft', featureText.trim()); setDraftSaved(true); }
    catch { setNotice({ title: 'Could not save draft', body: 'Browser storage is unavailable. Please copy your suggestion before closing this window.' }); }
  }
  return <main className="subpage account-page"><SubpageHeader title="Account" onBack={onBack} /><div className="subpage-scroll">
    <div className="account-overview">
    <section className="framed-card account-profile"><span className="account-avatar">A</span><div><h1>Your account</h1><p>Local account — your data stays on this device</p></div></section>
    <dl className="account-facts"><div><dt>Joined</dt><dd>24/08/2026</dd></div></dl>
    <div className="account-actions"><button type="button" className="secondary-action" onClick={() => unavailableAccount('Switch Account')}>Switch account</button><button type="button" className="secondary-action" onClick={() => unavailableAccount('Log Out')}>Log out</button></div>
    </div>
    <div className="account-information">
    <section className="card account-links">{accountLinks.map((link) => <button type="button" className={`list-row account-link ${link.danger ? 'danger' : ''}`} key={link.title} onClick={link.action}><span className="list-row-icon">{link.icon}</span><span className="list-row-copy"><b>{link.title}</b></span><ChevronRight aria-hidden="true" size={18} /></button>)}</section>
    </div>
  </div>
    {notice ? <NoticeSheet notice={notice} onClose={() => setNotice(null)} /> : null}
    {feature ? <Sheet onClose={() => setFeature(false)} className="settings-notice"><h1>Request a Feature</h1><p>What would make your Quran practice better?</p><textarea aria-label="Feature suggestion" value={featureText} onChange={(event) => { setFeatureText(event.target.value); setDraftSaved(false); }} placeholder="Describe your suggestion…" rows={5} /><p className="notice-muted">Suggestions can be saved as a draft on this device. Sending is not available yet.</p>{draftSaved ? <p className="notice-saved" role="status"><Check aria-hidden="true" size={17} /> Draft saved on this device</p> : null}<button type="button" className="primary-action" disabled={!featureText.trim()} onClick={saveDraft}>Save Draft</button></Sheet> : null}
    {shareUrl ? <Sheet onClose={() => setShareUrl(null)} className="settings-notice"><h1>Share Application</h1><p>This local address opens Aayati on this computer.</p><input className="share-url" readOnly aria-label="App address" value={shareUrl} onFocus={(event) => event.target.select()} /><button className="primary-action" type="button" onClick={copyLink}><Copy aria-hidden="true" size={17} /> Copy Link</button></Sheet> : null}
  </main>;
}

const settingsSections: Array<{ title: string; rows: Array<{ key: SettingKey; icon: ReactNode; danger?: boolean }> }> = [
  { title: 'Recitation & listening', rows: [{ key: 'recitation', icon: <Mic2 /> }, { key: 'listening', icon: <Play fill="currentColor" /> }, { key: 'reciters', icon: <Headphones /> }] },
  { title: 'Quran appearance', rows: [{ key: 'mushaf', icon: <BookOpen /> }, { key: 'hidden', icon: <EyeOff /> }, { key: 'marking', icon: <Highlighter fill="currentColor" /> }, { key: 'translations', icon: <Languages /> }, { key: 'tafsir', icon: <BookOpen /> }] },
  { title: 'Appearance', rows: [{ key: 'language', icon: <Globe /> }, { key: 'theme', icon: <Sun /> }] },
  { title: 'Feedback', rows: [{ key: 'reminders', icon: <Bell /> }, { key: 'mistake-feedback', icon: <OctagonAlert /> }, { key: 'session-feedback', icon: <Mic2 /> }, { key: 'connection-feedback', icon: <Cloud /> }, { key: 'testing-feedback', icon: <Headphones /> }] },
  { title: 'Data', rows: [{ key: 'data-usage', icon: <LockKeyhole /> }, { key: 'delete-audio', icon: <Trash2 />, danger: true }] },
];

export function SettingsHubPage({ onBack, onSetting }: { onBack: () => void; onSetting: (key: SettingKey) => void; onReader?: () => void }) {
  return <main className="subpage settings-hub"><SubpageHeader title="Settings" onBack={onBack} /><div className="subpage-scroll">
    {settingsSections.map((section) => <section className="settings-group" key={section.title}><h2 className="overline">{section.title}</h2><div className="card">{section.rows.map((row) => <SettingRow key={row.key} icon={row.icon} title={settingTitles[row.key]} danger={row.danger} onClick={() => onSetting(row.key)} />)}</div></section>)}
  </div></main>;
}

function FeedbackSettings({ kind, preferences, updatePreferences }: { kind: 'mistake' | 'session' | 'connection' | 'testing' } & PreferenceProps) {
  const [effect, setEffect] = useState(() => readLocalChoice('hifz-mistake-effect', 'Bounce'));
  const [chooseEffect, setChooseEffect] = useState(false);
  if (kind !== 'mistake') return <SettingsSection title="Not available"><p className="settings-service-note">{kind === 'session' ? 'Session start and stop sounds and vibration are not available.' : kind === 'connection' ? 'Connection sounds and vibration are not available. Recitation recognition works offline after the voice pack is ready.' : 'Spot-test sounds and vibration are not available.'} Mistake Feedback has the sound and vibration controls that work during recitation.</p></SettingsSection>;
  return <>
    <SettingsSection title="Sound" description="Play a sound when a finished phrase provides enough evidence that a word needs repeating."><PreferenceRow icon={<Volume2 />} title="Play a sound" value={preferences.mistakeSound} onChange={(value) => updatePreferences({ mistakeSound: value })} /><button className="sound-effect-row" type="button" onClick={() => setChooseEffect(true)}><span>Sound effect</span><b>{effect}</b><ChevronRight aria-hidden="true" size={19} /></button></SettingsSection>
    <SettingsSection title="Haptic" description="Vibrate when a word needs repeating, if your device supports vibration."><PreferenceRow icon={<Vibrate />} title="Vibrate my device" value={preferences.mistakeVibrate} onChange={(value) => { updatePreferences({ mistakeVibrate: value }); if (value && 'vibrate' in navigator) navigator.vibrate(60); }} /></SettingsSection>
    {chooseEffect ? <Sheet onClose={() => setChooseEffect(false)} className="settings-notice"><h1>Sound Effect</h1><p className="notice-muted">Select a sound and tap play to hear a preview.</p><div className="sound-choices">{['Bounce', 'Chime', 'Soft'].map((name) => <div key={name}><RadioRow title={name} selected={effect === name} onClick={() => { setEffect(name); try { localStorage.setItem('hifz-mistake-effect', name); } catch { /* Selection remains available for this visit. */ } }} /><button type="button" aria-label={`Preview ${name}`} onClick={() => previewRecitationWarning(name)}><Play aria-hidden="true" size={18} /></button></div>)}</div><button className="primary-action" type="button" onClick={() => setChooseEffect(false)}>Done</button></Sheet> : null}
  </>;
}

/** Style/word-timing subtitle shown for reciters backed by a segment pack. */
function reciterSubtitle(name: string, catalog: SegmentCatalog | null) {
  const slug = SEGMENT_RECITERS[name]?.slug;
  const entry = catalog?.reciters.find((item) => item.name === name || (slug && item.slug === slug));
  if (!entry) return undefined;
  const style = entry.style ? entry.style[0].toUpperCase() + entry.style.slice(1) : null;
  return [style, entry.hasSegments ? 'word timings' : null].filter(Boolean).join(' · ') || undefined;
}

type DownloadEntry = { id: string; name: string; languageName: string; note?: string };

function DownloadList({ type, onReciter, preferences, updatePreferences }: { type: 'reciters' | 'translations' | 'tafsir'; onReciter?: (name: string) => void } & PreferenceProps) {
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set(['English', 'العربية']));
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedChapter, setSelectedChapter] = useState('1');
  const [notice, setNotice] = useState<Notice | null>(null);
  const [entries, setEntries] = useState<DownloadEntry[] | null>(null);
  const [wordEntries, setWordEntries] = useState<WordTranslationEntry[] | null>(null);
  const [segmentCatalog, setSegmentCatalog] = useState<SegmentCatalog | null>(null);
  const selectedId = type === 'translations' ? preferences.translationId : type === 'tafsir' ? preferences.tafsirId : null;
  useEffect(() => {
    let active = true;
    if (type === 'translations') {
      void fetchTranslationCatalog().then((catalog) => { if (active) setEntries(catalog.translations.map((entry) => ({ id: entry.id, name: entry.name, languageName: entry.languageName, note: entry.source === 'tanzil' ? 'Tanzil' : 'QuranEnc' }))); });
      void fetchWordTranslationCatalog().then((catalog) => { if (active) setWordEntries(catalog.wordTranslations); });
    } else if (type === 'tafsir') {
      void fetchTafsirCatalog().then((catalog) => { if (active) setEntries(catalog.tafsirs.map((entry) => ({ id: entry.id, name: entry.name, languageName: entry.languageName }))); });
    } else {
      void fetchSegmentCatalog().then((catalog) => { if (active) setSegmentCatalog(catalog); });
    }
    return () => { active = false; };
  }, [type]);
  function requestDownload(name: string) { setNotice({ title: 'Download unavailable', body: `${name} is listed for browsing. Download files are not connected in this preview, so nothing has been downloaded.` }); }
  function choose(id: string) {
    if (type === 'translations') updatePreferences({ translationId: id });
    else if (type === 'tafsir') updatePreferences({ tafsirId: id });
  }
  const reciterList = reciterNames(segmentCatalog);
  const groups = entries ? [...new Set(entries.map((entry) => entry.languageName))] : [];
  return <div className={`download-browser ${type}`}>
    {type === 'translations' ? <><h2>Downloaded</h2><div className="download-items included-translation"><button type="button" onClick={() => choose('quran-en')}><span><b>Umm Muhammad, Saheeh International</b><small>English · Included with Aayati</small></span>{selectedId === 'quran-en' ? <i><Check aria-hidden="true" size={16} /></i> : null}</button></div></> : null}
    <h2>{type === 'reciters' ? 'Available for listening' : 'Included'}</h2>{type === 'reciters' ? <p className="settings-service-note">These voices can stream in Listen and practise. Listening needs internet; offline recording downloads are unavailable.</p> : null}
    {type === 'reciters' ? <div className="download-items reciter-items">{reciterList.map((name) => { const subtitle = reciterSubtitle(name, segmentCatalog); return <button type="button" key={name} onClick={() => setSelected(name)}><span><b>{name}</b>{subtitle ? <small>{subtitle}</small> : null}</span><ChevronRight aria-hidden="true" size={18} /></button>; })}</div> : <div className="download-groups">{entries === null ? <p className="empty-downloads">Loading the catalog…</p> : groups.map((language) => {
      const isOpen = openGroups.has(language); const items = entries.filter((entry) => entry.languageName === language);
      return <section key={language}><button className="download-group-title" type="button" aria-expanded={isOpen} onClick={() => setOpenGroups((current) => { const next = new Set(current); if (isOpen) next.delete(language); else next.add(language); return next; })}><span>{language}</span><ChevronDown aria-hidden="true" className={isOpen ? 'rotated' : ''} size={18} /></button>{isOpen ? <div className="download-items">{items.map((item) => <button type="button" key={item.id} onClick={() => choose(item.id)}><span><b dir="auto">{item.name}</b><small>{item.note ? `${language} · ${item.note}` : language}</small></span>{selectedId === item.id ? <i><Check aria-hidden="true" size={16} /></i> : null}</button>)}</div> : null}</section>;
    })}</div>}
    {type === 'translations' && wordEntries !== null && (wordEntries.length > 0 || preferences.wordTranslationId) ? <>
      <h2>Word by word</h2>
      <div className="download-items wbw-items">
        <button type="button" onClick={() => updatePreferences({ wordTranslationId: '' })}><span><b>Off</b><small>Hide word-by-word glosses</small></span>{preferences.wordTranslationId === '' ? <i><Check aria-hidden="true" size={16} /></i> : null}</button>
        {wordEntries.map((entry) => <button type="button" key={entry.id} onClick={() => updatePreferences({ wordTranslationId: entry.id })}><span><b dir="auto">{entry.name}</b><small>{entry.languageName}</small></span>{preferences.wordTranslationId === entry.id ? <i><Check aria-hidden="true" size={16} /></i> : null}</button>)}
      </div>
    </> : null}
    {selected ? <Sheet onClose={() => setSelected(null)} className="settings-notice"><h1>{selected}</h1><p>Choose a chapter to manage its recitation.</p><label className="stacked-field">Chapter<select value={selectedChapter} onChange={(event) => setSelectedChapter(event.target.value)}>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.id}. {chapter.transliteration}</option>)}</select></label><p className="notice-muted">Offline audio downloads are not connected yet.</p>{onReciter ? <button className="secondary-action" type="button" onClick={() => { onReciter(selected); setSelected(null); }}>Use This Reciter</button> : null}<button className="primary-action" type="button" onClick={() => requestDownload(`${selected} · ${chapters[Number(selectedChapter) - 1]?.transliteration}`)}><Download aria-hidden="true" size={17} /> Download Chapter</button></Sheet> : null}
    {notice ? <NoticeSheet notice={notice} onClose={() => setNotice(null)} /> : null}
  </div>;
}

function PreviewOrnament() {
  return <svg className="preview-ornament" viewBox="0 0 60 27" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M2 2h56v23H2zM4 4c10 0 3 10 13 10S22 4 31 4s8 10 17 10 4-10 8-10M4 23c10 0 3-10 13-10s5 10 14 10 8-10 17-10 4 10 8 10" /><path d="M7 7c12 0 2 13 12 13S22 7 31 7s9 13 17 13 0-13 7-13M6 20c13-4 4-10 13-10s4 10 12 10 6-10 16-10 3 10 8 10M16 3c-7 5-7 16 0 21M45 3c7 5 7 16 0 21" /><path d="m30 3 5 10-5 11-5-11z" /></svg>;
}

type MushafPageFile = { specialLines: Array<{ lineNumber: number; kind: string; chapterId?: number }>; words: Array<{ id: number; lineNumber: number; text: string; code: string }> };

function MushafPreview({ layout }: { layout: Preferences['readingLayout'] }) {
  const [bookPage, setBookPage] = useState<MushafPageFile | null>(null);
  useEffect(() => {
    if (layout !== 'Book' || bookPage) return;
    let active = true;
    void fetch('/quran-pages-v1/597.json').then((response) => (response.ok ? (response.json() as Promise<MushafPageFile>) : null))
      .then((page) => { if (active && page) setBookPage(page); }).catch(() => undefined);
    return () => { active = false; };
  }, [layout, bookPage]);
  if (layout !== 'Book') return <div className={`mushaf-preview adaptive-preview ${layout === 'Quran Text' ? 'text-preview' : ''}`} dir="rtl"><h3>سُورَةُ التِّينِ</h3>{previewTranslation.verses.slice(0, 4).map((verse) => <div key={verse.id}><p>{verse.text} <span>﴿{verse.id}﴾</span></p>{layout === 'Translation / Transliteration' ? <p className="translation-preview-copy" dir="ltr">{verse.translation}</p> : null}</div>)}</div>;
  if (!bookPage) return <div className="mushaf-preview book-preview" dir="rtl" aria-label="Madani Mushaf preview, page 597" />;
  return <div className="mushaf-preview book-preview" dir="rtl" aria-label="Madani Mushaf preview, page 597">{Array.from({ length: 15 }, (_, index) => index + 1).map((line) => {
    const special = bookPage.specialLines.find((entry) => entry.lineNumber === line);
    if (special?.kind === 'surah-header') return <div className="preview-surah" key={line}><PreviewOrnament /><b>سُورَةُ {chapters[(special.chapterId ?? 1) - 1].name}</b><PreviewOrnament /></div>;
    if (special?.kind === 'basmala') return <div className="preview-basmala" key={line} role="img" aria-label="بسم الله الرحمن الرحيم" />;
    return <div className="preview-qcf-line" key={line}>{bookPage.words.filter((word) => word.lineNumber === line).map((word) => <span key={word.id} aria-label={word.text}>{word.code}</span>)}</div>;
  })}</div>;
}

export function SettingDetailPage({ settingKey, onBack, onSetting, preferences, updatePreferences }: { settingKey: SettingKey; onBack: () => void; onSetting?: (key: SettingKey) => void } & PreferenceProps) {
  const languages = ['English', 'العربية', 'Français', 'Bahasa Melayu', 'Bahasa Indonesia', 'Русский', 'Türkçe', 'Español', 'Deutsch', 'Hausa', 'اردو', 'Português'];
  const [notice, setNotice] = useState<Notice | null>(null);
  const [fontOpen, setFontOpen] = useState(false);
  const [reciterOpen, setReciterOpen] = useState(false);
  const [downloadsOpen, setDownloadsOpen] = useState(false);
  const [reminderTime, setReminderTime] = useState(() => readLocalChoice('hifz-reminder-time', '20:00'));
  const [mushafScripts, setMushafScripts] = useState<MushafScript[]>([]);
  const [segmentCatalog, setSegmentCatalog] = useState<SegmentCatalog | null>(null);
  useEffect(() => { let active = true; void fetchMushafManifest().then((manifest) => { if (active) setMushafScripts(manifest.scripts); }); return () => { active = false; }; }, []);
  useEffect(() => { let active = true; void fetchSegmentCatalog().then((catalog) => { if (active) setSegmentCatalog(catalog); }); return () => { active = false; }; }, []);
  const reciterList = reciterNames(segmentCatalog);
  let content: ReactNode;
  if (settingKey === 'recitation') content = <><SettingsSection title="Starting place"><PreferenceRow icon={<Mic2 />} title="Find my starting place" description="At the start of a new session, recite a clear phrase from anywhere in the Quran. The app finds that place once, then follows your reading. Common phrases need a few more words." value={preferences.autoFindStart} onChange={(value) => updatePreferences({ autoFindStart: value })} /><p className="settings-service-note">Turn this off to start from the verse you choose. Paused sessions with saved words, chosen practice ranges, and review retries keep their place.</p></SettingsSection><SettingsSection title="Word Following"><PreferenceRow icon={<OctagonAlert />} title="Highlight words to review" description="Mark words the recognizer may have missed. These are suggestions to revisit, not a pronunciation score." value={preferences.detectMistakes} onChange={(value) => updatePreferences({ detectMistakes: value })} /><PreferenceRow icon={<Languages />} title="Check vowels and endings" description="When the recognizer reports Arabic diacritics, compare them with the page and flag words whose vowels differ. Speech without diacritics is never flagged." value={preferences.detectTashkeel} onChange={(value) => updatePreferences({ detectTashkeel: value })} /><PreferenceRow icon={<Pause />} title="Pause the microphone at a mistake" description="Stop listening when a finished phrase provides enough evidence of a missed, different, or extra word. Tap the microphone to retry." value={preferences.pauseOnMistake} onChange={(value) => updatePreferences({ pauseOnMistake: value })} /><PreferenceRow icon={<Play />} title="Keep following after a mistake" description="Mark the word for review and keep following your recitation. Turn this off to wait at the word until you repeat it." value={preferences.followPastMistakes} onChange={(value) => updatePreferences({ followPastMistakes: value })} /><PreferenceRow icon={<Check />} title="Show corrected words in green" description="A short green glow shows when the word has been heard again." value={preferences.correctedHighlight} onChange={(value) => updatePreferences({ correctedHighlight: value })} /><p className="settings-service-note">Word following can keep going when a word is missed or changed — the word is marked for review and you can repeat it later to clear the mark — or it can wait at the word until you repeat it. Mistake Feedback controls the sound and vibration used when a finished phrase provides enough evidence for a review suggestion.</p></SettingsSection><SettingsSection title="Sessions"><PreferenceRow icon={<Pause fill="currentColor" />} title="Resume word following" description="Continue the current session when restarting the microphone. Saved sessions can also be resumed from Activity after you reopen the app." value={preferences.resumableSessions} onChange={(value) => updatePreferences({ resumableSessions: value })} /><PreferenceRow icon={<Headphones />} title="Save recitation audio" description="Keep each session’s microphone recording on this device and play it back from the session page. Flagged words get tap-to-hear marks. Off means audio is never kept." value={preferences.saveAudio} onChange={(value) => updatePreferences({ saveAudio: value })} /></SettingsSection><SettingsSection title="Troubleshooting"><PreferenceRow icon={<Bug />} title="Record a diagnostic log" description="Keep this session's microphone audio and recognition details in memory so you can save them as files after stopping. Nothing is uploaded, and the recording is discarded when you leave the reader or start another session." value={preferences.voiceDiagnostics} onChange={(value) => updatePreferences({ voiceDiagnostics: value })} /><PreferenceRow icon={<Mic2 />} title="Word-by-word engine (beta)" description="Follow the verses word by word at any pace instead of listening in phrases. Uses the same voice pack. If it cannot start, the standard engine is used." value={preferences.followEngine} onChange={(value) => updatePreferences({ followEngine: value })} /><PreferenceRow icon={<Mic2 />} title="Letter by letter" description="With hidden words and the word-by-word engine, each word appears letter by letter as you recite it instead of all at once." value={preferences.letterReveal} onChange={(value) => updatePreferences({ letterReveal: value })} /><PreferenceRow icon={<Languages />} title="Closer vowel check (beta)" description="Listen for a changed vowel in each word you recite, using two extra on-device models (49 MB). Needs “Check vowels and endings”. Marks are suggestions and can be wrong, most often in fast recitation." value={preferences.vowelCheck} onChange={(value) => updatePreferences({ vowelCheck: value })} /><PreferenceRow icon={<Waves />} title="Raw microphone" description="Turn off the browser's echo cancellation, noise suppression and automatic gain. Try this if words are missed while reciting." value={preferences.rawMicrophone} onChange={(value) => updatePreferences({ rawMicrophone: value })} /><PreferenceRow icon={<Bug />} title="Developer mode" description="Automatically keep a diagnostic recording (microphone audio + recognition events + console errors) for every recitation session on this device — the last 10 — and download them from the list below. Nothing is uploaded." value={preferences.developerMode} onChange={(value) => updatePreferences({ developerMode: value })} />{preferences.developerMode ? <BugReportList /> : null}<p className="settings-service-note">Changes apply the next time you start reciting.</p></SettingsSection><p className="settings-service-note">Download or manage the offline voice pack from the microphone in the Quran reader. Recognition runs on your device. Vowel checks compare the text the recognizer returns with the page; tajweed rules are shown for flagged words as guidance. Pronunciation and tajweed sound quality are not graded.</p></>;
  else if (settingKey === 'listening') content = <><SettingsSection title="Reciter" className="reciter-section"><button className="reciter-select" type="button" onClick={() => setReciterOpen(true)}><span>{preferences.reciter}{!isKnownReciter(preferences.reciter, segmentCatalog) ? ' — unavailable' : ''}</span><ChevronDown aria-hidden="true" size={22} /></button><button className="manage-downloads" type="button" onClick={() => onSetting ? onSetting('reciters') : setDownloadsOpen(true)}><span>Available reciters</span><Download aria-hidden="true" size={22} /></button></SettingsSection><SettingsSection title="Play speed">{!isPracticeSpeed(preferences.speed) ? <p className="settings-service-note" role="status">Your saved speed, {preferences.speed}×, is unavailable. Choose a speed below before listening.</p> : null}<div className="speed-grid">{practiceSpeeds.map((speed) => <button className={preferences.speed === speed ? 'active' : ''} type="button" aria-pressed={preferences.speed === speed} key={speed} onClick={() => updatePreferences({ speed })}>{speed}x</button>)}</div></SettingsSection></>;
  else if (settingKey === 'mushaf') content = <><section className="settings-detail-section"><h2>Select Reading Layout</h2><div className="reading-layout-options" role="radiogroup" aria-label="Reading layout">{(['Book', 'Quran Text', 'Translation / Transliteration'] as const).map((item) => <button className={`reading-layout-option ${preferences.readingLayout === item ? 'selected' : ''}`} key={item} type="button" role="radio" aria-checked={preferences.readingLayout === item} onClick={() => updatePreferences({ readingLayout: item })}>{item === 'Book' ? <BookOpen /> : item === 'Quran Text' ? <FileText /> : <Languages />}<span className="layout-option-copy"><b>{item}</b><small>{item === 'Book' ? 'Madani Mushaf (1405)' : item === 'Quran Text' ? 'Resizable Quran Text' : 'Saheeh International · English'}</small></span><i className="layout-radio" /></button>)}</div></section><SettingsSection title="Script" description="The mushaf edition used for page layout and calligraphy."><div className="standalone-radio-list" role="radiogroup" aria-label="Mushaf script">{(mushafScripts.length ? mushafScripts : [{ id: 'qpc-v1', name: 'Madani (Uthman Taha 1405H) — QPC V1', pages: 604, linesPerPage: 15 } as MushafScript]).map((script) => <RadioRow key={script.id} title={script.name} subtitle={`${script.pages} pages · ${script.linesPerPage} lines${script.edition ? ` · ${script.edition}` : ''}`} selected={preferences.mushafScript === script.id} onClick={() => updatePreferences({ mushafScript: script.id })} />)}</div></SettingsSection><button className="mushaf-font-choice" type="button" onClick={() => setFontOpen(true)}><span><b>Mushaf layout and font</b><small>Choose the different Mushaf you wish to use.</small></span><ChevronRight aria-hidden="true" size={23} /></button><section className="settings-detail-section preview-section"><h2>Preview</h2><MushafPreview layout={preferences.readingLayout} /></section></>;
  else if (settingKey === 'hidden') content = <SettingsSection title="Ayah Adjustments" description="Hide the words that you haven't recited yet, to practice your memorization."><PreferenceRow icon={<EyeOff />} title="Hide Verses" value={preferences.hiddenVerses} onChange={(value) => updatePreferences({ hiddenVerses: value })} /><PreferenceRow icon={<EyeOff />} title="Hide verse markers" value={preferences.hideMarkers} onChange={(value) => updatePreferences({ hideMarkers: value })} /></SettingsSection>;
  else if (settingKey === 'marking') content = <><SettingsSection title="Tajweed Quran" description="Read from the printed tajweed mushaf, with each rule in its own colour."><PreferenceRow icon={<Palette />} title="Tajweed Quran" value={preferences.mushafScript === TAJWEED_FONT_SCRIPT} onChange={(value) => updatePreferences({ mushafScript: value ? TAJWEED_FONT_SCRIPT : 'qpc-v1' })} /></SettingsSection><SettingsSection title="Tajweed Colors" description="Colour the recitation rules in the Arabic text."><PreferenceRow icon={<Palette />} title="Show Tajweed colors" value={preferences.tajweedColors} onChange={(value) => updatePreferences({ tajweedColors: value })} /><p className="settings-service-note">Tajweed colours show in the Quran Text and Translation layouts, not in the Book layout’s calligraphy. Word feedback does not grade Tajweed or pronunciation.</p></SettingsSection><SettingsSection title="Mistakes" description="Highlight words from your saved review history. False alarms you dismissed are excluded."><PreferenceRow icon={<Highlighter fill="currentColor" />} title="Highlight mistake history" description="Words you slip on are shaded, deeper each time you miss them again and lighter once you recite them cleanly." value={preferences.mistakeHistory} onChange={(value) => updatePreferences({ mistakeHistory: value })} /><div className="heat-legend"><span className="heat-swatch history-heat-1">once</span><span className="heat-swatch history-heat-2">twice</span><span className="heat-swatch history-heat-3">often</span></div></SettingsSection><SettingsSection title="Similar Phrases" description="Show phrases this verse shares with other places in the Quran (Mutashabihat), or verses sharing three or more words when that data is not installed."><PreferenceRow icon={<Copy />} title="Show similar phrases" value={preferences.similarPhrases} onChange={(value) => updatePreferences({ similarPhrases: value })} /></SettingsSection></>;
  else if (settingKey === 'language') content = <div className="standalone-radio-list" role="radiogroup" aria-label="Language">{languages.map((language) => <RadioRow key={language} title={language} selected={preferences.language === language} onClick={() => updatePreferences({ language })} />)}{preferences.language !== 'English' ? <p className="settings-service-note">Your language preference is saved. Interface translations are not available yet.</p> : null}</div>;
  else if (settingKey === 'theme') content = <div className="theme-swatches" role="radiogroup" aria-label="Theme">{(['Auto', 'Light', 'Dark'] as const).map((theme) => <button className={`theme-swatch ${preferences.theme === theme ? 'selected' : ''}`} key={theme} type="button" role="radio" aria-checked={preferences.theme === theme} onClick={() => updatePreferences({ theme })}><span className={`theme-swatch-preview ${theme === 'Light' ? 'theme-light' : theme === 'Dark' ? 'theme-dark' : 'swatch-auto'}`} aria-hidden="true">{theme === 'Auto' ? <><i className="swatch-half theme-light" /><i className="swatch-half theme-dark" /></> : null}<i className="swatch-bar" /><i className="swatch-card" /></span><b>{theme === 'Auto' ? 'Auto (light/dark)' : theme}</b></button>)}</div>;
  else if (settingKey === 'reminders') content = <><SettingsSection title="Streak"><PreferenceRow icon={<Bell />} title="Streak Reminder" value={preferences.streakReminder} onChange={(value) => updatePreferences({ streakReminder: value })} /></SettingsSection>{preferences.streakReminder ? <SettingsSection title="Reminder time" description="Your preferred time is saved here. Browser notifications are not connected yet."><label className="reminder-time"><span>Every day at</span><input type="time" aria-label="Reminder time" value={reminderTime} onChange={(event) => { setReminderTime(event.target.value); try { localStorage.setItem('hifz-reminder-time', event.target.value); } catch { /* Preference stays selected for this visit. */ } }} /></label></SettingsSection> : null}</>;
  else if (settingKey === 'mistake-feedback' || settingKey === 'session-feedback' || settingKey === 'connection-feedback' || settingKey === 'testing-feedback') content = <FeedbackSettings key={settingKey} kind={settingKey === 'mistake-feedback' ? 'mistake' : settingKey === 'session-feedback' ? 'session' : settingKey === 'connection-feedback' ? 'connection' : 'testing'} preferences={preferences} updatePreferences={updatePreferences} />;
  else if (settingKey === 'reciters' || settingKey === 'translations' || settingKey === 'tafsir') content = <DownloadList key={settingKey} type={settingKey} preferences={preferences} updatePreferences={updatePreferences} onReciter={(name) => updatePreferences({ reciter: name })} />;
  else if (settingKey === 'data-usage') content = <><SettingsSection title="On-device recognition" description="Your microphone audio is processed in memory on this device. It is not uploaded, saved as a recording, or used for training."><p className="settings-service-note">The microphone runs only after you start reciting. It stops when you stop, leave the reader, or put the app in the background.</p></SettingsSection><SettingsSection title="Saved sessions" description="Matched words, practice time, your stopping place, and review suggestions are saved on this device. They survive reopening the app, but clearing site data removes them."><p className="settings-service-note">Open Activity to resume or remove a saved session. Sample engine tests are labelled and excluded from your progress and goals.</p></SettingsSection><SettingsSection title="Sample data" description="For showing the app to someone. Adds ten days of example sessions so progress, streak and review suggestions are filled in. They are labelled sample sessions and can be removed at any time."><DemoDataControls /></SettingsSection><SettingsSection title="Downloaded voice pack" description="The recognition model is stored in this browser so it can work without an internet connection."><p className="settings-service-note">Manage or remove it from the voice controls in the Quran reader. Your browser may remove downloaded data if storage runs low; the app will let you download it again.</p></SettingsSection></>;
  else content = <section className="delete-audio-page"><div className="audio-data-illustration" aria-hidden="true"><Database aria-hidden="true" size={58} /><i /><i /><i /></div><h2>No microphone recordings are saved</h2><p>Your audio is used in memory while you recite. There are no saved microphone recordings to play or delete.</p><p>To remove saved word progress or review suggestions, open Activity and remove the relevant session. Manage the downloaded recognition voice pack from the microphone controls in the Quran reader.</p><button className="primary-action" type="button" onClick={onBack}>Back to Settings</button></section>;
  return <main className={`subpage setting-detail setting-${settingKey}`}><SubpageHeader title={settingTitles[settingKey]} onBack={onBack} /><div className="subpage-scroll">{content}</div>
    {notice ? <NoticeSheet notice={notice} onClose={() => setNotice(null)} /> : null}
    {reciterOpen ? <Sheet onClose={() => setReciterOpen(false)} className="settings-notice reciter-choice-sheet"><h1>Select Reciter</h1><p>These voices are available for online listening.</p>{!isKnownReciter(preferences.reciter, segmentCatalog) ? <p className="settings-service-note" role="status">Your saved voice, {preferences.reciter}, is unavailable. Choose a voice below before listening.</p> : null}<div className="standalone-radio-list" role="radiogroup" aria-label="Reciter">{reciterList.map((name) => <RadioRow key={name} title={name} subtitle={reciterSubtitle(name, segmentCatalog)} selected={preferences.reciter === name} onClick={() => { updatePreferences({ reciter: name }); setReciterOpen(false); }} />)}</div></Sheet> : null}
    {fontOpen ? <Sheet onClose={() => setFontOpen(false)} className="settings-notice"><h1>Mushaf Layout and Font</h1>{(mushafScripts.length ? mushafScripts : [{ id: 'qpc-v1', name: 'Madani Mushaf (1405)', pages: 604, linesPerPage: 15 } as MushafScript]).map((script) => <RadioRow key={script.id} title={script.name} subtitle={`${script.pages} pages · ${script.linesPerPage} lines · Hafs ‘an ‘Asim`} selected={preferences.mushafScript === script.id} onClick={() => updatePreferences({ mushafScript: script.id })} />)}{mushafScripts.length <= 1 ? <p>The original page layout and Quran calligraphy are included. More Mushaf editions are not available yet.</p> : null}<button className="primary-action" type="button" onClick={() => setFontOpen(false)}>Done</button></Sheet> : null}
    {downloadsOpen ? <Sheet onClose={() => setDownloadsOpen(false)} className="settings-notice"><h1>Reciters</h1><DownloadList type="reciters" preferences={preferences} updatePreferences={updatePreferences} onReciter={(name) => updatePreferences({ reciter: name })} /></Sheet> : null}
  </main>;
}

function DemoDataControls() {
  const { sessions, ready, saveSession, removeSession } = useRecitationSessions();
  const [message, setMessage] = useState('');
  const loaded = sessions.filter((session) => isDemoSession(session.id));
  function load() {
    const saved = buildDemoSessions().filter((session) => saveSession(session)).length;
    setMessage(saved ? `Loaded ${saved} sample sessions. Open Home or Activity to see them.` : 'Sample sessions could not be saved on this device.');
  }
  function clear() {
    const removed = loaded.filter((session) => removeSession(session.id)).length;
    setMessage(`Removed ${removed} sample sessions. Your own practice was not touched.`);
  }
  return <div className="demo-data-controls"><button className="primary-action" type="button" disabled={!ready || loaded.length > 0} onClick={load}>Load sample sessions</button><button className="secondary-action" type="button" disabled={!ready || loaded.length === 0} onClick={clear}>Remove sample sessions</button>{message ? <p className="settings-service-note" role="status">{message}</p> : null}</div>;
}

export function StreakSheet({ onClose, manualSessions = [] }: { onClose: () => void; manualSessions?: ManualSession[] }) {
  const { sessions, storageError } = useRecitationSessions();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []);
  const stats = getProgressStats(sessions, manualSessions, now);
  const days = Array.from({ length: 7 }, (_, index) => { const day = new Date(now); day.setDate(day.getDate() - 6 + index); return day; });
  return <Sheet onClose={onClose} className="streak-sheet"><h1>Current Streak</h1><div className="saved-streak-totals"><div><b>{stats.currentStreak}</b><span>{stats.currentStreak === 1 ? 'day in a row' : 'days in a row'}</span></div><div><b>{stats.longestStreak}</b><span>longest streak</span></div></div><ol className="saved-streak-week">{days.map((day) => { const date = localDayKey(day); const active = stats.activeDays.includes(date); return <li key={date} className={active ? 'active' : ''} aria-label={`${day.toLocaleDateString()}: ${active ? 'practice recorded' : 'no practice recorded'}`}><span>{day.toLocaleDateString(undefined, { weekday: 'short' })}</span><b>{active ? <Check aria-hidden="true" size={18} /> : day.getDate()}</b></li>; })}</ol><p>Your streak follows consecutive practice days using this device’s local calendar. Recorded recitations and manually logged Quran sessions count. Sample tests do not.</p><p>A streak that reached yesterday stays current while you still have today to practice.</p>{storageError ? <p className="session-notice" role="alert">{storageError}</p> : null}</Sheet>;
}

export type ManualSessionDetails = { startVerse: string; endVerse: string; startedAt: string; memory: boolean };

function localDateTime() { const now = new Date(); const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000); return local.toISOString().slice(0, 16); }

function VersePicker({ value, label, onChange, onClose }: { value: string; label: string; onChange: (value: string) => void; onClose: () => void }) {
  const [chapterId, setChapterId] = useState(Number(value.split(':')[0]));
  const [verse, setVerse] = useState(Number(value.split(':')[1]));
  return <Sheet onClose={onClose} className="settings-notice verse-picker"><h1>{label}</h1><label className="stacked-field">Chapter<select value={chapterId} onChange={(event) => { setChapterId(Number(event.target.value)); setVerse(1); }}>{chapters.map((chapter) => <option value={chapter.id} key={chapter.id}>{chapter.id}. {chapter.transliteration}</option>)}</select></label><label className="stacked-field">Verse<select value={verse} onChange={(event) => setVerse(Number(event.target.value))}>{Array.from({ length: chapters[chapterId - 1].total_verses }, (_, index) => <option key={index + 1} value={index + 1}>{index + 1}</option>)}</select></label><button className="primary-action" type="button" onClick={() => { onChange(`${chapterId}:${verse}`); onClose(); }}>Select Verse</button></Sheet>;
}

export function AddSessionSheet({ onClose, onConfirm }: { onClose: () => void; onConfirm: (duration: number, details?: ManualSessionDetails) => void }) {
  const [duration, setDuration] = useState(0);
  const [memory, setMemory] = useState(false);
  const [startVerse, setStartVerse] = useState('1:1');
  const [endVerse, setEndVerse] = useState('1:1');
  const [startedAt, setStartedAt] = useState(localDateTime);
  const [latestTime] = useState(localDateTime);
  const [openedAt] = useState(() => Date.now());
  const [picker, setPicker] = useState<'start' | 'end' | null>(null);
  const [editTime, setEditTime] = useState(false);
  const referenceLabel = (value: string) => `${chapters[Number(value.split(':')[0]) - 1]?.transliteration} - ${value}`;
  const ordinal = (value: string) => Number(value.split(':')[0]) * 1000 + Number(value.split(':')[1]);
  const invalidRange = ordinal(endVerse) < ordinal(startVerse);
  const invalidTime = !startedAt || !Number.isFinite(new Date(startedAt).getTime()) || new Date(startedAt).getTime() > openedAt + 60000;
  const valid = duration > 0 && duration <= 1440 && !invalidRange && !invalidTime;
  return <><Sheet onClose={onClose} className="add-session-sheet"><h1>Add Session</h1><div className="manual-session-fields"><button type="button" className="session-field" onClick={() => setPicker('start')}><span>Starting Verse</span><b>{referenceLabel(startVerse)}</b><ChevronDown aria-hidden="true" size={20} /></button><button type="button" className="session-field" onClick={() => setPicker('end')}><span>Ending Verse</span><b>{referenceLabel(endVerse)}</b><ChevronDown aria-hidden="true" size={20} /></button><button type="button" className="session-field" onClick={() => setEditTime(!editTime)}><span>Starting Time</span><b>{startedAt ? new Date(startedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Select time'}</b><ChevronDown aria-hidden="true" size={20} /></button>{editTime ? <label className="session-time-editor"><span>Starting date and time</span><input aria-label="Starting date and time" type="datetime-local" max={latestTime} value={startedAt} onChange={(event) => setStartedAt(event.target.value)} /></label> : null}<label className="session-field duration-field"><span>Session Duration</span><input type="number" inputMode="numeric" min={0} max={1440} aria-label="Session duration in minutes" value={duration || ''} placeholder="00" onChange={(event) => setDuration(Math.max(0, Math.floor(Number(event.target.value))))} /><small>Min</small></label><button className={`memory-check ${memory ? 'selected' : ''}`} type="button" role="checkbox" aria-checked={memory} onClick={() => setMemory(!memory)}><span>Recited from memory</span><i>{memory ? <Check aria-hidden="true" size={16} /> : null}</i></button></div><h2>Quick Add</h2><div className="quick-duration">{[5, 10, 15, 30, 60].map((minutes) => <button className={duration === minutes ? 'active' : ''} type="button" aria-pressed={duration === minutes} key={minutes} onClick={() => setDuration(minutes)}>{minutes} min</button>)}</div>{invalidRange ? <p className="session-validation" role="alert">Choose an ending verse at or after the starting verse.</p> : null}{invalidTime ? <p className="session-validation" role="alert">Choose a valid starting time that is not in the future.</p> : null}{duration > 1440 ? <p className="session-validation" role="alert">A session can be up to 1,440 minutes.</p> : null}<button className="primary-action" type="button" disabled={!valid} onClick={() => { if (valid) onConfirm(duration, { startVerse, endVerse, startedAt, memory }); }}>Confirm Session</button></Sheet>{picker ? <VersePicker value={picker === 'start' ? startVerse : endVerse} label={picker === 'start' ? 'Starting Verse' : 'Ending Verse'} onChange={picker === 'start' ? setStartVerse : setEndVerse} onClose={() => setPicker(null)} /> : null}</>;
}
