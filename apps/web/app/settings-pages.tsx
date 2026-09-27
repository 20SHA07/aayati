'use client';

import { previewRecitationWarning } from './use-recitation-warning';

import { useEffect, useState, type ReactNode } from 'react';
import {
  Bell, BookOpen, Bug, Check, ChevronDown, ChevronRight, CircleHelp,
  Cloud, Copy, Database, Download, EyeOff, FileText, Github, Globe,
  Hand, Headphones, Highlighter, Info, Instagram, Languages, LockKeyhole,
  Mail, MessageCircle, MessageSquareWarning, Mic2, Music2, OctagonAlert, Palette,
  Pause, Play, Share2, Sparkles, Sun, Trash2, Vibrate, Volume2, Waves, X, Zap,
} from 'lucide-react';
import type { ManualSession, Preferences, SettingKey } from './app-model';
import { settingTitles } from './app-model';
import { chapters } from './data';
import previewPage from '../public/quran-pages-v1/597.json';
import previewTranslation from 'quran-json/dist/chapters/en/95.json';
import { BrandMark, RadioRow, SettingRow, Sheet, SubpageHeader, Toggle } from './ui';
import { getProgressStats, localDayKey } from './recitation-sessions';
import { useRecitationSessions } from './use-recitation-sessions';
import { isPracticeReciter, isPracticeSpeed, practiceReciters, practiceSpeeds } from './practice-tools';
import { fetchMushafManifest, type MushafScript } from './mushaf-scripts';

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
  return <div className="preference-row"><div className="preference-control">{icon ? <span className="preference-icon">{icon}</span> : null}<b>{title}</b>{info ? <button className="preference-info" type="button" onClick={info} aria-label={`About ${title}`}><Info size={21} /></button> : null}<Toggle value={value} onChange={onChange} label={title} /></div>{description ? <p>{description}</p> : null}</div>;
}

function SettingsSection({ title, description, children, className = '' }: { title: string; description?: string; children: ReactNode; className?: string }) {
  return <section className={`settings-detail-section ${className}`}><h2>{title}</h2><div className="detail-card">{children}</div>{description ? <p className="settings-explanation">{description}</p> : null}</section>;
}

export function AccountPage({ onBack, onPremium }: { onBack: () => void; onPremium: () => void }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [feature, setFeature] = useState(false);
  const [featureText, setFeatureText] = useState(() => readLocalChoice('hifz-feature-request-draft', ''));
  const [draftSaved, setDraftSaved] = useState(false);
  const [shareUrl, setShareUrl] = useState<string | null>(null);
  const unavailableAccount = (title: string) => setNotice({ title, body: 'You are using a local demo account. Account sign-in and account changes are not connected yet. Your saved goals and reading preferences remain on this device.' });
  const accountLinks = [
    { title: 'About Hifz', icon: <Info />, action: () => setNotice({ title: 'About Hifz', body: <><p>A personal space for reading, reviewing, and memorizing the Quran.</p><p>Read the Madani Mushaf, hide verses to practice, create goals, and keep track of your sessions.</p><p className="notice-muted">Preview edition · Your progress is saved on this device.</p></> }) },
    { title: 'Request a Feature', icon: <MessageSquareWarning />, action: () => { setDraftSaved(false); setFeature(true); } },
    { title: 'Help Center', icon: <CircleHelp />, action: () => setNotice({ title: 'Help Center', body: <><h2>Find a chapter</h2><p>Open the Quran reader and tap the menu. Choose a chapter, Juz, or saved bookmark.</p><h2>Practice memorization</h2><p>Tap the eye icon to hide verses, then reveal words as you practice. The microphone follows your recitation and saves matched-word progress on this device. Audio recordings are not stored.</p><h2>Set a goal</h2><p>Open Goals, choose Start a New Goal, and select the passage and schedule that work for you.</p></> }) },
    { title: 'Share Application', icon: <Share2 />, action: () => setShareUrl(window.location.origin) },
    { title: 'Terms of Service', icon: <ChevronRight />, action: () => setNotice({ title: 'Terms of Service', body: 'This is a personal preview of Hifz. Subscription purchases, cloud accounts, and external services are not enabled. Published service terms will be available when those services launch.' }) },
    { title: 'Privacy Policy', icon: <ChevronRight />, action: () => setNotice({ title: 'Privacy Policy', body: <><p>Your reading preferences, goals, and saved sessions are kept in this browser on this device.</p><p>This preview does not upload recitation audio or send it for AI training. You can review the audio choices under Settings → Data Usage.</p></> }) },
    { title: 'Switch to Email Login', icon: <Mail />, action: () => unavailableAccount('Switch to Email Login') },
    { title: 'Delete Account', icon: <Trash2 />, danger: true, action: () => setNotice({ title: 'Delete Account', body: 'There is no cloud account connected to this preview, so there is no account to delete. No data has been removed.' }) },
  ];
  const socials = [{ name: 'Instagram', icon: <Instagram /> }, { name: 'YouTube', icon: <Play fill="currentColor" /> }, { name: 'TikTok', icon: <Music2 /> }, { name: 'X', icon: <span className="social-x">𝕏</span> }, { name: 'Discord', icon: <MessageCircle fill="currentColor" /> }, { name: 'GitHub', icon: <Github fill="currentColor" /> }];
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
    <section className="account-profile"><span>M</span><div><h1>Musa</h1><p>demo@hifz.app</p></div></section>
    <dl className="account-facts"><div><dt>Joined</dt><dd>24/08/2026</dd></div><div><dt>Subscription Status</dt><dd>None</dd></div></dl>
    <button type="button" className="account-purchase" onClick={onPremium}>Features and subscriptions</button>
    <button type="button" className="restore-purchases" onClick={() => setNotice({ title: 'Restore Purchases', body: 'Purchases are not connected in this preview. No purchase history has been accessed and no subscription has been changed.' })}>Restore Purchases</button>
    <div className="account-actions"><button type="button" onClick={() => unavailableAccount('Switch Account')}>SWITCH ACCOUNT</button><button type="button" onClick={() => unavailableAccount('Log Out')}>LOG OUT</button></div>
    </div>
    <div className="account-information">
    <div className="social-grid">{socials.map((social) => <button type="button" key={social.name} aria-label={social.name} onClick={() => setNotice({ title: social.name, body: `An official Hifz ${social.name} account has not been linked yet.` })}>{social.icon}</button>)}</div>
    <section className="account-links">{accountLinks.map((link) => <button type="button" className={`account-link ${link.danger ? 'danger' : ''}`} key={link.title} onClick={link.action}><span>{link.title}</span>{link.icon}</button>)}</section>
    </div>
  </div>
    {notice ? <NoticeSheet notice={notice} onClose={() => setNotice(null)} /> : null}
    {feature ? <Sheet onClose={() => setFeature(false)} className="settings-notice"><h1>Request a Feature</h1><p>What would make your Quran practice better?</p><textarea aria-label="Feature suggestion" value={featureText} onChange={(event) => { setFeatureText(event.target.value); setDraftSaved(false); }} placeholder="Describe your suggestion…" rows={5} /><p className="notice-muted">Suggestions can be saved as a draft on this device. Sending is not available yet.</p>{draftSaved ? <p className="notice-saved" role="status"><Check size={17} /> Draft saved on this device</p> : null}<button type="button" className="primary-action" disabled={!featureText.trim()} onClick={saveDraft}>Save Draft</button></Sheet> : null}
    {shareUrl ? <Sheet onClose={() => setShareUrl(null)} className="settings-notice"><h1>Share Application</h1><p>This local address opens Hifz on this computer.</p><input className="share-url" readOnly aria-label="App address" value={shareUrl} onFocus={(event) => event.target.select()} /><button className="primary-action" type="button" onClick={copyLink}><Copy size={17} /> Copy Link</button></Sheet> : null}
  </main>;
}

