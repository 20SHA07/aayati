'use client';

// Mic-start chooser: plain recitation follow-along, or recitation with the
// tajweed rules of each waiting word shown and a practice shortcut. The
// honest note matters — the markup teaches the rules; nothing grades the
// learner's pronunciation.
import { BookOpenCheck, Mic, OctagonAlert, SkipForward } from 'lucide-react';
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
    <h2 className="recitation-mode-subhead">When I make a mistake</h2>
    <div className="recitation-mode-options" role="radiogroup" aria-label="When I make a mistake">
      <button type="button" role="radio" aria-checked={!preferences.followPastMistakes} className={`recitation-mode-option ${!preferences.followPastMistakes ? 'active' : ''}`} onClick={() => updatePreferences({ followPastMistakes: false })}>
        <OctagonAlert size={22} />
        <span><b>Stop and wait</b><small>Play a sound and hold at the word until I say it correctly, or I tap Skip word</small></span>
      </button>
      <button type="button" role="radio" aria-checked={preferences.followPastMistakes} className={`recitation-mode-option ${preferences.followPastMistakes ? 'active' : ''}`} onClick={() => updatePreferences({ followPastMistakes: true })}>
        <SkipForward size={22} />
        <span><b>Keep going</b><small>Mark the word in red for review and keep following me</small></span>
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
