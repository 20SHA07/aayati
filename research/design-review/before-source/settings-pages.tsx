'use client';

import { useState } from 'react';
import {
  Bell,
  BookOpen,
  Check,
  ChevronDown,
  ChevronRight,
  Cloud,
  Database,
  Download,
  EyeOff,
  Flame,
  Github,
  Headphones,
  Instagram,
  Languages,
  LogOut,
  Mail,
  MessageCircle,
  Mic2,
  Moon,
  Music2,
  Palette,
  Play,
  RefreshCcw,
  Share2,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
  Vibrate,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type { Preferences, SettingKey } from './app-model';
import { settingTitles } from './app-model';
import { RadioRow, SettingRow, Sheet, SubpageHeader, ToggleSettingRow } from './ui';

type PreferenceProps = { preferences: Preferences; updatePreferences: (patch: Partial<Preferences>) => void };

export function AccountPage({ onBack, onPremium }: { onBack: () => void; onPremium: () => void }) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  return (
    <main className="subpage account-page"><SubpageHeader title="Account" onBack={onBack} /><div className="subpage-scroll">
      <section className="account-profile"><span>MU</span><div><h1>Musa</h1><p>demo@hifz.app</p><small>Joined August 2026</small></div></section>
      <section className="account-card subscription-card"><div><span><Zap size={19} /></span><div><small>YOUR PLAN</small><b>Free trial · 7 days left</b></div></div><button type="button" onClick={onPremium}>View Premium</button><button type="button"><RefreshCcw size={14} /> Restore Purchase</button></section>
      <section className="account-card"><SettingRow icon={<UserRound size={18} />} title="Switch Account" /><SettingRow icon={<LogOut size={18} />} title="Log Out" /></section>
      <h2 className="settings-group-label">CONNECT</h2>
      <div className="social-grid"><button type="button"><Instagram size={19} /><span>Instagram</span></button><button type="button"><Play size={19} /><span>YouTube</span></button><button type="button"><Music2 size={19} /><span>TikTok</span></button><button type="button"><span className="social-x">𝕏</span><span>X</span></button><button type="button"><MessageCircle size={19} /><span>Discord</span></button><button type="button"><Github size={19} /><span>GitHub</span></button></div>
      <section className="account-card account-links"><SettingRow title="About Hifz" /><SettingRow title="Request a Feature" /><SettingRow title="Help Center" /><SettingRow title="Share Hifz" icon={<Share2 size={17} />} /><SettingRow title="Terms of Service" /><SettingRow title="Privacy Policy" /><SettingRow title="Switch to email login" icon={<Mail size={17} />} /><SettingRow title="Delete Account" icon={<Trash2 size={17} />} danger onClick={() => setConfirmDelete(true)} /></section>
      <p className="prototype-caption">Demo account only. No personal details from the supplied recording are stored or displayed.</p>
    </div>{confirmDelete ? <div className="inline-modal-backdrop"><section className="confirm-dialog"><span><Trash2 size={25} /></span><h2>Delete account?</h2><p>This prototype will not delete anything. Production deletion requires identity verification and a backend contract.</p><button type="button" onClick={() => setConfirmDelete(false)}>Not Now</button><button className="danger-button" type="button" onClick={() => setConfirmDelete(false)}>Continue Demo</button></section></div> : null}</main>
  );
}