const settingsSections: Array<{ title: string; rows: Array<{ key: SettingKey; icon: ReactNode }> }> = [
  { title: 'Experiences', rows: [{ key: 'recitation', icon: <Mic2 /> }, { key: 'listening', icon: <Play fill="currentColor" /> }] },
  { title: 'Quran Appearance', rows: [{ key: 'mushaf', icon: <BookOpen /> }, { key: 'hidden', icon: <EyeOff /> }, { key: 'marking', icon: <Highlighter fill="currentColor" /> }] },
  { title: 'Appearance', rows: [{ key: 'language', icon: <Globe /> }, { key: 'theme', icon: <Sun /> }] },
  { title: 'Notifications', rows: [{ key: 'reminders', icon: <Bell /> }] },
  { title: 'Sounds & Haptics', rows: [{ key: 'mistake-feedback', icon: <OctagonAlert /> }, { key: 'session-feedback', icon: <Mic2 /> }, { key: 'connection-feedback', icon: <Cloud /> }, { key: 'testing-feedback', icon: <Headphones /> }] },
  { title: 'Downloads', rows: [{ key: 'reciters', icon: <Headphones /> }, { key: 'translations', icon: <Languages /> }, { key: 'tafsir', icon: <BookOpen /> }] },
  { title: 'Privacy', rows: [{ key: 'data-usage', icon: <LockKeyhole /> }, { key: 'delete-audio', icon: <Trash2 /> }] },
];

function TutorialArt({ tutorial = false }: { tutorial?: boolean }) {
  return <div className={`tutorial-sculpture ${tutorial ? 'is-tutorial' : ''}`} aria-hidden="true">{tutorial ? <><i className="tutorial-tile"><Play fill="currentColor" /></i><i className="tutorial-mini-tile" /></> : <><i /><i /><i /><i /></>}<Sparkles /></div>;
}

export function SettingsHubPage({ onBack, onSetting, onReader }: { onBack: () => void; onSetting: (key: SettingKey) => void; onReader?: () => void }) {
  const [tutorial, setTutorial] = useState<'testing' | 'start' | null>(null);
  return <main className="subpage settings-hub"><SubpageHeader title="Settings" onBack={onBack} /><div className="subpage-scroll">
    <div className="settings-tutorials" aria-label="Learn Hifz"><article className="settings-tutorial testing"><TutorialArt /><h2>New Feature: Testing Mode</h2><p>Test yourself randomly and build confidence reciting from anywhere in the Quran.</p><button type="button" onClick={() => setTutorial('testing')}>TEST YOURSELF</button></article><article className="settings-tutorial started"><TutorialArt tutorial /><h2>Get Started with Hifz</h2><p>Start learning the app and how to best use it with our Tutorials and Guides.</p><button type="button" onClick={() => setTutorial('start')}>VIEW TUTORIALS</button></article></div>
    {settingsSections.map((section) => <section className="settings-group" key={section.title}><h2>{section.title}</h2><div>{section.rows.map((row) => <SettingRow key={row.key} icon={row.icon} title={settingTitles[row.key]} onClick={() => onSetting(row.key)} />)}</div></section>)}
  </div>{tutorial ? <Sheet onClose={() => setTutorial(null)} className="settings-notice"><h1>{tutorial === 'testing' ? 'Practice from anywhere' : 'Get Started with Hifz'}</h1>{tutorial === 'testing' ? <><p>Open any chapter in the Quran reader, hide its verses, and reveal the words when you need a hint.</p><p>Tap Listen and practise, choose a chapter and verse range, then tap Test me. Each verse is chosen once before a new round. Word feedback is available; pronunciation, Tashkeel, and Tajweed grading are not.</p></> : <ol className="tutorial-steps"><li><b>Open your Mushaf</b><span>Use the reader menu to choose a chapter or Juz.</span></li><li><b>Build a daily habit</b><span>Create a goal for reading, review, or memorization.</span></li><li><b>Practice with hidden verses</b><span>Tap the eye icon to hide the words. Use the word or verse hint buttons when you need help.</span></li><li><b>Save your progress</b><span>Add a bookmark or log a session to pick up where you left off.</span></li></ol>}{onReader ? <button className="primary-action" type="button" onClick={() => { setTutorial(null); onReader(); }}>Open Quran Reader</button> : <button className="primary-action" type="button" onClick={() => setTutorial(null)}>Done</button>}</Sheet> : null}</main>;
}

