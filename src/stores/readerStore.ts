import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';

const READER_STATE_KEY = 'reader_state_v1';

export const CHAPTERS_PER_BOOK: Record<number, number> = {
  1: 50, 2: 40, 3: 27, 4: 36, 5: 34, 6: 24, 7: 21, 8: 4, 9: 31, 10: 24,
  11: 22, 12: 25, 13: 29, 14: 36, 15: 10, 16: 13, 17: 10, 18: 42, 19: 150, 20: 31,
  21: 12, 22: 8, 23: 66, 24: 52, 25: 5, 26: 48, 27: 12, 28: 14, 29: 3, 30: 9,
  31: 1, 32: 4, 33: 7, 34: 3, 35: 3, 36: 3, 37: 2, 38: 14, 39: 4,
  40: 28, 41: 16, 42: 24, 43: 21, 44: 28, 45: 16, 46: 16, 47: 13, 48: 6, 49: 6,
  50: 4, 51: 4, 52: 5, 53: 3, 54: 6, 55: 4, 56: 3, 57: 1, 58: 13, 59: 5,
  60: 5, 61: 3, 62: 5, 63: 1, 64: 1, 65: 1, 66: 22
};

interface ReaderState {
  // Current reading position
  currentVersionId: string;
  currentBookNumber: number;
  currentChapter: number;
  selectedVerseNumber: number | null;

  // Display settings
  fontSize: number;
  showInterlinear: boolean;
  showCrossRefs: boolean;
  showParallelView: boolean;
  parallelVersionId: string | null;

  // Dual language / Bilingual reading mode
  dualLanguageEnabled: boolean;
  secondaryVersionId: string | null;
  showRomanized: boolean;

  // Streak state
  streak: number;

  // Actions
  setVersion: (versionId: string) => void;
  navigateTo: (bookNumber: number, chapter: number) => void;
  nextChapter: () => void;
  prevChapter: () => void;
  selectVerse: (verseNumber: number | null) => void;
  setFontSize: (size: number) => void;
  toggleInterlinear: () => void;
  toggleCrossRefs: () => void;
  toggleParallelView: (versionId?: string) => void;
  setDualLanguageEnabled: (enabled: boolean) => void;
  setSecondaryVersion: (versionId: string | null) => void;
  toggleDualLanguage: (versionId?: string) => void;
  toggleRomanized: () => void;
  swapLanguages: () => void;
  setStreak: (streak: number) => void;
  refreshStreak: () => Promise<number>;
  hydrateReaderState: () => Promise<void>;
}

function persistReaderState(state: Pick<
  ReaderState,
  'currentVersionId' | 'currentBookNumber' | 'currentChapter' | 'fontSize' | 'dualLanguageEnabled' | 'secondaryVersionId' | 'showRomanized'
>) {
  AsyncStorage.setItem(
    READER_STATE_KEY,
    JSON.stringify({
      currentVersionId: state.currentVersionId,
      currentBookNumber: state.currentBookNumber,
      currentChapter: state.currentChapter,
      fontSize: state.fontSize,
      dualLanguageEnabled: state.dualLanguageEnabled,
      secondaryVersionId: state.secondaryVersionId,
      showRomanized: state.showRomanized,
    })
  ).catch(() => {});
}