const settingsSections: Array<{ title: string; rows: Array<{ key: SettingKey; icon: React.ReactNode }> }> = [
  { title: 'Experiences', rows: [{ key: 'recitation', icon: <Mic2 size={18} /> }, { key: 'listening', icon: <Headphones size={18} /> }] },
  { title: 'Quran Appearance', rows: [{ key: 'mushaf', icon: <BookOpen size={18} /> }, { key: 'hidden', icon: <EyeOff size={18} /> }, { key: 'marking', icon: <Palette size={18} /> }] },
  { title: 'Appearance', rows: [{ key: 'language', icon: <Languages size={18} /> }, { key: 'theme', icon: <Moon size={18} /> }] },
  { title: 'Notifications', rows: [{ key: 'reminders', icon: <Bell size={18} /> }] },
  { title: 'Sounds & Haptics', rows: [{ key: 'mistake-feedback', icon: <Volume2 size={18} /> }, { key: 'session-feedback', icon: <Vibrate size={18} /> }, { key: 'connection-feedback', icon: <Cloud size={18} /> }, { key: 'testing-feedback', icon: <Sparkles size={18} /> }] },
  { title: 'Downloads', rows: [{ key: 'reciters', icon: <Music2 size={18} /> }, { key: 'translations', icon: <Languages size={18} /> }, { key: 'tafsir', icon: <BookOpen size={18} /> }] },
  { title: 'Privacy', rows: [{ key: 'data-usage', icon: <Database size={18} /> }, { key: 'delete-audio', icon: <Trash2 size={18} /> }] },
];

export function SettingsHubPage({ onBack, onSetting }: { onBack: () => void; onSetting: (key: SettingKey) => void }) {
  return (
    <main className="subpage settings-hub"><SubpageHeader title="Settings" onBack={onBack} /><div className="subpage-scroll">
      <section className="tutorial-card"><span><Sparkles size={24} /></span><div><small>LEARN THE APP</small><h2>Get Started with Hifz</h2><p>Explore recitation, memorization, and Quran reader controls.</p></div><button type="button">VIEW TUTORIALS</button></section>
      {settingsSections.map((section) => <section className="settings-group" key={section.title}><h2>{section.title}</h2><div>{section.rows.map((row) => <SettingRow key={row.key} icon={row.icon} title={settingTitles[row.key]} onClick={() => onSetting(row.key)} danger={row.key === 'delete-audio'} />)}</div></section>)}
      <p className="build-label">Hifz prototype · video reconstruction</p>
    </div></main>
  );
}

function ExperienceCard({ mode }: { mode: 'Recitation' | 'Listening' }) {
  return <section className="experience-card"><span>{mode === 'Recitation' ? <Mic2 size={23} /> : <Headphones size={23} />}</span><div><small>SWITCH EXPERIENCES</small><b>{mode}</b><p>Change how you engage with the Quran from the reader controls.</p></div><ChevronRight size={18} /></section>;
}

function FeedbackSettings({ kind, preferences, updatePreferences }: { kind: 'mistake' | 'session' | 'connection' | 'testing' } & PreferenceProps) {
  const mapping = {
    mistake: { sound: preferences.mistakeSound, vibrate: preferences.mistakeVibrate, soundKey: 'mistakeSound' as const, vibrateKey: 'mistakeVibrate' as const, description: 'Feedback when a recitation mistake is detected.', effect: 'Bounce' },
    session: { sound: preferences.sessionSound, vibrate: preferences.sessionVibrate, soundKey: 'sessionSound' as const, vibrateKey: 'sessionVibrate' as const, description: 'Feedback when a recitation session starts or stops.', effect: null },
    connection: { sound: preferences.connectionSound, vibrate: preferences.connectionVibrate, soundKey: 'connectionSound' as const, vibrateKey: 'connectionVibrate' as const, description: 'Feedback when the network connection drops during recitation.', effect: null },
    testing: { sound: preferences.testingSound, vibrate: preferences.testingVibrate, soundKey: 'testingSound' as const, vibrateKey: 'testingVibrate' as const, description: 'Feedback when a new Spot Testing round starts.', effect: 'Hasbuk' },
  }[kind];
  return <><p className="detail-intro">{mapping.description}</p><section className="detail-card"><ToggleSettingRow title="Play Sound" value={mapping.sound} onChange={(value) => updatePreferences({ [mapping.soundKey]: value })} />{mapping.effect ? <button className="inline-choice" type="button"><span><b>Sound Effect</b><small>Choose the sound used for this event.</small></span><strong>{mapping.effect}<ChevronRight size={15} /></strong></button> : null}<ToggleSettingRow title="Vibrate" value={mapping.vibrate} onChange={(value) => updatePreferences({ [mapping.vibrateKey]: value })} /></section></>;
}

