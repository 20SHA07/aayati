export type HomeTab = 'Dashboard' | 'Goals' | 'Memorization' | 'Activity' | 'Community';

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
  | { kind: 'account' }
  | { kind: 'settings' }
  | { kind: 'setting'; key: SettingKey }
  | { kind: 'premium' }
  | { kind: 'reader'; chapterId?: number };

export type Overlay = null | 'streak' | 'add-session';

export type Preferences = {
  detectMistakes: boolean;
  detectTashkeel: boolean;
  blockProgress: boolean;
  resumableSessions: boolean;
  hiddenVerses: boolean;
  hideMarkers: boolean;
  tajweedColors: boolean;
  mistakeHistory: boolean;
  similarPhrases: boolean;
  streakReminder: boolean;
  mistakeSound: boolean;
  mistakeVibrate: boolean;
  sessionSound: boolean;
  sessionVibrate: boolean;
  connectionSound: boolean;
  connectionVibrate: boolean;
  testingSound: boolean;
  testingVibrate: boolean;
  saveAudio: boolean;
  allowTraining: boolean;
  language: string;
  theme: 'Auto' | 'Light' | 'Dark';
  readingLayout: 'Book' | 'Quran Text' | 'Translation / Transliteration';
  reciter: string;
  speed: number;
};

export const defaultPreferences: Preferences = {
  detectMistakes: true,
  detectTashkeel: true,
  blockProgress: false,
  resumableSessions: false,
  hiddenVerses: true,
  hideMarkers: false,
  tajweedColors: false,
  mistakeHistory: false,
  similarPhrases: false,
  streakReminder: false,
  mistakeSound: true,
  mistakeVibrate: true,
  sessionSound: true,
  sessionVibrate: true,
  connectionSound: true,
  connectionVibrate: true,
  testingSound: true,
  testingVibrate: true,
  saveAudio: false,
  allowTraining: false,
  language: 'English',
  theme: 'Auto',
  readingLayout: 'Book',
  reciter: 'Mahmoud Husary (Mujawwad)',
  speed: 1,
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