export const useReaderStore = create<ReaderState>((set, get) => ({
  currentVersionId: 'kjv',
  currentBookNumber: 1,    // Genesis
  currentChapter: 1,
  selectedVerseNumber: null,

  fontSize: 18,
  showInterlinear: false,
  showCrossRefs: false,
  showParallelView: false,
  parallelVersionId: null,

  dualLanguageEnabled: false,
  secondaryVersionId: 'kjv',
  showRomanized: false,

  streak: 0,
  setStreak: (count: number) => set({ streak: count }),
  refreshStreak: async () => {
    try {
      const { isDatabaseInitialized } = await import('../services/database');
      if (!isDatabaseInitialized()) return get().streak;
      const { getStreakCount } = await import('../services/readingProgressService');
      const count = await getStreakCount();
      set({ streak: count });
      return count;
    } catch {
      return get().streak;
    }
  },

  hydrateReaderState: async () => {
    try {
      const raw = await AsyncStorage.getItem(READER_STATE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return;
      const patch: Partial<ReaderState> = {};
      if (typeof parsed.currentVersionId === 'string' && parsed.currentVersionId.trim()) {
        patch.currentVersionId = parsed.currentVersionId.toLowerCase().trim();
      }
      if (typeof parsed.currentBookNumber === 'number' && parsed.currentBookNumber >= 1 && parsed.currentBookNumber <= 66) {
        patch.currentBookNumber = Math.floor(parsed.currentBookNumber);
      }
      if (typeof parsed.currentChapter === 'number' && parsed.currentChapter >= 1) {
        const bNum = patch.currentBookNumber ?? get().currentBookNumber;
        const maxCh = CHAPTERS_PER_BOOK[bNum] || 150;
        patch.currentChapter = Math.min(maxCh, Math.floor(parsed.currentChapter));
      }
      if (typeof parsed.fontSize === 'number' && Number.isFinite(parsed.fontSize)) {
        patch.fontSize = Math.max(14, Math.min(28, Math.round(parsed.fontSize)));
      }
      if (typeof parsed.dualLanguageEnabled === 'boolean') {
        patch.dualLanguageEnabled = parsed.dualLanguageEnabled;
      }
      if (typeof parsed.secondaryVersionId === 'string' && parsed.secondaryVersionId.trim()) {
        patch.secondaryVersionId = parsed.secondaryVersionId.toLowerCase().trim();
      }
      if (typeof parsed.showRomanized === 'boolean') {
        patch.showRomanized = parsed.showRomanized;
      }
      if (Object.keys(patch).length > 0) set(patch);
    } catch {
      // Ignore corrupt saved reader state
    }
  },

  setVersion: (versionId) => {
    set({ currentVersionId: (versionId || 'kjv').toLowerCase().trim() });
    persistReaderState(get());
  },

  navigateTo: (bookNumber, chapter) => {
    set({
      currentBookNumber: bookNumber,
      currentChapter: chapter,
      selectedVerseNumber: null,
    });
    persistReaderState(get());
  },

  nextChapter: () => {
    const { currentBookNumber, currentChapter } = get();
    const totalChapters = CHAPTERS_PER_BOOK[currentBookNumber] || 50;

    if (currentChapter < totalChapters) {
      set({ currentChapter: currentChapter + 1, selectedVerseNumber: null });
    } else if (currentBookNumber < 66) {
      // Navigate to next book, chapter 1
      set({
        currentBookNumber: currentBookNumber + 1,
        currentChapter: 1,
        selectedVerseNumber: null,
      });
    }
    persistReaderState(get());
  },

  prevChapter: () => {
    const { currentBookNumber, currentChapter } = get();

    if (currentChapter > 1) {
      set({ currentChapter: currentChapter - 1, selectedVerseNumber: null });
    } else if (currentBookNumber > 1) {
      // Navigate to previous book, last chapter
      const prevBookNumber = currentBookNumber - 1;
      const prevBookTotalChapters = CHAPTERS_PER_BOOK[prevBookNumber] || 1;
      set({
        currentBookNumber: prevBookNumber,
        currentChapter: prevBookTotalChapters,
        selectedVerseNumber: null,
      });
    }
    persistReaderState(get());
  },

  selectVerse: (verseNumber) => set({ selectedVerseNumber: verseNumber }),
  setFontSize: (size) => {
    set({ fontSize: Math.max(14, Math.min(28, size)) });
    persistReaderState(get());
  },
  toggleInterlinear: () => set(s => ({ showInterlinear: !s.showInterlinear })),
  toggleCrossRefs: () => set(s => ({ showCrossRefs: !s.showCrossRefs })),
  toggleParallelView: (versionId) => set(s => ({
    showParallelView: !s.showParallelView,
    parallelVersionId: versionId || s.parallelVersionId,
  })),
  setDualLanguageEnabled: (enabled) => {
    set({ dualLanguageEnabled: enabled });
    persistReaderState(get());
  },
  setSecondaryVersion: (versionId) => {
    set({ secondaryVersionId: versionId ? versionId.toLowerCase().trim() : null });
    persistReaderState(get());
  },
  toggleRomanized: () => {
    set((s) => ({ showRomanized: !s.showRomanized }));
    persistReaderState(get());
  },
  toggleDualLanguage: (versionId) => {
    set((s) => {
      const nextEnabled = !s.dualLanguageEnabled;
      const defaultSecondary = (s.currentVersionId === 'kjv' ? 'kan' : 'kjv');
      return {
        dualLanguageEnabled: nextEnabled,
        secondaryVersionId: versionId ? versionId.toLowerCase().trim() : (s.secondaryVersionId || defaultSecondary),
      };
    });
    persistReaderState(get());
  },
  swapLanguages: () => {
    set((s) => {
      if (!s.secondaryVersionId) return s;
      const oldPrimary = s.currentVersionId;
      const oldSecondary = s.secondaryVersionId;
      return {
        currentVersionId: oldSecondary,
        secondaryVersionId: oldPrimary,
      };
    });
    persistReaderState(get());
  },
}));