const reciters = ['Abdul Basit Abd us-Samad (Mujawwad)', 'Abdul Basit Abd us-Samad (Murattal)', 'Abdul-Rahman Al-Sudais', 'Abu Bakr Al-Shatri', 'Ahmad Alnufais', 'Khalifa Al-Tunaiji', 'Maher Al-Muaiqly', 'Mahmoud Husary (Muallim)', 'Mahmoud Husary (Mujawwad)', 'Mahmoud Husary (Murattal)', 'Mansour Al Salimi', 'Mishari Al-Afasy', 'Muhammad Siddiq Al Minshawy (Murattal)', 'Saad Ghamadi', 'Saud Al-Shuraim', 'Yasser Al-Dosari'];
const translations = ['Dr. Mustafa Khattab, The Clear Quran', 'Saheeh International', 'M. A. S. Abdel Haleem', 'The Noble Quran', 'Yusuf Ali'];
const tafsirArabic = ['تفسير ابن كثير', 'التفسير الميسر', 'تفسير الطبري', 'تفسير القرطبي', 'تفسير التحرير والتنوير', 'تفسير الوسيط', 'تفسير البغوي', 'تفسير السعدي', 'المختصر في تفسير القرآن الكريم'];

function DownloadList({ type }: { type: 'reciters' | 'translations' | 'tafsir' }) {
  const [downloaded, setDownloaded] = useState<Set<string>>(new Set(type === 'translations' ? [translations[0]] : []));
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set([type === 'tafsir' ? 'Arabic' : type === 'translations' ? 'English' : 'Available Downloads']));
  const groups = type === 'reciters' ? [{ name: 'Available Downloads', items: reciters }] : type === 'translations' ? [{ name: 'Downloaded', items: [translations[0]] }, { name: 'English', items: translations.slice(1) }, { name: 'Arabic', items: ['التفسير الميسر'] }, { name: 'French', items: ['Le Noble Coran'] }, { name: 'Urdu', items: ['Fateh Muhammad Jalandhari'] }] : [{ name: 'Arabic', items: tafsirArabic }, { name: 'English', items: ['Tafsir Ibn Kathir (Abridged)'] }, { name: 'Urdu', items: ['Tafsir Usmani'] }];
  function toggleDownload(item: string) { setDownloaded((current) => { const next = new Set(current); if (next.has(item)) next.delete(item); else next.add(item); return next; }); }
  return <div className="download-groups">{groups.map((group) => { const isOpen = openGroups.has(group.name); return <section key={group.name}><button className="download-group-title" type="button" onClick={() => setOpenGroups((current) => { const next = new Set(current); if (isOpen) next.delete(group.name); else next.add(group.name); return next; })}><span>{group.name}</span><ChevronDown className={isOpen ? 'rotated' : ''} size={17} /></button>{isOpen ? <div className="download-items">{group.items.map((item) => <button type="button" key={item} onClick={() => type === 'reciters' ? undefined : toggleDownload(item)}><span><b>{item}</b>{type !== 'reciters' ? <small>{group.name}</small> : null}</span>{type === 'reciters' ? <ChevronRight size={17} /> : downloaded.has(item) ? <i className="download-done"><Check size={13} /></i> : <i><Download size={14} /></i>}</button>)}</div> : null}</section>; })}</div>;
}

function MushafPreview() {
  return <div className="mushaf-preview"><header><span>سُورَةُ التِّينِ</span><small>التين</small></header><p dir="rtl">وَالتِّينِ وَالزَّيْتُونِ ۝ وَطُورِ سِينِينَ ۝ وَهَذَا الْبَلَدِ الْأَمِينِ ۝ لَقَدْ خَلَقْنَا الْإِنسَانَ فِي أَحْسَنِ تَقْوِيمٍ</p><footer>95 · AT-TIN</footer></div>;
}

