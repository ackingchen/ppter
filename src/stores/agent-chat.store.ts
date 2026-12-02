import { create } from 'zustand';
import type { AgentToolCallLog } from '@/services/agent-tools';

export type AgentCardType =
  | 'materials_parsed'
  | 'outline_stage'
  | 'layout_stage'
  | 'visual_stage';

export interface AgentMessageCard {
  type: AgentCardType;
  title: string;
  subtitle?: string;
  status?: 'running' | 'done';
}

export interface AgentMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  timestamp: string;
  attachments?: Array<{ name: string; chunks: number }>;
  card?: AgentMessageCard;
  toolCalls?: AgentToolCallLog[];
}

interface AgentChatState {
  messages: AgentMessage[];
  isThinking: boolean;
  chatOpen: boolean;
  sidebarCollapsed: boolean;
  inspectorOpen: boolean;

  addMessage: (msg: Omit<AgentMessage, 'id' | 'timestamp'>) => string;
  updateMessageById: (id: string, patch: Partial<AgentMessage>) => void;
  appendToolCallToMessage: (msgId: string, log: AgentToolCallLog) => void;
  resetChat: () => void;
  setIsThinking: (thinking: boolean) => void;
  setChatOpen: (open: boolean) => void;
  setSidebarCollapsed: (collapsed: boolean) => void;
  setInspectorOpen: (open: boolean) => void;
}

export const useAgentChatStore = create<AgentChatState>((set) => ({
  messages: [],
  isThinking: false,
  chatOpen: true,
  sidebarCollapsed: false,
  inspectorOpen: true,

  addMessage: (msg) => {
    const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const entry: AgentMessage = {
      ...msg,
      id,
      timestamp: new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' }),
    };
    set((s) => ({ messages: [...s.messages, entry] }));
    return id;
  },

  updateMessageById: (id, patch) =>
    set((s) => ({
      messages: s.messages.map((m) => (m.id === id ? { ...m, ...patch } : m)),
    })),

  appendToolCallToMessage: (msgId, log) =>
    set((s) => ({
      messages: s.messages.map((m) => {
        if (m.id !== msgId) return m;
        const existing = m.toolCalls ?? [];
        const idx = existing.findIndex((t) => t.id === log.id);
        const nextCalls =
          idx >= 0
            ? existing.map((t, tIdx) => (tIdx === idx ? log : t))
            : [...existing, log];
        return { ...m, toolCalls: nextCalls };
      }),
    })),

  resetChat: () => set({ messages: [], isThinking: false }),
  setIsThinking: (isThinking) => set({ isThinking }),
  setChatOpen: (chatOpen) => set({ chatOpen }),
  setSidebarCollapsed: (sidebarCollapsed) => set({ sidebarCollapsed }),
  setInspectorOpen: (inspectorOpen) => set({ inspectorOpen }),
}));