function ExperienceCard({ layout = false }: { layout?: boolean }) {
  return <section className="experience-card"><span>{layout ? <BookOpen size={38} /> : <Hand size={38} />}</span><div><b>{layout ? 'Switch Reading Layout' : 'Switch Experiences'}</b><p>{layout ? 'Tap the layout button in the Quran screen action bar to quickly switch between reading layouts.' : 'Tap the microphone to recite. Tap Listen and practise to play a reciter, repeat verses, or start a memory test.'}</p></div></section>;
}

function FeedbackSettings({ kind, preferences, updatePreferences }: { kind: 'mistake' | 'session' | 'connection' | 'testing' } & PreferenceProps) {
  const [effect, setEffect] = useState(() => readLocalChoice('hifz-mistake-effect', 'Bounce'));
  const [chooseEffect, setChooseEffect] = useState(false);
  if (kind !== 'mistake') return <SettingsSection title="Not available"><p className="settings-service-note">{kind === 'session' ? 'Session start and stop sounds and vibration are not available.' : kind === 'connection' ? 'Connection sounds and vibration are not available. Recitation recognition works offline after the voice pack is ready.' : 'Spot-test sounds and vibration are not available.'} Mistake Feedback has the sound and vibration controls that work during recitation.</p></SettingsSection>;
  return <>
    <SettingsSection title="Sound" description="Play a sound when a finished phrase provides enough evidence that a word needs repeating."><PreferenceRow icon={<Volume2 />} title="Play a sound" value={preferences.mistakeSound} onChange={(value) => updatePreferences({ mistakeSound: value })} /><button className="sound-effect-row" type="button" onClick={() => setChooseEffect(true)}><span>Sound effect</span><b>{effect}</b><ChevronRight size={19} /></button></SettingsSection>
    <SettingsSection title="Haptic" description="Vibrate when a word needs repeating, if your device supports vibration."><PreferenceRow icon={<Vibrate />} title="Vibrate my device" value={preferences.mistakeVibrate} onChange={(value) => { updatePreferences({ mistakeVibrate: value }); if (value && 'vibrate' in navigator) navigator.vibrate(60); }} /></SettingsSection>
    {chooseEffect ? <Sheet onClose={() => setChooseEffect(false)} className="settings-notice"><h1>Sound Effect</h1><p className="notice-muted">Select a sound and tap play to hear a preview.</p><div className="sound-choices">{['Bounce', 'Chime', 'Soft'].map((name) => <div key={name}><RadioRow title={name} selected={effect === name} onClick={() => { setEffect(name); try { localStorage.setItem('hifz-mistake-effect', name); } catch { /* Selection remains available for this visit. */ } }} /><button type="button" aria-label={`Preview ${name}`} onClick={() => previewRecitationWarning(name)}><Play size={18} /></button></div>)}</div><button className="primary-action" type="button" onClick={() => setChooseEffect(false)}>Done</button></Sheet> : null}
  </>;
}

const reciters = practiceReciters.map((reciter) => reciter.name);
const translations = ['Dr. Mustafa Khattab, The Clear Quran', 'Sayyid Abul Ala Maududi', 'Professor Shaykh Hasan Al-Fatih Qaribullah', 'Rowwad Translation Center', 'Sahih International', 'Muhammad Sarwar', 'Mufti Taqi Usmani', 'Maulana Wahiduddin Khan', 'Abdullah Yusuf Ali', 'Maarif-ul-Quran', 'A. J. Arberry', 'Abdul Majid Daryabadi', 'Muhammad Asad', 'Fadel Soliman, Bridges’ translation', 'Dr. Ghali', 'M. A. S. Abdel Haleem', 'Dr. Muhammad Taqi-ud-Din al-Hilali and Dr. Muhammad Muhsin Khan', 'Dr. T. B. Irving', 'Mohammed Marmaduke William Pickthall', 'Mohammad Habib Shakir', 'Dr. Waleed Bleyhesh Omary'];
const tafsirArabic = ['تفسير ابن كثير', 'التفسير الميسر', 'تفسير الطبري', 'تفسير القرطبي', 'تفسير التحرير والتنوير', 'التفسير الوسيط', 'تفسير البغوي', 'تفسير السعدي', 'المختصر في تفسير القرآن الكريم'];
const downloadLanguages = ['English', 'Bahasa Indonesia', 'Bahasa Melayu', 'বাংলা', 'اردو', 'Türkçe', 'فارسی', 'Hausa', 'Kiswahili', 'Français', 'پښتو', 'Русский', 'Español', 'हिन्दी', 'Uzbek', 'Dutch', 'Italiano', 'Deutsch', 'Somali', 'Afar', 'Amharic', 'অসমীয়া', 'Azərbaycan dili'];

