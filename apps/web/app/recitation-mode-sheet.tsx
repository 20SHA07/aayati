'use client';

// Mic-start chooser: plain recitation follow-along, or recitation with the
// tajweed rules of each waiting word shown and a practice shortcut. The
// honest note matters — the markup teaches the rules; nothing grades the
// learner's pronunciation.
import { BookOpenCheck, Mic } from 'lucide-react';
import { Sheet } from './ui';
import type { Preferences } from './app-model';

export type RecitationMode = Preferences['recitationMode'];

export function RecitationModeSheet({
  preferences,
  updatePreferences,
  onChoose,
  onClose,
}: {
  preferences: Preferences;
  updatePreferences: (patch: Partial<Preferences>) => void;
  onChoose: (mode: RecitationMode) => void;
  onClose: () => void;
}) {
  function choose(mode: RecitationMode) {
    updatePreferences({ recitationMode: mode });
    onClose();
    onChoose(mode);
  }

  return <Sheet className="reader-practice-sheet recitation-mode-sheet" onClose={onClose}>
    <span className="practice-eyebrow">RECITATION</span>
    <h1>How should I listen?</h1>
    <div className="recitation-mode-options">
      <button type="button" className={`recitation-mode-option ${preferences.recitationMode === 'recitation' ? 'active' : ''}`} onClick={() => choose('recitation')}>
        <Mic size={22} />
        <span><b>Recitation</b><small>Follow my words</small></span>
      </button>
      <button type="button" className={`recitation-mode-option ${preferences.recitationMode === 'tajweed' ? 'active' : ''}`} onClick={() => choose('tajweed')}>
        <BookOpenCheck size={22} />
        <span><b>Recitation + Tajweed</b><small>Also show the tajweed rules on each word I need to repeat, and offer tajweed practice for them</small></span>
      </button>
    </div>
    <label className="recitation-mode-ask">
      <input
        type="checkbox"
        checked={preferences.askRecitationMode}
        onChange={(event) => updatePreferences({ askRecitationMode: event.target.checked })}
      />
      Ask me every time
    </label>
    <p className="practice-note">Tajweed rules are shown from the Mushaf markup. The app does not grade your pronunciation.</p>
  </Sheet>;
}
