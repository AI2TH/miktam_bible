import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { HIGHLIGHT_COLORS } from '../theme/colors';

const STORAGE_KEY = 'highlight_color_labels_v1';

export const DEFAULT_HIGHLIGHT_LABELS: Record<string, string> = {
  [HIGHLIGHT_COLORS[0].value]: 'Promise',
  [HIGHLIGHT_COLORS[1].value]: 'Bible Study',
  [HIGHLIGHT_COLORS[2].value]: 'Prayer',
  [HIGHLIGHT_COLORS[3].value]: 'Love',
  [HIGHLIGHT_COLORS[4].value]: 'Key Verse',
};

interface HighlightLabelsState {
  labels: Record<string, string>;
  hydrated: boolean;
  hydrate: () => Promise<void>;
  setLabel: (colorHex: string, label: string) => Promise<void>;
  resetLabels: () => Promise<void>;
  getLabel: (colorHex: string) => string;
}

export const useHighlightLabelsStore = create<HighlightLabelsState>((set, get) => ({
  labels: { ...DEFAULT_HIGHLIGHT_LABELS },
  hydrated: false,

  hydrate: async () => {
    if (get().hydrated) return;
    try {
      const raw = await AsyncStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          const merged: Record<string, string> = { ...DEFAULT_HIGHLIGHT_LABELS };
          for (const item of HIGHLIGHT_COLORS) {
            const candidate = parsed[item.value];
            if (typeof candidate === 'string' && candidate.trim()) {
              merged[item.value] = candidate.trim().slice(0, 24);
            }
          }
          set({ labels: merged, hydrated: true });
          return;
        }
      }
    } catch (e) {
      console.warn('[HighlightLabels] Failed to load custom labels:', e);
    }
    set({ hydrated: true });
  },

  setLabel: async (colorHex: string, rawLabel: string) => {
    const cleaned = rawLabel.trim().slice(0, 24);
    const fallback = DEFAULT_HIGHLIGHT_LABELS[colorHex] || 'Highlight';
    const next = {
      ...get().labels,
      [colorHex]: cleaned || fallback,
    };
    set({ labels: next, hydrated: true });
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (e) {
      console.warn('[HighlightLabels] Failed to persist labels:', e);
    }
  },

  resetLabels: async () => {
    const next = { ...DEFAULT_HIGHLIGHT_LABELS };
    set({ labels: next, hydrated: true });
    try {
      await AsyncStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      console.warn('[HighlightLabels] Failed to reset labels:', e);
    }
  },

  getLabel: (colorHex: string) => {
    const current = get().labels;
    if (current[colorHex]) return current[colorHex];
    const matchKey = Object.keys(current).find((k) => k.toLowerCase() === colorHex.toLowerCase());
    if (matchKey) return current[matchKey];
    const defaultMatch = HIGHLIGHT_COLORS.find((c) => c.value.toLowerCase() === colorHex.toLowerCase());
    return defaultMatch ? DEFAULT_HIGHLIGHT_LABELS[defaultMatch.value] || defaultMatch.name : 'Highlight';
  },
}));