function DownloadList({ type, onReciter }: { type: 'reciters' | 'translations' | 'tafsir'; onReciter?: (name: string) => void }) {
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set([type === 'tafsir' ? 'العربية' : 'English']));
  const [selected, setSelected] = useState<string | null>(null);
  const [selectedChapter, setSelectedChapter] = useState('1');
  const [notice, setNotice] = useState<Notice | null>(null);
  function requestDownload(name: string) { setNotice({ title: 'Download unavailable', body: `${name} is listed for browsing. Download files are not connected in this preview, so nothing has been downloaded.` }); }
  const groups = type === 'tafsir' ? ['العربية', 'English', 'Bahasa Indonesia', 'বাংলা', 'اردو', 'Türkçe', 'فارسی', 'Français', 'Русский', 'Español', 'Italiano', 'অসমীয়া'] : downloadLanguages;
  function itemsFor(language: string) {
    if (type === 'translations') return language === 'English' ? translations.filter((name) => name !== 'Sahih International') : [];
    return language === 'العربية' ? tafsirArabic : language === 'English' ? ['Tafsir Ibn Kathir (Abridged)'] : [];
  }
  return <div className={`download-browser ${type}`}>
    {type === 'translations' ? <><h2>Downloaded</h2><div className="download-items included-translation"><button type="button" onClick={() => setNotice({ title: 'Saheeh International', body: 'This English translation is included with Hifz. Select Translation / Transliteration in Mushaf Layout to read it alongside the Quran.' })}><span><b>Umm Muhammad, Saheeh International</b><small>English · Included with Hifz</small></span></button></div></> : null}
    <h2>{type === 'reciters' ? 'Available for listening' : 'Available Downloads'}</h2>{type === 'reciters' ? <p className="settings-service-note">These four voices can stream in Listen and practise. Listening needs internet; offline recording downloads are unavailable.</p> : null}
    {type === 'reciters' ? <div className="download-items reciter-items">{reciters.map((name) => <button type="button" key={name} onClick={() => setSelected(name)}><span>{name}</span><ChevronRight size={18} /></button>)}</div> : <div className="download-groups">{groups.map((language) => {
      const isOpen = openGroups.has(language); const items = itemsFor(language);
      return <section key={language}><button className="download-group-title" type="button" aria-expanded={isOpen} onClick={() => setOpenGroups((current) => { const next = new Set(current); if (isOpen) next.delete(language); else next.add(language); return next; })}><span>{language}</span><ChevronDown className={isOpen ? 'rotated' : ''} size={18} /></button>{isOpen ? items.length ? <div className="download-items">{items.map((item) => <button type="button" key={item} onClick={() => requestDownload(item)}><span><b dir="auto">{item}</b><small>{language}</small></span><i><Download size={15} /></i></button>)}</div> : <p className="empty-downloads">This language’s download catalog is not connected yet.</p> : null}</section>;
    })}</div>}
    {selected ? <Sheet onClose={() => setSelected(null)} className="settings-notice"><h1>{selected}</h1><p>Choose a chapter to manage its recitation.</p><label className="stacked-field">Chapter<select value={selectedChapter} onChange={(event) => setSelectedChapter(event.target.value)}>{chapters.map((chapter) => <option key={chapter.id} value={chapter.id}>{chapter.id}. {chapter.transliteration}</option>)}</select></label><p className="notice-muted">Offline audio downloads are not connected yet.</p>{onReciter ? <button className="secondary-action" type="button" onClick={() => { onReciter(selected); setSelected(null); }}>Use This Reciter</button> : null}<button className="primary-action" type="button" onClick={() => requestDownload(`${selected} · ${chapters[Number(selectedChapter) - 1]?.transliteration}`)}><Download size={17} /> Download Chapter</button></Sheet> : null}
    {notice ? <NoticeSheet notice={notice} onClose={() => setNotice(null)} /> : null}
  </div>;
}

function PreviewOrnament() {
  return <svg className="preview-ornament" viewBox="0 0 60 27" fill="none" stroke="currentColor" strokeWidth="1.2" aria-hidden="true"><path d="M2 2h56v23H2zM4 4c10 0 3 10 13 10S22 4 31 4s8 10 17 10 4-10 8-10M4 23c10 0 3-10 13-10s5 10 14 10 8-10 17-10 4 10 8 10" /><path d="M7 7c12 0 2 13 12 13S22 7 31 7s9 13 17 13 0-13 7-13M6 20c13-4 4-10 13-10s4 10 12 10 6-10 16-10 3 10 8 10M16 3c-7 5-7 16 0 21M45 3c7 5 7 16 0 21" /><path d="m30 3 5 10-5 11-5-11z" /></svg>;
}