export function SettingDetailPage({ settingKey, onBack, preferences, updatePreferences }: { settingKey: SettingKey; onBack: () => void } & PreferenceProps) {
  const languages = ['English', 'العربية', 'Français', 'Bahasa Melayu', 'Bahasa Indonesia', 'Русский', 'Türkçe', 'Español', 'Deutsch', 'Hausa', 'اردو', 'Português'];
  const speeds = [0.5, 0.75, 1, 1.25, 1.5, 1.75];
  const [deletedDemo, setDeletedDemo] = useState(false);
  let content: React.ReactNode;
  if (settingKey === 'recitation') content = <><ExperienceCard mode="Recitation" /><section className="detail-card"><ToggleSettingRow title="Detect Mistakes" description="Highlight possible word mistakes as you recite." value={preferences.detectMistakes} onChange={(value) => updatePreferences({ detectMistakes: value })} /><ToggleSettingRow title="Detect Tashkeel Mistakes" description="New: vowel-mark detection can still miss some mistakes." value={preferences.detectTashkeel} onChange={(value) => updatePreferences({ detectTashkeel: value })} /><ToggleSettingRow title="Don’t progress until fixed" description="Keep the current word active until corrected." value={preferences.blockProgress} onChange={(value) => updatePreferences({ blockProgress: value })} /><ToggleSettingRow title="Resumable Sessions" description="Continue an interrupted recitation session." value={preferences.resumableSessions} onChange={(value) => updatePreferences({ resumableSessions: value })} /></section></>;
  else if (settingKey === 'listening') content = <><ExperienceCard mode="Listening" /><section className="detail-card"><label className="select-field"><span><b>Reciter</b><small>Choose the recitation voice.</small></span><select value={preferences.reciter} onChange={(event) => updatePreferences({ reciter: event.target.value })}>{reciters.map((name) => <option key={name}>{name}</option>)}</select></label><button className="manage-downloads" type="button"><Download size={16} /> Manage Downloads</button></section><section className="detail-section"><h2>Playback Speed</h2><div className="speed-grid">{speeds.map((speed) => <button className={preferences.speed === speed ? 'active' : ''} type="button" key={speed} onClick={() => updatePreferences({ speed })}>{speed}×</button>)}</div></section></>;
  else if (settingKey === 'mushaf') content = <><section className="detail-card radio-card-list">{(['Book', 'Quran Text', 'Translation / Transliteration'] as const).map((item) => <RadioRow key={item} title={item} subtitle={item === 'Book' ? 'Madani Mushaf (1405)' : item === 'Quran Text' ? 'Resizable Quran Text' : 'Dr. Mustafa Khattab, The Clear Quran'} selected={preferences.readingLayout === item} onClick={() => updatePreferences({ readingLayout: item })} />)}<SettingRow title="Mushaf Layout and Font" detail="Choose the Mushaf edition and typeface." /></section><MushafPreview /></>;
  else if (settingKey === 'hidden') content = <><p className="detail-intro">Hide unrepeated words while memorizing, then reveal them as needed.</p><section className="detail-card"><ToggleSettingRow title="Hide Verses" description="Hide Quran words in the reader." value={preferences.hiddenVerses} onChange={(value) => updatePreferences({ hiddenVerses: value })} /><ToggleSettingRow title="Hide verse markers" description="Also hide the numbered ayah markers." value={preferences.hideMarkers} onChange={(value) => updatePreferences({ hideMarkers: value })} /></section></>;
  else if (settingKey === 'marking') content = <><section className="detail-card"><ToggleSettingRow title="Show Tajweed Colors" description="Color-code recitation rules. Tajweed grading is not available in this prototype." value={preferences.tajweedColors} onChange={(value) => updatePreferences({ tajweedColors: value })} /><ToggleSettingRow title="Highlight mistake history" description="Mark words previously flagged in recitation sessions." value={preferences.mistakeHistory} onChange={(value) => updatePreferences({ mistakeHistory: value })} /><ToggleSettingRow title="Color similar phrases" description="Show phrases that appear elsewhere in the Quran." value={preferences.similarPhrases} onChange={(value) => updatePreferences({ similarPhrases: value })} /></section></>;
  else if (settingKey === 'language') content = <section className="detail-card radio-card-list">{languages.map((language) => <RadioRow key={language} title={language} selected={preferences.language === language} onClick={() => updatePreferences({ language })} />)}</section>;
  else if (settingKey === 'theme') content = <section className="detail-card radio-card-list"><RadioRow title="Auto" subtitle="Match the device appearance." selected={preferences.theme === 'Auto'} onClick={() => updatePreferences({ theme: 'Auto' })} /><RadioRow title="Light" selected={preferences.theme === 'Light'} onClick={() => updatePreferences({ theme: 'Light' })} /><RadioRow title="Dark" selected={preferences.theme === 'Dark'} onClick={() => updatePreferences({ theme: 'Dark' })} /></section>;
  else if (settingKey === 'reminders') content = <section className="detail-card"><ToggleSettingRow title="Streak Reminder" description="Remind me before today’s Quran streak expires." value={preferences.streakReminder} onChange={(value) => updatePreferences({ streakReminder: value })} /></section>;
  else if (settingKey === 'mistake-feedback') content = <FeedbackSettings kind="mistake" preferences={preferences} updatePreferences={updatePreferences} />;
  else if (settingKey === 'session-feedback') content = <FeedbackSettings kind="session" preferences={preferences} updatePreferences={updatePreferences} />;
  else if (settingKey === 'connection-feedback') content = <FeedbackSettings kind="connection" preferences={preferences} updatePreferences={updatePreferences} />;
  else if (settingKey === 'testing-feedback') content = <FeedbackSettings kind="testing" preferences={preferences} updatePreferences={updatePreferences} />;
  else if (settingKey === 'reciters' || settingKey === 'translations' || settingKey === 'tafsir') content = <DownloadList type={settingKey} />;
  else if (settingKey === 'data-usage') content = <><p className="detail-intro privacy-safe-note"><ShieldCheck size={18} /> Prototype defaults keep both audio-sharing choices off.</p><section className="detail-card"><ToggleSettingRow title="Save Audio Data" description="Store audio in the cloud for playback, sharing, and mistake review. Turning this off is not retroactive." value={preferences.saveAudio} onChange={(value) => updatePreferences({ saveAudio: value })} /><ToggleSettingRow title="Allow AI Training" description="Allow audio and possible human review to improve recitation models." value={preferences.allowTraining} onChange={(value) => updatePreferences({ allowTraining: value })} /></section></>;
  else content = <section className="delete-audio-page">{deletedDemo ? <><span className="success-mark"><Check size={28} /></span><h2>Demo complete</h2><p>No audio was stored or deleted. A production build would verify the account before irreversible deletion.</p><button className="primary-action" type="button" onClick={onBack}>Done</button></> : <><span className="warning-mark"><Trash2 size={27} /></span><h2>Delete all audio data?</h2><p>This action is irreversible and would affect:</p><ul><li>Session History</li><li>Audio Playback</li><li>Audio Sharing</li><li>Mistake History</li></ul><button className="danger-solid" type="button" onClick={() => setDeletedDemo(true)}>Continue</button><button className="secondary-action" type="button" onClick={onBack}>Not Now</button></>}</section>;
  return <main className="subpage setting-detail"><SubpageHeader title={settingTitles[settingKey]} onBack={onBack} /><div className="subpage-scroll">{content}</div></main>;
}

