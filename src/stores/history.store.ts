import { create } from 'zustand';
import type { Patch } from 'immer';

export interface HistoryEntry {
  label: string;
  patches: Patch[];
  inversePatches: Patch[];
  timestamp: number;
}

const MAX_HISTORY = 80;

interface HistoryState {
  past: HistoryEntry[];
  future: HistoryEntry[];
  record: (entry: Omit<HistoryEntry, 'timestamp'>) => void;
  popUndo: () => HistoryEntry | null;
  popRedo: () => HistoryEntry | null;
  clear: () => void;
}

export const useHistoryStore = create<HistoryState>((set, get) => ({
  past: [],
  future: [],
  record: ({ label, patches, inversePatches }) => {
    if (patches.length === 0 && inversePatches.length === 0) return;
    const now = Date.now();
    set((state) => {
      const last = state.past[state.past.length - 1];
      // 400ms 内的同类微调（如键盘方向键移动）自动合并为一条记录
      if (
        last &&
        last.label === label &&
        label.startsWith('nudge:') &&
        now - last.timestamp < 400
      ) {
        const merged: HistoryEntry = {
          label,
          patches: [...last.patches, ...patches],
          inversePatches: [...inversePatches, ...last.inversePatches],
          timestamp: now,
        };
        return {
          past: [...state.past.slice(0, -1), merged],
          future: [],
        };
      }

      const nextPast = [...state.past, { label, patches, inversePatches, timestamp: now }];
      if (nextPast.length > MAX_HISTORY) {
        nextPast.shift();
      }
      return { past: nextPast, future: [] };
    });
  },
  popUndo: () => {
    const { past, future } = get();
    if (past.length === 0) return null;
    const target = past[past.length - 1];
    set({
      past: past.slice(0, -1),
      future: [target, ...future],
    });
    return target;
  },
  popRedo: () => {
    const { past, future } = get();
    if (future.length === 0) return null;
    const [target, ...rest] = future;
    set({
      past: [...past, target],
      future: rest,
    });
    return target;
  },
  clear: () => set({ past: [], future: [] }),
}));
