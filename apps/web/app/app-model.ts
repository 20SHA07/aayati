export type HomeTab = 'Home' | 'Plan' | 'Memorize' | 'Activity';

export type SettingKey =
  | 'recitation'
  | 'listening'
  | 'mushaf'
  | 'hidden'
  | 'marking'
  | 'language'
  | 'theme'
  | 'reminders'
  | 'mistake-feedback'
  | 'session-feedback'
  | 'connection-feedback'
  | 'testing-feedback'
  | 'reciters'
  | 'translations'
  | 'tafsir'
  | 'data-usage'
  | 'delete-audio';

export type Page =
  | { kind: 'home' }
  | { kind: 'new-goal' }
  | { kind: 'goal-editor'; intent: 'memorize' | 'review'; origin: 'custom' | 'memorization' | 'review' }
  | { kind: 'memorization-detail' }
  | { kind: 'session-detail'; sessionId: string }
  | { kind: 'review' }
  | { kind: 'account' }
  | { kind: 'settings' }
  | { kind: 'setting'; key: SettingKey }
  | { kind: 'reader'; chapterId?: number; verseId?: number; resumeSessionId?: string; reviewWordKey?: string; initialPracticeOpen?: boolean; recitePrompt?: boolean };

export type ManualSession = {
  id: string;
  duration: number;
  startVerse: string;
  endVerse: string;
  startedAt: string;
  memory: boolean;
};

export type Overlay = null | 'streak' | 'add-session';

export type Preferences = {
  autoFindStart: boolean;
  detectMistakes: boolean;
  detectTashkeel: boolean;
  /** Opt-in prototype: two extra on-device models compare the audio itself with each one-vowel change. */
  vowelCheck: boolean;
  resumableSessions: boolean;
  hiddenVerses: boolean;
  hideMarkers: boolean;
  tajweedColors: boolean;
  mistakeHistory: boolean;
  similarPhrases: boolean;
  streakReminder: boolean;
  mistakeSound: boolean;
  mistakeVibrate: boolean;
  pauseOnMistake: boolean;
  followPastMistakes: boolean;
  /** Bumped when the mistake defaults change, so settings saved under older defaults are moved once. */
  mistakeModeVersion: number;
  correctedHighlight: boolean;
  sessionSound: boolean;
  sessionVibrate: boolean;
  connectionSound: boolean;
  connectionVibrate: boolean;
  testingSound: boolean;
  testingVibrate: boolean;
  saveAudio: boolean;
  allowTraining: boolean;
  voiceDiagnostics: boolean;
  /** Opt-in engine that tracks the known text word by word instead of transcribing phrases. */
  followEngine: boolean;
  followDefaultVersion: number;
  vowelDefaultVersion: number;
  /** With the word-by-word engine and hidden words: show each word letter by letter as it is recited, not all at once. */
  letterReveal: boolean;
  rawMicrophone: boolean;
  developerMode: boolean;
  language: string;
  theme: 'Auto' | 'Light' | 'Dark';
  themeDefaultVersion: number;
  readingLayout: 'Book' | 'Quran Text' | 'Translation / Transliteration';
  mushafScript: string;
  translationId: string;
  wordTranslationId: string;
  tafsirId: string;
  reciter: string;
  speed: number;
  recitationMode: 'recitation' | 'tajweed';
  askRecitationMode: boolean;
};

export const defaultPreferences: Preferences = {
  autoFindStart: true,
  detectMistakes: true,
  detectTashkeel: true,
  vowelCheck: false,
  resumableSessions: false,
  hiddenVerses: false,
  hideMarkers: false,
  tajweedColors: false,
  mistakeHistory: false,
  similarPhrases: false,
  streakReminder: false,
  mistakeSound: true,
  mistakeVibrate: true,
  pauseOnMistake: false,
  followPastMistakes: false,
  mistakeModeVersion: 2,
  correctedHighlight: true,
  sessionSound: true,
  sessionVibrate: true,
  connectionSound: true,
  connectionVibrate: true,
  testingSound: true,
  testingVibrate: true,
  saveAudio: false,
  allowTraining: false,
  voiceDiagnostics: false,
  followEngine: true,
  followDefaultVersion: 1,
  vowelDefaultVersion: 1,
  letterReveal: true,
  rawMicrophone: false,
  developerMode: false,
  language: 'English',
  theme: 'Light',
  themeDefaultVersion: 1,
  readingLayout: 'Book',
  mushafScript: 'qpc-v1',
  translationId: 'quran-en',
  wordTranslationId: '',
  tafsirId: 'en-tafsir-mokhtasar',
  reciter: 'Mahmoud Husary (Mujawwad)',
  speed: 1,
  recitationMode: 'recitation',
  askRecitationMode: true,
};

export const settingTitles: Record<SettingKey, string> = {
  recitation: 'Recitation',
  listening: 'Listening',
  mushaf: 'Mushaf Layout',
  hidden: 'Hidden Verses',
  marking: 'Marking',
  language: 'Language',
  theme: 'Theme',
  reminders: 'Reminders',
  'mistake-feedback': 'Mistake Feedback',
  'session-feedback': 'Session Start & Stop',
  'connection-feedback': 'Dropped Connection',
  'testing-feedback': 'Spot Testing',
  reciters: 'Reciters',
  translations: 'Translations',
  tafsir: 'Tafsir',
  'data-usage': 'Data Usage',
  'delete-audio': 'Delete All Audio Data',
};