const premiumRows = [['Hide Verses', true, true], ['Mistake Detection', false, true], ['Tashkeel Mistakes', false, true], ['Tajweed Mistakes', false, false], ['Verse Peeking', false, true], ['Mistake History', false, true], ['Mistake Frequency', false, true], ['Mistake Playback', false, true]] as const;

export function PremiumPage({ onClose, onSubscribe }: { onClose: () => void; onSubscribe: () => void }) {
  return <main className="premium-page"><section className="premium-hero"><button type="button" onClick={onClose} aria-label="Close"><X size={20} /></button><span className="premium-bolt"><Zap size={39} fill="currentColor" /></span><small>UPGRADE TO</small><h1>PREMIUM <Sparkles size={23} /></h1><h2>MEMORIZE MORE</h2></section><div className="premium-scroll"><div className="premium-feature-carousel"><article><Mic2 size={24} /><b>Detect Mistakes</b><p>Receive live word-level guidance while reciting.</p></article><article><EyeOff size={24} /><b>Hide Verses</b><p>Test memorization without leaving the Mushaf.</p></article><article><BarFeature /><b>Track Progress</b><p>Understand habits, sessions, and consistency.</p></article></div><section className="comparison-card"><header><span>FEATURE</span><b>FREE</b><b>PREMIUM</b></header>{premiumRows.map(([label, free, premium]) => <div key={label}><span>{label}</span><i>{free ? <Check size={14} /> : <X size={13} />}</i><i>{premium ? <Check size={14} /> : <X size={13} />}</i></div>)}</section><section className="premium-benefits"><h2>Everything you need to keep growing</h2>{['Advanced mistake detection', 'Tashkeel feedback', 'Verse peeking and history', 'Mistake frequency and playback', 'Unlimited personalized goals', 'Detailed activity insights'].map((item) => <p key={item}><Check size={15} />{item}</p>)}</section></div><button className="subscribe-button" type="button" onClick={onSubscribe}>SUBSCRIBE</button></main>;
}