function MushafPreview({ layout }: { layout: Preferences['readingLayout'] }) {
  if (layout !== 'Book') return <div className={`mushaf-preview adaptive-preview ${layout === 'Quran Text' ? 'text-preview' : ''}`} dir="rtl"><h3>سُورَةُ التِّينِ</h3>{previewTranslation.verses.slice(0, 4).map((verse) => <div key={verse.id}><p>{verse.text} <span>﴿{verse.id}﴾</span></p>{layout === 'Translation / Transliteration' ? <p className="translation-preview-copy" dir="ltr">{verse.translation}</p> : null}</div>)}</div>;
  return <div className="mushaf-preview book-preview" dir="rtl" aria-label="Madani Mushaf preview, page 597">{Array.from({ length: 15 }, (_, index) => index + 1).map((line) => {
    const special = previewPage.specialLines.find((entry) => entry.lineNumber === line);
    if (special?.kind === 'surah-header') return <div className="preview-surah" key={line}><PreviewOrnament /><b>سُورَةُ {chapters[special.chapterId - 1].name}</b><PreviewOrnament /></div>;
    if (special?.kind === 'basmala') return <div className="preview-basmala" key={line} role="img" aria-label="بسم الله الرحمن الرحيم" />;
    return <div className="preview-qcf-line" key={line}>{previewPage.words.filter((word) => word.lineNumber === line).map((word) => <span key={word.id} aria-label={word.text}>{word.code}</span>)}</div>;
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
  useEffect(() => { let active = true; void fetchMushafManifest().then((manifest) => { if (active) setMushafScripts(manifest.scripts); }); return () => { active = false; }; }, []);
  let content: ReactNode;
  if (settingKey === 'recitation') content = <><ExperienceCard /><SettingsSection title="Starting place"><PreferenceRow icon={<Mic2 />} title="Find my starting place" description="At the start of a new session, recite a clear phrase from anywhere in the Quran. The app finds that place once, then follows your reading. Common phrases need a few more words." value={preferences.autoFindStart} onChange={(value) => updatePreferences({ autoFindStart: value })} /><p className="settings-service-note">Turn this off to start from the verse you choose. Paused sessions with saved words, chosen practice ranges, and review retries keep their place.</p></SettingsSection><SettingsSection title="Word Following"><PreferenceRow icon={<OctagonAlert />} title="Highlight words to review" description="Mark words the recognizer may have missed. These are suggestions to revisit, not a pronunciation score." value={preferences.detectMistakes} onChange={(value) => updatePreferences({ detectMistakes: value })} /><PreferenceRow icon={<Pause />} title="Pause the microphone at a mistake" description="Stop listening when a finished phrase provides enough evidence of a missed, different, or extra word. Tap the microphone to retry." value={preferences.pauseOnMistake} onChange={(value) => updatePreferences({ pauseOnMistake: value })} /><PreferenceRow icon={<Check />} title="Show corrected words in green" description="A short green glow shows when the word has been heard again." value={preferences.correctedHighlight} onChange={(value) => updatePreferences({ correctedHighlight: value })} /><p className="settings-service-note">Word following waits at an unresolved word. Repeat it when prompted. Mistake Feedback controls the sound and vibration used when a finished phrase provides enough evidence for a review suggestion.</p></SettingsSection><SettingsSection title="Sessions"><PreferenceRow icon={<Pause fill="currentColor" />} title="Resume word following" description="Continue the current session when restarting the microphone. Saved sessions can also be resumed from Activity after you reopen the app." value={preferences.resumableSessions} onChange={(value) => updatePreferences({ resumableSessions: value })} /></SettingsSection><SettingsSection title="Troubleshooting"><PreferenceRow icon={<Bug />} title="Record a diagnostic log" description="Keep this session's microphone audio and recognition details in memory so you can save them as files after stopping. Nothing is uploaded, and the recording is discarded when you leave the reader or start another session." value={preferences.voiceDiagnostics} onChange={(value) => updatePreferences({ voiceDiagnostics: value })} /><PreferenceRow icon={<Waves />} title="Raw microphone" description="Turn off the browser's echo cancellation, noise suppression and automatic gain. Try this if words are missed while reciting." value={preferences.rawMicrophone} onChange={(value) => updatePreferences({ rawMicrophone: value })} /><p className="settings-service-note">Changes apply the next time you start reciting.</p></SettingsSection><p className="settings-service-note">Download or manage the offline voice pack from the microphone in the Quran reader. Recognition runs on your device. Tajweed, Tashkeel, and pronunciation grading are not provided by word following.</p></>;
  else if (settingKey === 'listening') content = <><ExperienceCard /><SettingsSection title="Reciter" className="reciter-section"><button className="reciter-select" type="button" onClick={() => setReciterOpen(true)}><span>{preferences.reciter}{!isPracticeReciter(preferences.reciter) ? ' — unavailable' : ''}</span><ChevronDown size={22} /></button><button className="manage-downloads" type="button" onClick={() => onSetting ? onSetting('reciters') : setDownloadsOpen(true)}><span>Available reciters</span><Download size={22} /></button></SettingsSection><SettingsSection title="Play speed">{!isPracticeSpeed(preferences.speed) ? <p className="settings-service-note" role="status">Your saved speed, {preferences.speed}×, is unavailable. Choose a speed below before listening.</p> : null}<div className="speed-grid">{practiceSpeeds.map((speed) => <button className={preferences.speed === speed ? 'active' : ''} type="button" aria-pressed={preferences.speed === speed} key={speed} onClick={() => updatePreferences({ speed })}>{speed}x</button>)}</div></SettingsSection></>;
  else if (settingKey === 'mushaf') content = <><ExperienceCard layout /><section className="settings-detail-section"><h2>Select Reading Layout</h2><div className="reading-layout-options" role="radiogroup" aria-label="Reading layout">{(['Book', 'Quran Text', 'Translation / Transliteration'] as const).map((item) => <button className={`reading-layout-option ${preferences.readingLayout === item ? 'selected' : ''}`} key={item} type="button" role="radio" aria-checked={preferences.readingLayout === item} onClick={() => updatePreferences({ readingLayout: item })}>{item === 'Book' ? <BookOpen /> : item === 'Quran Text' ? <FileText /> : <Languages />}<span className="layout-option-copy"><b>{item}</b><small>{item === 'Book' ? 'Madani Mushaf (1405)' : item === 'Quran Text' ? 'Resizable Quran Text' : 'Saheeh International · English'}</small></span><i className="layout-radio" /></button>)}</div></section><SettingsSection title="Script" description="The mushaf edition used for page layout and calligraphy."><div className="standalone-radio-list" role="radiogroup" aria-label="Mushaf script">{(mushafScripts.length ? mushafScripts : [{ id: 'qpc-v1', name: 'Madani (Uthman Taha 1405H) — QPC V1', pages: 604, linesPerPage: 15 } as MushafScript]).map((script) => <RadioRow key={script.id} title={script.name} subtitle={`${script.pages} pages · ${script.linesPerPage} lines${script.edition ? ` · ${script.edition}` : ''}`} selected={preferences.mushafScript === script.id} onClick={() => updatePreferences({ mushafScript: script.id })} />)}</div></SettingsSection><button className="mushaf-font-choice" type="button" onClick={() => setFontOpen(true)}><span><b>MUSHAF LAYOUT AND FONT</b><small>Choose the different Mushaf you wish to use.</small></span><ChevronRight size={23} /></button><section className="settings-detail-section preview-section"><h2>Preview</h2><MushafPreview layout={preferences.readingLayout} /></section></>;
  else if (settingKey === 'hidden') content = <SettingsSection title="Ayah Adjustments" description="Hide the words that you haven't recited yet, to practice your memorization."><PreferenceRow icon={<EyeOff />} title="Hide Verses" value={preferences.hiddenVerses} onChange={(value) => updatePreferences({ hiddenVerses: value })} /><PreferenceRow icon={<EyeOff />} title="Hide verse markers" value={preferences.hideMarkers} onChange={(value) => updatePreferences({ hideMarkers: value })} /></SettingsSection>;
  else if (settingKey === 'marking') content = <><SettingsSection title="Tajweed Colors" description="Colour the recitation rules in the Arabic text."><PreferenceRow icon={<Palette />} title="Show Tajweed colors" value={preferences.tajweedColors} onChange={(value) => updatePreferences({ tajweedColors: value })} /><p className="settings-service-note">Tajweed colours show in the Quran Text and Translation layouts, not in the Book layout’s calligraphy. Word feedback does not grade Tajweed or pronunciation.</p></SettingsSection><SettingsSection title="Mistakes" description="Highlight words from your saved review history. False alarms you dismissed are excluded."><PreferenceRow icon={<Highlighter fill="currentColor" />} title="Highlight mistake history" value={preferences.mistakeHistory} onChange={(value) => updatePreferences({ mistakeHistory: value })} /></SettingsSection><SettingsSection title="Similar Phrases" description="Find other verses that share three or more Arabic words with the verse you are reading."><PreferenceRow icon={<Copy />} title="Show similar phrases" value={preferences.similarPhrases} onChange={(value) => updatePreferences({ similarPhrases: value })} /></SettingsSection></>;
  else if (settingKey === 'language') content = <div className="standalone-radio-list" role="radiogroup" aria-label="Language">{languages.map((language) => <RadioRow key={language} title={language} selected={preferences.language === language} onClick={() => updatePreferences({ language })} />)}{preferences.language !== 'English' ? <p className="settings-service-note">Your language preference is saved. Interface translations are not available yet.</p> : null}</div>;
  else if (settingKey === 'theme') content = <div className="standalone-radio-list" role="radiogroup" aria-label="Theme">{(['Auto', 'Light', 'Dark'] as const).map((theme) => <RadioRow key={theme} title={theme === 'Auto' ? 'Auto (Light/Dark)' : theme} selected={preferences.theme === theme} onClick={() => updatePreferences({ theme })} />)}</div>;
  else if (settingKey === 'reminders') content = <><SettingsSection title="Streak"><PreferenceRow icon={<Bell />} title="Streak Reminder" value={preferences.streakReminder} onChange={(value) => updatePreferences({ streakReminder: value })} /></SettingsSection>{preferences.streakReminder ? <SettingsSection title="Reminder time" description="Your preferred time is saved here. Browser notifications are not connected yet."><label className="reminder-time"><span>Every day at</span><input type="time" aria-label="Reminder time" value={reminderTime} onChange={(event) => { setReminderTime(event.target.value); try { localStorage.setItem('hifz-reminder-time', event.target.value); } catch { /* Preference stays selected for this visit. */ } }} /></label></SettingsSection> : null}</>;
  else if (settingKey === 'mistake-feedback' || settingKey === 'session-feedback' || settingKey === 'connection-feedback' || settingKey === 'testing-feedback') content = <FeedbackSettings key={settingKey} kind={settingKey === 'mistake-feedback' ? 'mistake' : settingKey === 'session-feedback' ? 'session' : settingKey === 'connection-feedback' ? 'connection' : 'testing'} preferences={preferences} updatePreferences={updatePreferences} />;
  else if (settingKey === 'reciters' || settingKey === 'translations' || settingKey === 'tafsir') content = <DownloadList key={settingKey} type={settingKey} onReciter={(name) => updatePreferences({ reciter: name })} />;
  else if (settingKey === 'data-usage') content = <><SettingsSection title="On-device recognition" description="Your microphone audio is processed in memory on this device. It is not uploaded, saved as a recording, or used for training."><p className="settings-service-note">The microphone runs only after you start reciting. It stops when you stop, leave the reader, or put the app in the background.</p></SettingsSection><SettingsSection title="Saved sessions" description="Matched words, practice time, your stopping place, and review suggestions are saved on this device. They survive reopening the app, but clearing site data removes them."><p className="settings-service-note">Open Activity to resume or remove a saved session. Sample engine tests are labelled and excluded from your progress and goals.</p></SettingsSection><SettingsSection title="Downloaded voice pack" description="The recognition model is stored in this browser so it can work without an internet connection."><p className="settings-service-note">Manage or remove it from the voice controls in the Quran reader. Your browser may remove downloaded data if storage runs low; the app will let you download it again.</p></SettingsSection></>;
  else content = <section className="delete-audio-page"><div className="audio-data-illustration" aria-hidden="true"><Database size={58} /><i /><i /><i /></div><h2>No microphone recordings are saved</h2><p>Your audio is used in memory while you recite. There are no saved microphone recordings to play or delete.</p><p>To remove saved word progress or review suggestions, open Activity and remove the relevant session. Manage the downloaded recognition voice pack from the microphone controls in the Quran reader.</p><button className="primary-action" type="button" onClick={onBack}>Back to Settings</button></section>;
  return <main className={`subpage setting-detail setting-${settingKey}`}><SubpageHeader title={settingTitles[settingKey]} onBack={onBack} /><div className="subpage-scroll">{content}</div>
    {notice ? <NoticeSheet notice={notice} onClose={() => setNotice(null)} /> : null}
    {reciterOpen ? <Sheet onClose={() => setReciterOpen(false)} className="settings-notice reciter-choice-sheet"><h1>Select Reciter</h1><p>These four voices are available for online listening.</p>{!isPracticeReciter(preferences.reciter) ? <p className="settings-service-note" role="status">Your saved voice, {preferences.reciter}, is unavailable. Choose a voice below before listening.</p> : null}<div className="standalone-radio-list" role="radiogroup" aria-label="Reciter">{reciters.map((name) => <RadioRow key={name} title={name} selected={preferences.reciter === name} onClick={() => { updatePreferences({ reciter: name }); setReciterOpen(false); }} />)}</div></Sheet> : null}
    {fontOpen ? <Sheet onClose={() => setFontOpen(false)} className="settings-notice"><h1>Mushaf Layout and Font</h1>{(mushafScripts.length ? mushafScripts : [{ id: 'qpc-v1', name: 'Madani Mushaf (1405)', pages: 604, linesPerPage: 15 } as MushafScript]).map((script) => <RadioRow key={script.id} title={script.name} subtitle={`${script.pages} pages · ${script.linesPerPage} lines · Hafs ‘an ‘Asim`} selected={preferences.mushafScript === script.id} onClick={() => updatePreferences({ mushafScript: script.id })} />)}{mushafScripts.length <= 1 ? <p>The original page layout and Quran calligraphy are included. More Mushaf editions are not available yet.</p> : null}<button className="primary-action" type="button" onClick={() => setFontOpen(false)}>Done</button></Sheet> : null}
    {downloadsOpen ? <Sheet onClose={() => setDownloadsOpen(false)} className="settings-notice"><h1>Reciters</h1><DownloadList type="reciters" onReciter={(name) => updatePreferences({ reciter: name })} /></Sheet> : null}
  </main>;
}

const currentFeatureRows = [
  ['Hidden words and hints', true], ['Word review suggestions', true],
  ['Saved review history', true], ['Listen and repeat', true], ['Random verse tests', true],
  ['Tashkeel and Tajweed grading', false], ['Microphone recording playback', false],
] as const;

export function PremiumPage({ onClose, onSubscribe }: { onClose: () => void; onSubscribe: () => void }) {
  const [fullList, setFullList] = useState(false);
  return <main className="premium-page">
    <section className="premium-hero"><button type="button" onClick={onClose} aria-label="Close features"><X size={23} /></button><BrandMark /><div className="premium-thunder" aria-hidden="true"><Zap fill="currentColor" strokeWidth={0.8} /></div><h1>YOUR PRACTICE<br />FEATURES</h1><h2>ON THIS DEVICE</h2></section>
    <div className="premium-scroll">
      <p className="premium-trial-copy">These features are included in this local preview. There is no paid plan or trial countdown. Tashkeel, Tajweed grading, and microphone recording playback are not available.</p>
      <div className="premium-feature-carousel">
        <article><h2>Word review</h2><p>Review words the recognizer may have missed, changed, or added. Recognition can make mistakes; repeat the word or dismiss a false alarm.</p><div className="premium-phone-art"><div><Mic2 size={19} /><span>Recitation review</span></div><p dir="rtl">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</p><div className="premium-mini-feedback"><span>Review your recitation</span><i /><i /><i /></div></div></article>
        <article><h2>Your practice plan</h2><p>Create goals for a passage and schedule. Listen to a reciter, repeat a small range, and try a random verse from memory.</p><div className="premium-plan-art">{['Al-Mulk', 'Ar-Rahman', 'Al-Waqi’ah', 'Yasin'].map((name, index) => <div key={name}><span>{name}</span><i style={{ width: `${85 - index * 17}%` }} /></div>)}</div></article>
      </div>
      <section className="comparison-card"><header><span>Current<br />features</span><b>NOW</b><b>NOT YET</b></header><h2>Practice</h2>{currentFeatureRows.map(([label, available]) => <div key={label}><span>{label}</span><i className={available ? 'included' : ''} aria-label={available ? 'Available' : 'Unavailable'}>{available ? <Check size={17} strokeWidth={3} /> : null}</i><i className={!available ? 'included' : ''} aria-label={!available ? 'Not available yet' : 'Available now'}>{!available ? <Check size={17} strokeWidth={3} /> : null}</i></div>)}<button className="full-premium-list" type="button" onClick={() => setFullList(true)}>About these features</button></section>
    </div>
    <div className="premium-subscribe-footer"><button className="subscribe-button" type="button" onClick={onSubscribe}>About subscriptions</button></div>
    {fullList ? <Sheet onClose={() => setFullList(false)} className="settings-notice"><h1>Practice features</h1><div className="premium-benefits">{['Local word following and review suggestions', 'Hidden words, hints, and random verse tests', 'Saved review history and progress downloads', 'Choose a reciter and repeat a verse range', 'Personal goals and manual session tracking'].map((item) => <p key={item}><Check size={18} />{item}</p>)}</div><p className="notice-muted">Progress is saved in this browser. Recognition does not grade Tashkeel, Tajweed, or pronunciation. Microphone audio is not saved for playback. Subscriptions are unavailable.</p><button type="button" className="primary-action" onClick={() => setFullList(false)}>Done</button></Sheet> : null}
  </main>;
}

export function StreakSheet({ onClose, manualSessions = [] }: { onClose: () => void; manualSessions?: ManualSession[] }) {
  const { sessions, storageError } = useRecitationSessions();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => { const timer = window.setInterval(() => setNow(new Date()), 60_000); return () => window.clearInterval(timer); }, []);
  const stats = getProgressStats(sessions, manualSessions, now);
  const days = Array.from({ length: 7 }, (_, index) => { const day = new Date(now); day.setDate(day.getDate() - 6 + index); return day; });
  return <Sheet onClose={onClose} className="streak-sheet"><h1>Current Streak</h1><div className="saved-streak-totals"><div><b>{stats.currentStreak}</b><span>{stats.currentStreak === 1 ? 'day in a row' : 'days in a row'}</span></div><div><b>{stats.longestStreak}</b><span>longest streak</span></div></div><ol className="saved-streak-week">{days.map((day) => { const date = localDayKey(day); const active = stats.activeDays.includes(date); return <li key={date} className={active ? 'active' : ''} aria-label={`${day.toLocaleDateString()}: ${active ? 'practice recorded' : 'no practice recorded'}`}><span>{day.toLocaleDateString(undefined, { weekday: 'short' })}</span><b>{active ? <Check size={18} /> : day.getDate()}</b></li>; })}</ol><p>Your streak follows consecutive practice days using this device’s local calendar. Recorded recitations and manually logged Quran sessions count. Sample tests do not.</p><p>A streak that reached yesterday stays current while you still have today to practice.</p>{storageError ? <p className="session-notice" role="alert">{storageError}</p> : null}</Sheet>;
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
  return <><Sheet onClose={onClose} className="add-session-sheet"><h1>Add Session</h1><div className="manual-session-fields"><button type="button" className="session-field" onClick={() => setPicker('start')}><span>Starting Verse</span><b>{referenceLabel(startVerse)}</b><ChevronDown size={20} /></button><button type="button" className="session-field" onClick={() => setPicker('end')}><span>Ending Verse</span><b>{referenceLabel(endVerse)}</b><ChevronDown size={20} /></button><button type="button" className="session-field" onClick={() => setEditTime(!editTime)}><span>Starting Time</span><b>{startedAt ? new Date(startedAt).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Select time'}</b><ChevronDown size={20} /></button>{editTime ? <label className="session-time-editor"><span>Starting date and time</span><input aria-label="Starting date and time" type="datetime-local" max={latestTime} value={startedAt} onChange={(event) => setStartedAt(event.target.value)} /></label> : null}<label className="session-field duration-field"><span>Session Duration</span><input type="number" inputMode="numeric" min={0} max={1440} aria-label="Session duration in minutes" value={duration || ''} placeholder="00" onChange={(event) => setDuration(Math.max(0, Math.floor(Number(event.target.value))))} /><small>Min</small></label><button className={`memory-check ${memory ? 'selected' : ''}`} type="button" role="checkbox" aria-checked={memory} onClick={() => setMemory(!memory)}><span>Recited from memory</span><i>{memory ? <Check size={16} /> : null}</i></button></div><h2>Quick Add</h2><div className="quick-duration">{[5, 10, 15, 30, 60].map((minutes) => <button className={duration === minutes ? 'active' : ''} type="button" aria-pressed={duration === minutes} key={minutes} onClick={() => setDuration(minutes)}>{minutes} MIN</button>)}</div>{invalidRange ? <p className="session-validation" role="alert">Choose an ending verse at or after the starting verse.</p> : null}{invalidTime ? <p className="session-validation" role="alert">Choose a valid starting time that is not in the future.</p> : null}{duration > 1440 ? <p className="session-validation" role="alert">A session can be up to 1,440 minutes.</p> : null}<button className="primary-action" type="button" disabled={!valid} onClick={() => { if (valid) onConfirm(duration, { startVerse, endVerse, startedAt, memory }); }}>Confirm Session</button></Sheet>{picker ? <VersePicker value={picker === 'start' ? startVerse : endVerse} label={picker === 'start' ? 'Starting Verse' : 'Ending Verse'} onChange={picker === 'start' ? setStartVerse : setEndVerse} onClose={() => setPicker(null)} /> : null}</>;
}