function BarFeature() { return <span className="bar-feature"><i /><i /><i /></span>; }

export function StreakSheet({ onClose }: { onClose: () => void }) {
  return <Sheet onClose={onClose} className="streak-sheet"><div className="sheet-hero-icon"><Flame size={31} fill="currentColor" /></div><h1>Current Streak</h1><p>Your streak counts consecutive days spent reading or reciting the Quran.</p><section><h2>How your streak grows</h2><p><Check size={15} /> Silent reading and in-app recitation are tracked automatically.</p><p><Check size={15} /> Premium members can manually log sessions completed elsewhere.</p><p><Check size={15} /> Manual sessions also count toward your streak.</p></section><div className="streak-summary"><span><small>CURRENT</small><b>1 Day</b></span><span><small>LONGEST</small><b>1 Day</b></span></div></Sheet>;
}

export function AddSessionSheet({ onClose, onConfirm }: { onClose: () => void; onConfirm: (duration: number) => void }) {
  const [duration, setDuration] = useState(0);
  const [memory, setMemory] = useState(false);
  return <Sheet onClose={onClose} className="add-session-sheet"><h1>Add Session</h1><label className="select-field"><span><b>Starting Verse</b></span><select><option>Al-Fatihah · 1:1</option><option>Al-Baqarah · 2:1</option></select></label><label className="select-field"><span><b>Ending Verse</b></span><select><option>Al-Fatihah · 1:1</option><option>Al-Fatihah · 1:7</option></select></label><label className="select-field"><span><b>Starting Time</b></span><input type="datetime-local" defaultValue="2026-08-24T04:00" /></label><div className="duration-display"><small>SESSION DURATION</small><b>{String(duration).padStart(2, '0')} Min</b></div><button className={`memory-check ${memory ? 'selected' : ''}`} type="button" onClick={() => setMemory(!memory)}><i>{memory ? <Check size={12} /> : null}</i> Recited from memory</button><h2>QUICK ADD</h2><div className="quick-duration">{[5, 10, 15, 30, 60].map((minutes) => <button className={duration === minutes ? 'active' : ''} type="button" key={minutes} onClick={() => setDuration(minutes)}>{minutes} MIN</button>)}</div><button className="primary-action" type="button" disabled={duration === 0} onClick={() => onConfirm(duration)}>Confirm Session</button></Sheet>;
}
