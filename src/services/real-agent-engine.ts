import { computeAspectRatioLabel } from '@/engine/geometry';
import { plainTextToTipTapDoc } from '@/engine/tiptap-static-renderer';
import {
  buildCompetitionSlideFromOutlineItem,
  buildSlideFromOutlineItem,
} from '@/mocks/mock-agent-engine';
import { normalizeSlideFromLLM, sanitizeSvgCode } from '@/schemas/deck.schema';
import { VISUAL_ART_PRESETS, type VisualArtPresetId } from '@/stores/image-gen.store';
import { useSettingsStore, type ImageProtocolType } from '@/stores/settings.store';
import type {
  AssetKitSlotKey,
  DeckAssetKit,
  DeckVisualDirection,
  ImageCandidate,
  ImageElement,
  LearnedStyleProfile,
  PlaceholderRole,
  PresentationDeck,
  Slide,
  SlideElement,
  SvgElement,
  ThemeConfig,
} from '@/types/deck';
import type { DeckOutline, SlideOutlineItem, SlideRoleType } from '@/types/outline';
import {
  COMPETITION_LAYOUT_SYSTEM_PROMPT,
  EDITOR_CHAT_SYSTEM_PROMPT,
  LAYOUT_SYSTEM_PROMPT,
  OUTLINE_REFINE_SYSTEM_PROMPT,
  OUTLINE_SYSTEM_PROMPT,
  RELAYOUT_SYSTEM_PROMPT,
  buildCompetitionLayoutUserPrompt,
  buildEditorChatUserPrompt,
  buildLayoutUserPrompt,
  buildOutlineRefineUserPrompt,
  buildOutlineUserPrompt,
  buildRelayoutUserPrompt,
} from './builtin-prompts';
import {
  buildTopChapterNavElements,
  inferFallbackVisualDirection,
  KIT_ASSET_LABELS,
} from './asset-kit-service';
import {
  PPT_EDITOR_TOOL_DEFINITIONS,
  PPT_LAYOUT_TOOL_DEFINITIONS,
  executeAgentTool,
  getToolDisplayLabel,
  type AgentToolCallLog,
  type AgentToolDefinition,
  type AgentToolExecutionContext,
} from './agent-tools';
import type {
  DesignMode,
  GenerationPreferences,
  MaterialChunk,
  MaterialSource,
} from '@/types/project';

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function isLocalEndpoint(url: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?/i.test(url.trim());
}

export function hasValidLlmConfig(): boolean {
  const { llmBaseUrl, llmApiKey, llmModel } = useSettingsStore.getState();
  if (!llmBaseUrl.trim() || !llmModel.trim()) return false;
  return Boolean(llmApiKey.trim()) || isLocalEndpoint(llmBaseUrl);
}

export function hasValidImageConfig(): boolean {
  const s = useSettingsStore.getState();
  const baseUrl = s.imageBaseUrl.trim();
  const apiKey = s.imageApiKey.trim();
  if (!baseUrl || !s.imageModel.trim()) return false;
  return Boolean(apiKey) || isLocalEndpoint(baseUrl);
}

export function parseModelsListResponse(payload: unknown): string[] {
  const obj = payload as {
    data?: Array<{ id?: string; name?: string }>;
    models?: Array<{ id?: string; name?: string }>;
  };
  const rawList = Array.isArray(obj?.data)
    ? obj.data
    : Array.isArray(obj?.models)
      ? obj.models
      : Array.isArray(payload)
        ? (payload as Array<{ id?: string; name?: string } | string>)
        : [];

  const ids = new Set<string>();
  for (const item of rawList) {
    if (typeof item === 'string' && item.trim()) {
      ids.add(item.trim());
    } else if (item && typeof item === 'object') {
      const id = (item.id || item.name || '').trim();
      if (id) ids.add(id.replace(/^models\//, ''));
    }
  }
  return Array.from(ids).sort((a, b) => a.localeCompare(b));
}

export async function fetchAvailableModels(params: {
  baseUrl: string;
  apiKey: string;
}): Promise<string[]> {
  const baseUrl = normalizeBaseUrl(params.baseUrl);
  const apiKey = params.apiKey.trim();
  if (!baseUrl) {
    throw new Error('请先填写 Base URL');
  }
  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    throw new Error('请先填写 API Key（本地部署地址可留空）');
  }

  const headers: Record<string, string> = {};
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const resp = await proxyFetch(`${baseUrl}/models`, {
    method: 'GET',
    headers,
  });

  if (!resp.ok) {
    throw new Error(`拉取模型失败 (${resp.status}): ${await readErrorMessage(resp)}`);
  }

  const json = await resp.json();
  const models = parseModelsListResponse(json);
  if (models.length === 0) {
    throw new Error('接口返回的模型列表为空');
  }
  return models;
}

async function proxyFetch(targetUrl: string, init: RequestInit): Promise<Response> {
  const isDev = import.meta.env.DEV;
  if (isDev) {
    const headers = new Headers(init.headers);
    headers.set('x-target-url', targetUrl);
    return fetch('/api/proxy', {
      ...init,
      headers,
    });
  }
  return fetch(targetUrl, init);
}

function repairCommonJsonIssues(input: string): string {
  return input
    .replace(/^\uFEFF/, '')
    .replace(/,(\s*[}\]])/g, '$1')
    .trim();
}

function escapeRawNewlinesInJsonStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
      } else if (ch === '\\') {
        out += ch;
        escaped = true;
      } else if (ch === '"') {
        out += ch;
        inString = false;
      } else if (ch === '\r') {
        if (input[i + 1] === '\n') i++;
        out += '\\n';
      } else if (ch === '\n') {
        out += '\\n';
      } else if (ch === '\t') {
        out += '\\t';
      } else {
        out += ch;
      }
    } else {
      if (ch === '"') inString = true;
      out += ch;
    }
  }
  return out;
}

/**
 * 修复 LLM 在中文 JSON 长文本中常犯的「字符串值内未转义英文半角双引号 "」错误
 */
export function repairUnescapedQuotesInJsonStrings(input: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  let isObjectKey = false;
  let lastSigChar = '';
  const stack: Array<'{' | '['> = [];

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];

    if (inString) {
      if (escaped) {
        out += ch;
        escaped = false;
        continue;
      }
      if (ch === '\\') {
        out += ch;
        escaped = true;
        continue;
      }
      if (ch === '"') {
        // 向前跳过空白查看下一个结构字符，判定此处是否为合法 JSON 闭引号
        let j = i + 1;
        while (j < input.length && /\s/.test(input[j])) j++;
        const nextCh = j < input.length ? input[j] : '';
        const isValidClose = isObjectKey
          ? nextCh === ':'
          : nextCh === '' || nextCh === ',' || nextCh === '}' || nextCh === ']';

        if (isValidClose) {
          inString = false;
          lastSigChar = '"';
          out += '"';
        } else {
          out += '\\"';
        }
        continue;
      }
      out += ch;
      continue;
    }

    if (ch === '"') {
      const top = stack[stack.length - 1];
      isObjectKey = top === '{' && (lastSigChar === '{' || lastSigChar === ',');
      inString = true;
      out += ch;
      continue;
    }

    if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if ((ch === '}' || ch === ']') && stack.length > 0) {
      stack.pop();
    }

    if (!/\s/.test(ch)) {
      lastSigChar = ch;
    }
    out += ch;
  }

  return out;
}

function scanJsonState(text: string): {
  inString: boolean;
  endedWithBackslash: boolean;
  stack: Array<'{' | '['>;
  objectCloseOffsets: number[];
} {
  let inString = false;
  let escaped = false;
  const stack: Array<'{' | '['> = [];
  const objectCloseOffsets: number[] = [];

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{' || ch === '[') {
      stack.push(ch);
    } else if (ch === '}' && stack.length > 0) {
      stack.pop();
      objectCloseOffsets.push(i);
    } else if (ch === ']' && stack.length > 0) {
      stack.pop();
    }
  }

  return {
    inString,
    endedWithBackslash: inString && escaped,
    stack,
    objectCloseOffsets,
  };
}

function closeOpenStack(prefix: string): string {
  const { inString, endedWithBackslash, stack } = scanJsonState(prefix);
  let fixed = endedWithBackslash ? prefix.slice(0, -1) : prefix;
  if (inString) {
    fixed += '"';
  }
  fixed = fixed.trimEnd();
  // 若末尾是悬空的 "key": ，去掉这个半截键值对
  fixed = fixed.replace(/,\s*"[^"]*"\s*:\s*$/s, '');
  // 若末尾是数组/对象里的半截孤立键名或逗号，清理尾逗号
  fixed = fixed.replace(/,\s*$/s, '');

  const postClean = scanJsonState(fixed);
  let suffix = '';
  for (let i = postClean.stack.length - 1; i >= 0; i--) {
    suffix += postClean.stack[i] === '{' ? '}' : ']';
  }
  return repairCommonJsonIssues(fixed + suffix);
}

/**
 * 当模型输出因 max_tokens 被截断导致缺少闭合括号时，回捞前面已完整生成的对象/数组内容
 */
export function recoverTruncatedJson(input: string): string[] {
  const firstObj = input.indexOf('{');
  const firstArr = input.indexOf('[');
  let start = -1;
  if (firstObj >= 0 && firstArr >= 0) {
    start = Math.min(firstObj, firstArr);
  } else {
    start = Math.max(firstObj, firstArr);
  }
  if (start < 0) return [];

  const sliced = input.slice(start);
  const candidates: string[] = [];

  // 候选 A：末尾就地闭合当前字符串与剩余括号栈
  candidates.push(closeOpenStack(sliced));

  // 候选 B：回退到最后几个完整的 '}' 对象边界再闭合外层结构（无损保留已完成的 slides）
  const { objectCloseOffsets } = scanJsonState(sliced);
  const tailOffsets = objectCloseOffsets.slice(-8).reverse();
  for (const offset of tailOffsets) {
    const truncated = sliced.slice(0, offset + 1);
    candidates.push(closeOpenStack(truncated));
  }

  return Array.from(new Set(candidates));
}

export function extractJsonFromLLMText<T>(raw: string): T {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('模型返回内容为空，请检查模型名称、额度或接口兼容性');
  }

  let cleaned = trimmed;
  // 去掉 DeepSeek-R1 等推理模型自带的 <think>...</think>
  cleaned = cleaned.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  // 去掉完整或未闭合的 Markdown 代码块围栏
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else if (/^```(?:json)?/i.test(cleaned)) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  }

  const pushVariants = (list: string[], candidate: string) => {
    const repaired = repairCommonJsonIssues(candidate);
    const newlineFixed = repairCommonJsonIssues(escapeRawNewlinesInJsonStrings(candidate));
    const quoteAndNewlineFixed = repairCommonJsonIssues(
      repairUnescapedQuotesInJsonStrings(newlineFixed)
    );
    const quoteFixedFirst = repairCommonJsonIssues(
      escapeRawNewlinesInJsonStrings(repairUnescapedQuotesInJsonStrings(candidate))
    );
    list.push(candidate, repaired, newlineFixed, quoteAndNewlineFixed, quoteFixedFirst);
  };

  const attempts: string[] = [];
  pushVariants(attempts, cleaned);

  const firstObj = cleaned.indexOf('{');
  const lastObj = cleaned.lastIndexOf('}');
  if (firstObj >= 0 && lastObj > firstObj) {
    pushVariants(attempts, cleaned.slice(firstObj, lastObj + 1));
  }

  const firstArr = cleaned.indexOf('[');
  const lastArr = cleaned.lastIndexOf(']');
  if (firstArr >= 0 && lastArr > firstArr) {
    pushVariants(attempts, cleaned.slice(firstArr, lastArr + 1));
  }

  for (const candidate of attempts) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // try next candidate
    }
  }

  // 若常规完整修复均失败，则尝试对被 max_tokens 截断的 JSON 进行闭合恢复与回捞
  const normalizedForRecovery = repairUnescapedQuotesInJsonStrings(
    escapeRawNewlinesInJsonStrings(cleaned)
  );
  const recoveryAttempts = [
    ...recoverTruncatedJson(normalizedForRecovery),
    ...recoverTruncatedJson(cleaned),
  ];
  for (const candidate of recoveryAttempts) {
    try {
      return JSON.parse(candidate) as T;
    } catch {
      // try next recovery candidate
    }
  }

  const flat = trimmed.replace(/\s+/g, ' ');
  const head = flat.slice(0, 120);
  const tail = flat.length > 220 ? ` ...（共${flat.length}字，结尾：${flat.slice(-100)}）` : '';
  throw new Error(`模型返回内容不是合法的 JSON 格式（返回片段：${head}${tail}）`);
}

function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part && typeof (part as { text?: unknown }).text === 'string') {
          return (part as { text: string }).text;
        }
        return '';
      })
      .join('');
  }
  return '';
}

function extractAssistantTextFromJsonBody(data: unknown): string {
  const obj = data as {
    choices?: Array<{
      message?: { content?: unknown };
      delta?: { content?: unknown };
      text?: string;
    }>;
    output_text?: string;
  };
  const choice = obj?.choices?.[0];
  if (choice) {
    const msg = extractTextFromContent(choice.message?.content);
    if (msg) return msg;
    const delta = extractTextFromContent(choice.delta?.content);
    if (delta) return delta;
    if (typeof choice.text === 'string' && choice.text) return choice.text;
  }
  if (typeof obj?.output_text === 'string') return obj.output_text;
  return '';
}

async function readErrorMessage(resp: Response): Promise<string> {
  try {
    const text = await resp.text();
    try {
      const parsed = JSON.parse(text) as { error?: { message?: string }; message?: string };
      return parsed.error?.message || parsed.message || `HTTP ${resp.status}`;
    } catch {
      return text.slice(0, 200) || `HTTP ${resp.status}`;
    }
  } catch {
    return `HTTP ${resp.status}`;
  }
}

export type ChatMessageContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'high' | 'auto' } };

export interface OpenAIToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: string | ChatMessageContentPart[] | null;
  tool_calls?: OpenAIToolCall[];
  tool_call_id?: string;
  name?: string;
}

export function buildMultimodalUserContent(
  text: string,
  referenceImages?: string[]
): string | ChatMessageContentPart[] {
  const validImages = (referenceImages ?? []).filter(
    (u) => typeof u === 'string' && /^(data:image\/|https?:\/\/)/i.test(u.trim())
  );
  if (validImages.length === 0) return text;
  const parts: ChatMessageContentPart[] = validImages.slice(0, 4).map((url) => ({
    type: 'image_url',
    image_url: { url, detail: 'high' },
  }));
  parts.push({ type: 'text', text });
  return parts;
}

export function flattenMessagesToText(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((m) => {
    if (typeof m.content === 'string' || m.content === null) {
      return m;
    }
    const textParts = m.content
      .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
      .map((p) => p.text)
      .join('\n');
    return { ...m, content: textParts };
  });
}

export async function callChatCompletion(
  messages: ChatMessage[],
  options?: {
    temperature?: number;
    stream?: boolean;
    expectJson?: boolean;
    onToken?: (accumulated: string) => void;
    signal?: AbortSignal;
    baseUrlOverride?: string;
    apiKeyOverride?: string;
    modelOverride?: string;
    maxTokens?: number;
  }
): Promise<string> {
  const s = useSettingsStore.getState();
  const baseUrl = normalizeBaseUrl(options?.baseUrlOverride ?? s.llmBaseUrl);
  const apiKey = (options?.apiKeyOverride ?? s.llmApiKey).trim();
  const model = (options?.modelOverride ?? s.llmModel).trim();

  if (!baseUrl || !model) {
    throw new Error('请先在设置中填写有效的 Base URL 与模型名称');
  }
  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    throw new Error('请先在设置中配置 API Key');
  }

  const endpoint = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) {
    headers['Authorization'] = `Bearer ${apiKey}`;
  }

  const useStream = Boolean(options?.stream);
  const maxTokens = options?.maxTokens ?? (options?.expectJson ? 8192 : undefined);
  const hasImages = messages.some(
    (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url')
  );

  const sendRequest = (
    payloadMessages: ChatMessage[],
    withJsonFormat: boolean,
    tokenLimit: number | undefined = maxTokens
  ) =>
    proxyFetch(endpoint, {
      method: 'POST',
      headers,
      signal: options?.signal,
      body: JSON.stringify({
        model,
        messages: payloadMessages,
        temperature: options?.temperature ?? 0.4,
        stream: useStream,
        ...(tokenLimit ? { max_tokens: tokenLimit } : {}),
        ...(withJsonFormat ? { response_format: { type: 'json_object' } } : {}),
      }),
    });

  let resp = await sendRequest(messages, Boolean(options?.expectJson), maxTokens);
  if (!resp.ok && (resp.status === 400 || resp.status === 415 || resp.status === 422)) {
    if (hasImages) {
      // 先尝试保留图片并把超长 max_tokens 降到 8192（部分网关/模型不支持 >8192）
      const fallbackCap = maxTokens && maxTokens > 8192 ? 8192 : maxTokens;
      resp = await sendRequest(messages, false, fallbackCap);
      if (!resp.ok && (resp.status === 400 || resp.status === 415 || resp.status === 422)) {
        console.info('[PPTer] 当前模型可能不支持图片输入，已自动降级为纯文本视觉描述模式');
        const textOnly = flattenMessagesToText(messages);
        // 纯文本降级优先保留 8192 上限，防止中转站退回 2048/4096 造成长 JSON 截断
        resp = await sendRequest(textOnly, Boolean(options?.expectJson), fallbackCap ?? 8192);
        if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
          resp = await sendRequest(textOnly, false, fallbackCap ?? 8192);
        }
        if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
          resp = await sendRequest(textOnly, false, undefined);
        }
      }
    } else {
      // 纯文本请求遇到 400/422：若传了 >8192 先降级到 8192，仍失败再去掉 response_format / max_tokens
      const fallbackCap = maxTokens && maxTokens > 8192 ? 8192 : undefined;
      if (fallbackCap) {
        resp = await sendRequest(messages, Boolean(options?.expectJson), fallbackCap);
      }
      if (!resp.ok && options?.expectJson && (resp.status === 400 || resp.status === 422)) {
        resp = await sendRequest(messages, false, fallbackCap ?? 8192);
      }
      if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
        resp = await sendRequest(messages, false, undefined);
      }
    }
  }

  if (!resp.ok) {
    const errMsg = await readErrorMessage(resp);
    throw new Error(`LLM 请求失败 (${resp.status}): ${errMsg}`);
  }

  const contentType = (resp.headers.get('content-type') || '').toLowerCase();
  if (!useStream || !resp.body || contentType.includes('application/json')) {
    const data = await resp.json();
    return extractAssistantTextFromJsonBody(data);
  }

  const reader = resp.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let rawReceived = '';
  let fullText = '';
  let sawSseDataLine = false;

  const processLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    sawSseDataLine = true;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;
    try {
      const json = JSON.parse(payload);
      const delta = extractAssistantTextFromJsonBody(json);
      if (delta) {
        fullText += delta;
        options?.onToken?.(fullText);
      }
    } catch {
      // ignore partial JSON chunk
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = decoder.decode(value, { stream: true });
    rawReceived += chunk;
    buffer += chunk;

    const lines = buffer.split(/\r?\n/);
    buffer = lines.pop() ?? '';
    for (const line of lines) {
      processLine(line);
    }
  }

  const tail = decoder.decode();
  if (tail) {
    rawReceived += tail;
    buffer += tail;
  }
  if (buffer.trim()) {
    processLine(buffer);
  }

  // 若服务端忽略 stream:true 直接返回了完整 JSON 文本（无 data: 前缀）
  if (!sawSseDataLine && rawReceived.trim().startsWith('{')) {
    try {
      const json = JSON.parse(rawReceived);
      const text = extractAssistantTextFromJsonBody(json);
      if (text) return text;
    } catch {
      // fallback to rawReceived
    }
  }

  return fullText || rawReceived;
}

function safeParseToolArgs(rawArgs: string): Record<string, unknown> {
  if (!rawArgs || typeof rawArgs !== 'string') return {};
  try {
    return JSON.parse(rawArgs) as Record<string, unknown>;
  } catch {
    try {
      return extractJsonFromLLMText<Record<string, unknown>>(rawArgs);
    } catch {
      return {};
    }
  }
}

/**
 * 多轮 OpenAI tool_calls Agent 执行循环：
 * 若上游模型或网关不支持 tools 参数（400/404/415/422），自动平滑回退到 callChatCompletion 单轮生成
 */
export async function callChatCompletionWithTools(
  messages: ChatMessage[],
  tools: AgentToolDefinition[],
  toolCtx: AgentToolExecutionContext,
  options?: {
    temperature?: number;
    expectJson?: boolean;
    signal?: AbortSignal;
    maxTokens?: number;
    maxRounds?: number;
    onToolEvent?: (log: AgentToolCallLog) => void;
  }
): Promise<string> {
  if (!tools || tools.length === 0) {
    return callChatCompletion(messages, {
      temperature: options?.temperature,
      expectJson: options?.expectJson,
      signal: options?.signal,
      maxTokens: options?.maxTokens,
      stream: true,
    });
  }

  const s = useSettingsStore.getState();
  const baseUrl = normalizeBaseUrl(s.llmBaseUrl);
  const apiKey = s.llmApiKey.trim();
  const model = s.llmModel.trim();

  if (!baseUrl || !model) {
    throw new Error('请先在设置中填写有效的 Base URL 与模型名称');
  }
  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    throw new Error('请先在设置中配置 API Key');
  }

  const endpoint = `${baseUrl}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  const maxRounds = options?.maxRounds ?? 2;
  const maxTokens = options?.maxTokens ?? 8192;
  let conversation: ChatMessage[] = [...messages];

  for (let round = 0; round < maxRounds; round++) {
    const hasImages = conversation.some(
      (m) => Array.isArray(m.content) && m.content.some((p) => p.type === 'image_url')
    );

    const postRound = (payloadMsgs: ChatMessage[], withTools: boolean, cap?: number) =>
      proxyFetch(endpoint, {
        method: 'POST',
        headers,
        signal: options?.signal,
        body: JSON.stringify({
          model,
          messages: payloadMsgs,
          temperature: options?.temperature ?? 0.55,
          stream: false,
          ...(cap ? { max_tokens: cap } : {}),
          ...(withTools ? { tools, tool_choice: 'auto' } : {}),
          ...(!withTools && options?.expectJson ? { response_format: { type: 'json_object' } } : {}),
        }),
      });

    let resp = await postRound(conversation, true, maxTokens);
    if (!resp.ok && (resp.status === 400 || resp.status === 404 || resp.status === 415 || resp.status === 422)) {
      if (hasImages) {
        const textOnly = flattenMessagesToText(conversation);
        resp = await postRound(textOnly, true, maxTokens);
        if (resp.ok) conversation = textOnly;
      }
      if (!resp.ok && (resp.status === 400 || resp.status === 404 || resp.status === 415 || resp.status === 422)) {
        // 模型/网关不支持 Function Calling，无感降级回标准单轮流式生成
        console.info('[PPTer] 当前模型不支持原生 tool_calls，已自动平滑切换回单轮流式生成模式');
        return callChatCompletion(messages, {
          temperature: options?.temperature,
          expectJson: options?.expectJson,
          signal: options?.signal,
          maxTokens,
          stream: true,
        });
      }
    }

    if (!resp.ok) {
      const errMsg = await readErrorMessage(resp);
      throw new Error(`LLM 请求失败 (${resp.status}): ${errMsg}`);
    }

    const body = (await resp.json()) as {
      choices?: Array<{
        message?: {
          role?: string;
          content?: unknown;
          tool_calls?: OpenAIToolCall[];
        };
      }>;
    };

    const msg = body?.choices?.[0]?.message;
    const toolCalls = Array.isArray(msg?.tool_calls) ? msg!.tool_calls : [];

    if (toolCalls.length === 0) {
      const text = extractAssistantTextFromJsonBody(body);
      if (text) return text;
      // 若工具调用后最终文本为空，主动流式收束发一轮纯 JSON 总结请求
      return callChatCompletion(conversation, {
        temperature: options?.temperature,
        expectJson: options?.expectJson,
        signal: options?.signal,
        maxTokens,
        stream: true,
      });
    }

    const assistantText = extractTextFromContent(msg?.content);
    conversation.push({
      role: 'assistant',
      content: assistantText || '',
      tool_calls: toolCalls,
    });

    for (const tc of toolCalls) {
      const fnName = tc.function?.name || 'unknown_tool';
      const logId = tc.id || `tc_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
      const label = getToolDisplayLabel(fnName);

      options?.onToolEvent?.({
        id: logId,
        toolName: fnName,
        label,
        summary: '执行中...',
        status: 'running',
      });

      const args = safeParseToolArgs(tc.function?.arguments || '{}');
      let toolOutput: unknown;
      let toolSummary = '已完成';
      let status: 'done' | 'error' = 'done';

      try {
        const res = executeAgentTool(fnName, args, toolCtx);
        toolOutput = res.output;
        toolSummary = res.summary;
      } catch (err) {
        status = 'error';
        toolSummary = (err as Error).message || '执行出错';
        toolOutput = { error: toolSummary };
      }

      options?.onToolEvent?.({
        id: logId,
        toolName: fnName,
        label,
        summary: toolSummary,
        status,
      });

      conversation.push({
        role: 'tool',
        tool_call_id: tc.id,
        name: fnName,
        content: JSON.stringify(toolOutput),
      });
    }
  }

  // 若跑满 maxRounds 仍在调工具，最后一次不带 tools 强制收束输出最终 JSON
  return callChatCompletion(
    [
      ...conversation,
      {
        role: 'user',
        content: '工具检索与自检已完成，请立即输出最终合法纯 JSON（以 { 开头、} 结尾）。',
      },
    ],
    {
      temperature: options?.temperature ?? 0.4,
      expectJson: options?.expectJson,
      signal: options?.signal,
      maxTokens,
      stream: true,
    }
  );
}

export async function testLlmConnection(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
}): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = Date.now();
  try {
    const reply = await callChatCompletion(
      [{ role: 'user', content: 'Reply with OK only.' }],
      {
        baseUrlOverride: params.baseUrl,
        apiKeyOverride: params.apiKey,
        modelOverride: params.model,
        maxTokens: 12,
        temperature: 0,
      }
    );
    return {
      ok: true,
      latencyMs: Date.now() - start,
      message: `连接成功 (${Date.now() - start}ms)：${reply.trim().slice(0, 32) || 'OK'}`,
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      message: (err as Error).message || '连接失败',
    };
  }
}

function formatSelectedChunks(materials: MaterialSource[]): string {
  const chunks = materials.flatMap((m) =>
    m.chunks
      .filter((c) => c.selected)
      .map((c) => ({ sourceName: m.name, ...c }))
  );
  if (chunks.length === 0) return '（用户未上传参考文档，请依据用户主题提示词进行专业构建）';
  return chunks
    .map(
      (c) =>
        `[chunkId: ${c.id}] 来源: ${c.sourceName} | ${c.title || c.pageOrSection || ''}\n关键指标: ${(c.keyMetrics || []).join(', ')}\n正文: ${c.content}`
    )
    .join('\n\n');
}

const VALID_ROLES = new Set<SlideRoleType>([
  'cover',
  'agenda',
  'section',
  'content',
  'data',
  'comparison',
  'timeline',
  'summary',
  'ending',
]);

const VALID_VISUAL_ROLES = new Set<PlaceholderRole>([
  'background',
  'illustration',
  'data_visual',
  'photo',
  'diagram',
  'art_title',
  'ui_asset',
]);

const VALID_KIT_KEYS = new Set<AssetKitSlotKey>([
  'art_title',
  'cover_bg',
  'inner_bg',
  'card_frame',
  'title_ribbon',
  'metric_pill',
  'bottom_stage',
]);

export function synthesizePageBrief(slide: Partial<SlideOutlineItem>): string {
  if (typeof slide.pageBrief === 'string' && slide.pageBrief.trim()) {
    return slide.pageBrief.trim();
  }
  const parts: string[] = [];
  const takeaway = typeof slide.keyTakeaway === 'string' ? slide.keyTakeaway.trim() : '';
  if (takeaway) {
    parts.push(`本页旨在阐明：${takeaway.replace(/[。；;]+$/, '')}。`);
  }
  const cleanBullets = Array.isArray(slide.bullets)
    ? slide.bullets
        .map((b) => String(b).trim())
        .filter((b) => Boolean(b) && b !== '补充核心要点')
    : [];
  if (cleanBullets.length > 0) {
    parts.push(`页面将重点展开以下核心内容：${cleanBullets.join('；')}。`);
  }
  const strategy =
    typeof slide.presentationStrategy === 'string' ? slide.presentationStrategy.trim() : '';
  if (strategy) {
    parts.push(`视觉呈现上拟采用「${strategy}」的方式进行结构化表达。`);
  }
  if (parts.length > 0) {
    return parts.join('');
  }
  const title = typeof slide.title === 'string' ? slide.title.trim() : '';
  return title ? `本页围绕「${title}」展开核心内容与数据展示。` : '';
}

function extractFallbackAnchorsFromBrief(brief: string, fallbackTitle: string): string[] {
  const sentences = brief
    .split(/[。！？;\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6);
  if (sentences.length > 0) {
    return sentences.slice(0, 4).map((s) => (s.length > 48 ? `${s.slice(0, 46)}…` : s));
  }
  return [fallbackTitle || '核心内容展示'];
}

function normalizeOutlineSlides(rawSlides: Array<Partial<SlideOutlineItem>>): SlideOutlineItem[] {
  return rawSlides.map((s, idx) => {
    const title = s.title || `第 ${idx + 1} 页`;
    const pageBrief = synthesizePageBrief(s);
    const firstSentence = pageBrief
      .split(/[。！？\n]+/)
      .map((seg) => seg.trim())
      .find(Boolean);
    const derivedTakeaway =
      typeof s.keyTakeaway === 'string' && s.keyTakeaway.trim()
        ? s.keyTakeaway.trim()
        : firstSentence
          ? firstSentence.slice(0, 60)
          : title;
    const rawBullets = Array.isArray(s.bullets)
      ? s.bullets.map((b) => String(b).trim()).filter(Boolean)
      : [];
    const bullets =
      rawBullets.length > 0 ? rawBullets : extractFallbackAnchorsFromBrief(pageBrief, title);

    return {
      id: s.id || `out_${idx + 1}`,
      order: idx,
      roleType: s.roleType && VALID_ROLES.has(s.roleType) ? s.roleType : idx === 0 ? 'cover' : 'content',
      chapterLabel:
        typeof s.chapterLabel === 'string' && s.chapterLabel.trim()
          ? s.chapterLabel.trim()
          : undefined,
      title,
      subtitle: s.subtitle || '',
      pageBrief,
      keyTakeaway: derivedTakeaway,
      bullets,
      boundChunkIds: Array.isArray(s.boundChunkIds) ? s.boundChunkIds.map(String) : [],
      visualHints:
        Array.isArray(s.visualHints) && s.visualHints.length > 0
          ? s.visualHints.map((h) => ({
              role: h.role && VALID_VISUAL_ROLES.has(h.role) ? h.role : 'illustration',
              description: h.description || '契合本页主题的极简商业视觉插图',
              suggestedDataBinding: h.suggestedDataBinding,
            }))
          : [
              {
                role: idx === 0 ? 'background' : 'illustration',
                description: `${title} 视觉配图`,
              },
            ],
      speakerNotes: s.speakerNotes || '',
      presentationStrategy:
        typeof s.presentationStrategy === 'string' && s.presentationStrategy.trim()
          ? s.presentationStrategy.trim()
          : undefined,
      templateSlideNumber:
        typeof s.templateSlideNumber === 'number' &&
        Number.isInteger(s.templateSlideNumber) &&
        s.templateSlideNumber > 0
          ? s.templateSlideNumber
          : undefined,
      templateLayoutNote:
        typeof s.templateLayoutNote === 'string' && s.templateLayoutNote.trim()
          ? s.templateLayoutNote.trim()
          : undefined,
    };
  });
}

function inferRoleFromHeading(heading: string, idx: number, total: number): SlideRoleType {
  const h = heading.toLowerCase();
  if (idx === 0 || /封面|cover|title/.test(h)) return 'cover';
  if (idx === total - 1 || /致谢|结尾|感谢|ending|q&a/.test(h)) return 'ending';
  if (/目录|议程|agenda|outline/.test(h)) return 'agenda';
  if (/数据|指标|营收|财务|市场|规模|data|roi/.test(h)) return 'data';
  if (/对比|竞品|优势|vs|comparison/.test(h)) return 'comparison';
  if (/规划|路线|计划|里程碑|timeline|roadmap/.test(h)) return 'timeline';
  if (/总结|结论|决策|展望|summary/.test(h)) return 'summary';
  return 'content';
}

/**
 * 兜底解析：当模型或中转站仍输出 Markdown 分页大纲（如 `# 标题` + `## P1 ...`）时，自动结构化转为 SlideOutlineItem[]
 */
export function parseMarkdownOutlineFallback(raw: string): {
  deckTitle: string;
  narrativeArcSummary: string;
  slides: SlideOutlineItem[];
} | null {
  const cleaned = raw.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const lines = cleaned.split(/\r?\n/);

  let deckTitle = '';
  let narrativeArcSummary = '';
  const rawSections: Array<{ heading: string; bodyLines: string[] }> = [];
  let current: { heading: string; bodyLines: string[] } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    const h1 = line.match(/^#\s+(.+)$/);
    if (h1 && !deckTitle) {
      deckTitle = h1[1].replace(/\*\*/g, '').trim();
      continue;
    }

    const slideHeader =
      line.match(/^#{2,3}\s+(.+)$/) ||
      line.match(/^(?:\*\*)?(?:P\d+|第\s*\d+\s*页|Slide\s*\d+)\s*[:：|｜.\-—]\s*(.+)$/i);

    if (slideHeader) {
      if (current) rawSections.push(current);
      current = { heading: slideHeader[1].replace(/\*\*/g, '').trim(), bodyLines: [] };
      continue;
    }

    if (current) {
      current.bodyLines.push(line);
    } else if (!narrativeArcSummary && line.length > 6) {
      narrativeArcSummary = line.replace(/\*\*/g, '').slice(0, 120);
    }
  }
  if (current) rawSections.push(current);

  if (rawSections.length < 2) return null;

  const slides: SlideOutlineItem[] = rawSections.map((sec, idx) => {
    const roleType = inferRoleFromHeading(sec.heading, idx, rawSections.length);
    const cleanHeading = sec.heading
      .replace(/^(?:P\d+|第\s*\d+\s*页|Slide\s*\d+)\s*[:：|｜.\-—]*\s*/i, '')
      .trim();

    let title = cleanHeading || `第 ${idx + 1} 页`;
    let subtitle = '';
    let keyTakeaway = '';
    const bullets: string[] = [];

    for (const bLine of sec.bodyLines) {
      const stripped = bLine.replace(/^[-*•\d.]+\s*/, '').trim();
      if (!stripped) continue;

      const titleMatch = stripped.match(/^(?:\*\*)?(?:主标题|标题)(?:\*\*)?\s*[:：]\s*(.+)$/);
      if (titleMatch) {
        title = titleMatch[1].replace(/\*\*/g, '').trim();
        continue;
      }

      const subMatch = stripped.match(/^(?:\*\*)?(?:副标题)(?:\*\*)?\s*[:：]\s*(.+)$/);
      if (subMatch) {
        subtitle = subMatch[1].replace(/\*\*/g, '').trim();
        continue;
      }

      const takeawayMatch = stripped.match(
        /^(?:\*\*)?(?:一句话主张|核心观点|核心结论|核心主张|金句)(?:\*\*)?\s*[:：]\s*(.+)$/
      );
      if (takeawayMatch) {
        keyTakeaway = takeawayMatch[1].replace(/\*\*/g, '').trim();
        continue;
      }

      bullets.push(stripped.replace(/\*\*/g, ''));
    }

    if (!keyTakeaway) {
      keyTakeaway = bullets[0] || title;
    }

    const rawParagraphs = sec.bodyLines
      .map((l) => l.replace(/^[-*•\d.]+\s*/, '').replace(/\*\*/g, '').trim())
      .filter(Boolean);
    const pageBrief =
      rawParagraphs.length > 0
        ? rawParagraphs.join(' ')
        : synthesizePageBrief({ title, keyTakeaway, bullets });

    return {
      id: `out_${idx + 1}`,
      order: idx,
      roleType,
      title,
      subtitle,
      pageBrief,
      keyTakeaway,
      bullets: bullets.length > 0 ? bullets.slice(0, 5) : [title],
      boundChunkIds: [],
      visualHints: [
        {
          role:
            roleType === 'cover' || roleType === 'ending'
              ? 'background'
              : roleType === 'data'
                ? 'data_visual'
                : 'illustration',
          description: `${title} 主题视觉配图`,
        },
      ],
      speakerNotes: '',
    };
  });

  return {
    deckTitle: deckTitle || slides[0]?.title || 'AI 演示文稿',
    narrativeArcSummary: narrativeArcSummary || '已自动将模型生成的大纲解析为可编辑结构化页面',
    slides,
  };
}

export async function streamRealOutlineGeneration(
  materials: MaterialSource[],
  preferences: GenerationPreferences,
  onSlide: (deckTitle: string, narrativeSummary: string, slide: SlideOutlineItem) => void,
  signal?: AbortSignal,
  theme?: ThemeConfig,
  onVisualDirection?: (vd: DeckVisualDirection) => void
): Promise<void> {
  const formattedMaterials = formatSelectedChunks(materials);
  const userPrompt = buildOutlineUserPrompt(formattedMaterials, preferences, theme);

  let deckTitle = preferences.prompt.slice(0, 28) || 'AI 演示文稿';
  let summary = '基于所选资料自动规划的结构化演示逻辑';
  let slides: SlideOutlineItem[] = [];
  let rawVisualDirection: Partial<DeckVisualDirection> | undefined;
  let lastError: unknown = null;

  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal?.aborted) break;
    const retryHint =
      attempt === 1
        ? '\n\n【格式纠错重试强调】请务必输出完整闭合的纯 JSON（以 { 开头、以 } 结尾），字符串内部严禁出现英文半角双引号 "（改用中文引号「」），确保每页完整闭合不被截断！'
        : '';
    try {
      const raw = await callChatCompletion(
        [
          { role: 'system', content: OUTLINE_SYSTEM_PROMPT },
          {
            role: 'user',
            content: buildMultimodalUserContent(
              `${userPrompt}${retryHint}`,
              theme?.referenceImages
            ),
          },
        ],
        {
          stream: true,
          expectJson: attempt === 0,
          signal,
          temperature: attempt === 0 ? 0.35 : 0.25,
          maxTokens: 12288,
        }
      );

      try {
        const parsed = extractJsonFromLLMText<{
          deckTitle?: string;
          narrativeArcSummary?: string;
          visualDirection?: Partial<DeckVisualDirection>;
          slides?: Array<Partial<SlideOutlineItem>>;
        }>(raw);
        deckTitle = parsed.deckTitle || deckTitle;
        summary = parsed.narrativeArcSummary || summary;
        rawVisualDirection = parsed.visualDirection;
        slides = normalizeOutlineSlides(parsed.slides || []);
      } catch (jsonErr) {
        const mdParsed = parseMarkdownOutlineFallback(raw);
        if (!mdParsed || mdParsed.slides.length === 0) {
          throw jsonErr;
        }
        deckTitle = mdParsed.deckTitle;
        summary = mdParsed.narrativeArcSummary;
        slides = mdParsed.slides;
      }

      if (slides.length > 0) {
        lastError = null;
        break;
      }
      lastError = new Error('模型未返回有效的大纲页面列表');
    } catch (err) {
      if ((err as Error).name === 'AbortError') throw err;
      lastError = err;
      if (attempt === 0) {
        console.warn('[PPTer] 第 1 次大纲解析失败，正在自动重试一次:', (err as Error)?.message);
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }

  if (signal?.aborted) return;

  if (slides.length === 0) {
    throw (lastError as Error) || new Error('模型未返回有效的大纲页面列表');
  }

  if (preferences.designMode !== 'minimal-classic') {
    const fallbackVd = inferFallbackVisualDirection(
      deckTitle,
      formattedMaterials,
      preferences,
      theme
    );
    const mergedVd: DeckVisualDirection = {
      ...fallbackVd,
      ...(rawVisualDirection || {}),
      palette: {
        ...fallbackVd.palette,
        ...(rawVisualDirection?.palette || {}),
      },
      chapterNav:
        Array.isArray(rawVisualDirection?.chapterNav) && rawVisualDirection.chapterNav.length >= 2
          ? rawVisualDirection.chapterNav.map(String).slice(0, 7)
          : fallbackVd.chapterNav,
    };
    onVisualDirection?.(mergedVd);

    const navList = mergedVd.chapterNav;
    slides = slides.map((s, idx) => ({
      ...s,
      chapterLabel:
        s.chapterLabel ||
        navList[
          Math.min(
            navList.length - 1,
            Math.max(0, Math.floor((Math.max(0, idx - 1) / Math.max(1, slides.length - 2)) * navList.length))
          )
        ],
    }));
  }

  for (const slide of slides) {
    onSlide(deckTitle, summary, slide);
  }
}

export async function refineRealOutlineWithAI(
  outline: DeckOutline,
  instruction: string,
  targetSlideId?: string
): Promise<DeckOutline> {
  const raw = await callChatCompletion(
    [
      { role: 'system', content: OUTLINE_REFINE_SYSTEM_PROMPT },
      {
        role: 'user',
        content: buildOutlineRefineUserPrompt(outline, instruction, targetSlideId),
      },
    ],
    { expectJson: true, temperature: 0.3 }
  );

  const parsed = extractJsonFromLLMText<Partial<DeckOutline>>(raw);
  return {
    id: outline.id,
    deckTitle: parsed.deckTitle || outline.deckTitle,
    narrativeArcSummary: parsed.narrativeArcSummary || outline.narrativeArcSummary,
    slides: normalizeOutlineSlides(parsed.slides || outline.slides),
    confirmedAt: outline.confirmedAt,
  };
}

interface RawLLMSlidePayload {
  slide?: RawLLMSlidePayload;
  slides?: RawLLMSlidePayload[];
  background?: {
    type?: 'solid' | 'gradient' | 'image_placeholder';
    solidColor?: string;
    prompt?: string;
    assetKitKey?: AssetKitSlotKey;
  };
  elements?: Array<{
    id?: string;
    type: 'text' | 'shape' | 'image' | 'table' | 'chart' | 'svg';
    name?: string;
    x: number;
    y: number;
    width: number;
    height: number;
    zIndex?: number;
    opacity?: number;
    text?: string;
    fontFamily?: string;
    fontSize?: number;
    fontWeight?: 'normal' | 'medium' | 'semibold' | 'bold';
    lineHeight?: number;
    letterSpacing?: number;
    color?: string;
    textAlign?: 'left' | 'center' | 'right' | 'justify';
    verticalAlign?: 'top' | 'middle' | 'bottom';
    padding?: { top?: number; right?: number; bottom?: number; left?: number };
    fillColor?: string;
    borderColor?: string;
    borderWidth?: number;
    cornerRadius?: number;
    shadow?: 'none' | 'sm' | 'md';
    shapeKind?: 'rect' | 'rounded_rect' | 'ellipse' | 'line' | 'arrow' | 'triangle';
    strokeColor?: string;
    strokeWidth?: number;
    svgCode?: string;
    svg?: string;
    caption?: string;
    placeholderRole?: PlaceholderRole;
    assetKitKey?: AssetKitSlotKey;
    prompt?: string;
    boundDataContext?: string[];
    rows?: Array<{ cells: Array<{ text: string; isHeader?: boolean; align?: 'left' | 'center' | 'right' }> }>;
    chartKind?: 'bar' | 'line' | 'pie' | 'donut';
    title?: string;
    labels?: string[];
    series?: Array<{ name: string; data: number[] }>;
  }>;
}

function hydrateSlideFromLLMJson(
  rawInput: RawLLMSlidePayload,
  item: SlideOutlineItem,
  theme: ThemeConfig,
  chunksMap: Map<string, MaterialChunk>,
  options?: {
    designMode?: DesignMode;
    assetKit?: DeckAssetKit;
    visualDirection?: DeckVisualDirection;
  }
): Slide {
  const isCompetitionKit = options?.designMode !== 'minimal-classic';
  const kitAssets = options?.assetKit?.assets;
  const hiColor = options?.visualDirection?.palette?.highlight || theme.colors.accent;
  const raw = rawInput.slide ?? rawInput.slides?.[0] ?? rawInput;
  const boundChunks = item.boundChunkIds
    .map((id) => chunksMap.get(id))
    .filter((c): c is MaterialChunk => Boolean(c));
  const fallbackData = Array.from(
    new Set([
      ...boundChunks.flatMap((c) => c.keyMetrics ?? []),
      ...item.visualHints.map((h) => h.suggestedDataBinding).filter((v): v is string => Boolean(v)),
    ])
  );

  let imageSlotIndex = 0;
  const parsedElements: SlideElement[] = (raw.elements || [])
    .map((el, idx): SlideElement | null => {
      const id = el.id || `${item.id}_el_${idx + 1}`;
      const defaultZ =
        el.type === 'shape'
          ? 4 + idx
          : el.type === 'svg'
            ? 18 + (idx % 8)
            : el.type === 'image'
              ? 20 + idx
              : el.type === 'table' || el.type === 'chart'
                ? 30 + idx
                : 40 + idx;

      const base = {
        id,
        name: el.name || `元素 ${idx + 1}`,
        x: Number(el.x ?? 60),
        y: Number(el.y ?? 80),
        width: Number(el.width ?? 360),
        height: Number(el.height ?? 120),
        rotation: 0,
        zIndex: Number.isFinite(el.zIndex) ? Number(el.zIndex) : defaultZ,
        opacity: typeof el.opacity === 'number' ? Math.max(0.05, Math.min(1, el.opacity)) : 1,
        locked: false,
        hidden: false,
      };

      if (el.type === 'svg' || (!el.type && (el.svgCode || el.svg))) {
        if (isCompetitionKit) return null; // 国赛高定模式禁用手绘 SVG
        const cleanedSvg = sanitizeSvgCode(el.svgCode || el.svg || '');
        if (!cleanedSvg) return null;
        const svgEl: SvgElement = {
          ...base,
          type: 'svg',
          svgCode: cleanedSvg,
          caption: el.caption,
        };
        return svgEl;
      }

    if (el.type === 'text') {
      const text = el.text || '';
      const hasCardChrome = Boolean(
        (el.fillColor && el.fillColor !== 'transparent') || (el.borderWidth ?? 0) > 0
      );
      const defaultPad = hasCardChrome
        ? { top: 14, right: 18, bottom: 14, left: 18 }
        : { top: 2, right: 4, bottom: 2, left: 4 };

      return {
        ...base,
        type: 'text',
        content: plainTextToTipTapDoc(text, hiColor),
        plainTextFallback: text,
        textStyle: {
          fontFamily:
            el.fontFamily ||
            ((el.fontSize ?? 18) >= 26 ? theme.typography.headingFont : theme.typography.bodyFont),
          fontSize: el.fontSize ?? 18,
          fontWeight: el.fontWeight ?? 'normal',
          color:
            el.color ||
            ((item.roleType === 'cover' || item.roleType === 'ending') && !isCompetitionKit
              ? '#ffffff'
              : theme.colors.textPrimary),
          lineHeight: el.lineHeight ?? 1.45,
          letterSpacing: el.letterSpacing,
          textAlign: el.textAlign || 'left',
          verticalAlign: el.verticalAlign || 'top',
          padding: {
            top: el.padding?.top ?? defaultPad.top,
            right: el.padding?.right ?? defaultPad.right,
            bottom: el.padding?.bottom ?? defaultPad.bottom,
            left: el.padding?.left ?? defaultPad.left,
          },
          autoFit: 'shrink_text',
        },
        fillColor: el.fillColor,
        borderColor: el.borderColor,
        borderWidth: el.borderWidth,
        cornerRadius: el.cornerRadius ?? (hasCardChrome ? theme.visualStyle.defaultCornerRadius : undefined),
        shadow: el.shadow,
      };
    }

    if (el.type === 'shape') {
      return {
        ...base,
        type: 'shape',
        shapeKind: el.shapeKind || 'rounded_rect',
        fillColor: el.fillColor || theme.colors.surface,
        strokeColor: el.strokeColor || 'transparent',
        strokeWidth: el.strokeWidth ?? 0,
        cornerRadius: el.cornerRadius ?? theme.visualStyle.defaultCornerRadius,
        shadow: el.shadow,
      };
    }

    if (el.type === 'table' && Array.isArray(el.rows)) {
      return {
        ...base,
        type: 'table',
        rows: el.rows,
        borderColor: theme.colors.border,
        headerFillColor: theme.colors.primary,
      };
    }

    if (el.type === 'chart' && Array.isArray(el.labels) && Array.isArray(el.series)) {
      return {
        ...base,
        type: 'chart',
        chartKind: el.chartKind || 'bar',
        title: el.title || item.title,
        labels: el.labels,
        series: el.series.map((s, sIdx) => ({
          ...s,
          color: sIdx === 0 ? theme.colors.accent : theme.colors.primary,
        })),
        showLegend: true,
      };
    }

    const validKitKey =
      el.assetKitKey && VALID_KIT_KEYS.has(el.assetKitKey) ? el.assetKitKey : undefined;
    const readyKitAsset = validKitKey ? kitAssets?.[validKitKey] : undefined;

    if (validKitKey) {
      const role: PlaceholderRole = validKitKey === 'art_title' ? 'art_title' : 'ui_asset';
      const prompt = el.prompt || KIT_ASSET_LABELS[validKitKey];
      const fit = validKitKey === 'art_title' ? ('contain' as const) : ('fill' as const);
      const kitEl: ImageElement = {
        ...base,
        type: 'image',
        assetKitKey: validKitKey,
        sourceMode: readyKitAsset ? 'ai_generated' : 'placeholder',
        placeholderMeta: {
          role,
          prompt,
          styleHint: theme.visualStyle.stylePromptSuffix,
          boundDataContext:
            validKitKey === 'art_title' && options?.visualDirection?.artTitleText
              ? [options.visualDirection.artTitleText]
              : [],
          boundChunkIds: [],
          aspectRatioLabel: computeAspectRatioLabel(base.width, base.height),
        },
        generationStatus: readyKitAsset ? 'completed' : 'idle',
        progress: readyKitAsset ? 100 : undefined,
        imageUrl: readyKitAsset?.url,
        candidates: readyKitAsset
          ? [
              {
                id: `kit_${validKitKey}_${Date.now()}`,
                url: readyKitAsset.url,
                promptUsed: prompt,
                width: readyKitAsset.width,
                height: readyKitAsset.height,
                createdAt: readyKitAsset.updatedAt,
              },
            ]
          : [],
        crop: { objectFit: fit, focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
        cornerRadius: 0,
        overlay: { enabled: false, color: '#09090b', opacity: 0.35 },
      };
      return kitEl;
    }

    // Default or per-slide 'image' placeholder
    const hintForSlot =
      item.visualHints.length > 0
        ? item.visualHints[imageSlotIndex % item.visualHints.length]
        : undefined;
    imageSlotIndex += 1;

    const role: PlaceholderRole =
      el.placeholderRole && VALID_VISUAL_ROLES.has(el.placeholderRole)
        ? el.placeholderRole
        : hintForSlot?.role || 'illustration';
    // data_visual / diagram 保留 LLM 指定的精炼数据或节点标签（仅 data_visual 缺失时兜底引用本页指标）；纯背景/摄影不强塞全页指标
    const boundDataForSlot =
      role === 'data_visual'
        ? el.boundDataContext?.length
          ? el.boundDataContext
          : fallbackData
        : role === 'diagram'
          ? el.boundDataContext ?? []
          : role === 'art_title' && options?.visualDirection?.artTitleText
            ? [options.visualDirection.artTitleText]
            : [];
    const imgEl: ImageElement = {
      ...base,
      type: 'image',
      sourceMode: 'placeholder',
      placeholderMeta: {
        role,
        prompt: el.prompt || hintForSlot?.description || `${item.title} 主题视觉配图 #${imageSlotIndex}`,
        styleHint: theme.visualStyle.stylePromptSuffix,
        boundDataContext: boundDataForSlot,
        boundChunkIds: role === 'data_visual' || role === 'diagram' ? item.boundChunkIds : [],
        aspectRatioLabel: computeAspectRatioLabel(base.width, base.height),
      },
      generationStatus: 'idle',
      candidates: [],
      crop: {
        objectFit:
          role === 'data_visual' || role === 'diagram' || role === 'art_title'
            ? 'contain'
            : role === 'ui_asset'
              ? 'fill'
              : 'cover',
        focalPointX: 0.5,
        focalPointY: 0.5,
        scale: 1,
      },
      cornerRadius: role === 'ui_asset' || role === 'art_title' ? 0 : theme.visualStyle.defaultCornerRadius,
      overlay: { enabled: false, color: '#09090b', opacity: 0.35 },
    };
    return imgEl;
  })
    .filter((el): el is SlideElement => el !== null);

  let elements = parsedElements;
  if (isCompetitionKit && item.roleType !== 'cover' && item.roleType !== 'ending') {
    const chapters = options?.visualDirection?.chapterNav || [];
    if (chapters.length > 0 && !elements.some((e) => e.id.includes('_nav_bar'))) {
      elements = [...buildTopChapterNavElements(chapters, item.chapterLabel, theme, item.id), ...elements];
    }
  }

  if (elements.length === 0) {
    throw new Error('模型返回的页面 elements 为空');
  }

  const rawBgKitKey =
    raw.background?.assetKitKey && VALID_KIT_KEYS.has(raw.background.assetKitKey)
      ? raw.background.assetKitKey
      : isCompetitionKit
        ? item.roleType === 'cover' || item.roleType === 'ending'
          ? 'cover_bg'
          : 'inner_bg'
        : undefined;
  const readyBgAsset = rawBgKitKey ? kitAssets?.[rawBgKitKey] : undefined;

  const bgType =
    raw.background?.type === 'image_placeholder' || Boolean(rawBgKitKey)
      ? 'image_placeholder'
      : 'solid';
  const background =
    readyBgAsset
      ? {
          type: 'image' as const,
          solidColor: raw.background?.solidColor || theme.colors.background,
          imageSlot: {
            assetKitKey: rawBgKitKey,
            sourceMode: 'ai_generated' as const,
            placeholderMeta: {
              role: 'background' as const,
              prompt: raw.background?.prompt || (rawBgKitKey ? KIT_ASSET_LABELS[rawBgKitKey] : `${item.title} 背景`),
              styleHint: theme.visualStyle.stylePromptSuffix,
              boundDataContext: [],
              boundChunkIds: [],
              aspectRatioLabel: '16:9',
            },
            generationStatus: 'completed' as const,
            progress: 100,
            imageUrl: readyBgAsset.url,
            candidates: [
              {
                id: `kit_${rawBgKitKey}_${Date.now()}`,
                url: readyBgAsset.url,
                promptUsed: raw.background?.prompt || KIT_ASSET_LABELS[rawBgKitKey!],
                width: readyBgAsset.width,
                height: readyBgAsset.height,
                createdAt: readyBgAsset.updatedAt,
              },
            ],
            crop: { objectFit: 'cover' as const, focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
            cornerRadius: 0,
            overlay: { enabled: false, color: '#09090b', opacity: 0.25, blurPx: 0 },
          },
        }
      : bgType === 'image_placeholder'
        ? {
            type: 'image_placeholder' as const,
            solidColor: raw.background?.solidColor || theme.colors.primary,
            imageSlot: {
              ...(rawBgKitKey ? { assetKitKey: rawBgKitKey } : {}),
              sourceMode: 'placeholder' as const,
              placeholderMeta: {
                role: 'background' as const,
                prompt:
                  raw.background?.prompt ||
                  item.visualHints[0]?.description ||
                  `${item.title} 宽屏抽象背景图，保留文字排版留白`,
                styleHint: theme.visualStyle.stylePromptSuffix,
                boundDataContext: [],
                boundChunkIds: [],
                aspectRatioLabel: '16:9',
              },
              generationStatus: 'idle' as const,
              candidates: [],
              crop: { objectFit: 'cover' as const, focalPointX: 0.5, focalPointY: 0.5, scale: 1 },
              cornerRadius: 0,
              overlay: {
                enabled: !isCompetitionKit,
                color: '#09090b',
                opacity: 0.45,
                blurPx: 0,
              },
            },
          }
        : {
            type: 'solid' as const,
            solidColor: raw.background?.solidColor || theme.colors.background,
          };

  return normalizeSlideFromLLM({
    id: `slide_${item.id}`,
    outlineId: item.id,
    order: item.order,
    roleType: item.roleType,
    title: item.title,
    background,
    elements,
    speakerNotes: item.speakerNotes || '',
  });
}

function summarizeSlideComposition(slide: Slide): string {
  const counts = { shape: 0, text: 0, svg: 0, image: 0, table: 0, chart: 0 };
  let hasRightImage = false;
  for (const el of slide.elements) {
    counts[el.type] += 1;
    if (el.type === 'image' && el.x >= 520 && el.width >= 300) {
      hasRightImage = true;
    }
  }
  const parts: string[] = [];
  if (counts.shape > 0) parts.push(`${counts.shape}个容器/线条`);
  if (counts.svg > 0) parts.push(`${counts.svg}个SVG矢量图`);
  if (counts.image > 0) parts.push(`${counts.image}个AI配图占位${hasRightImage ? '(右侧)' : ''}`);
  if (counts.chart > 0) parts.push(`${counts.chart}个图表`);
  if (counts.table > 0) parts.push(`${counts.table}个表格`);
  return `第${slide.order + 1}页[${slide.roleType}] ${slide.title.slice(0, 14)}: ${parts.join('、') || '纯文本排版'}`;
}

function tokenizeForRelevance(text: string): string[] {
  const tokens: string[] = [];
  const clean = text.toLowerCase().trim();
  // ASCII words / numbers
  const ascii = clean.match(/[a-z0-9.+-]{2,}/g) || [];
  tokens.push(...ascii);
  // CJK 2-grams
  const cjk = clean.replace(/[^\u4e00-\u9fff]/g, '');
  for (let i = 0; i < cjk.length - 1; i++) {
    tokens.push(cjk.slice(i, i + 2));
  }
  return Array.from(new Set(tokens));
}

export function resolveRelevantFactsForSlide(
  item: SlideOutlineItem,
  chunksMap: Map<string, MaterialChunk>,
  allSelectedChunks: MaterialChunk[],
  maxChars = 2800
): string {
  const bound = item.boundChunkIds
    .map((id) => chunksMap.get(id))
    .filter((c): c is MaterialChunk => Boolean(c));

  const formatChunk = (c: MaterialChunk, tag: string) =>
    `[${tag}] ${c.title || c.pageOrSection || '资料片段'}：${c.content}${
      c.keyMetrics && c.keyMetrics.length > 0 ? `（关键指标：${c.keyMetrics.join('、')}）` : ''
    }`;

  const boundTextLen = bound.reduce((sum, c) => sum + c.content.length, 0);
  const picked: Array<{ chunk: MaterialChunk; tag: string }> = bound.map((c) => ({
    chunk: c,
    tag: '已绑定原文',
  }));

  if (boundTextLen < 200 && allSelectedChunks.length > 0) {
    const boundIdSet = new Set(bound.map((c) => c.id));
    const queryTokens = tokenizeForRelevance(
      `${item.title} ${item.pageBrief || ''} ${item.keyTakeaway} ${item.bullets.join(' ')} ${item.presentationStrategy || ''}`
    );
    const scored = allSelectedChunks
      .filter((c) => !boundIdSet.has(c.id))
      .map((c, idx) => {
        const hay = `${c.title || ''} ${c.content} ${(c.keyMetrics || []).join(' ')}`.toLowerCase();
        let score = 0;
        for (const tk of queryTokens) {
          if (hay.includes(tk)) score += tk.length >= 3 ? 2 : 1;
        }
        return { c, score, idx };
      })
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.idx - b.idx));

    for (const entry of scored.slice(0, 3)) {
      if (entry.score > 0 || picked.length < 2) {
        picked.push({
          chunk: entry.c,
          tag: entry.score > 0 ? '自动匹配原文' : '参考资料上下文',
        });
      }
    }
  }

  if (picked.length === 0) return '';
  let result = '';
  for (const p of picked) {
    const line = formatChunk(p.chunk, p.tag);
    if (result && result.length + line.length + 2 > maxChars) break;
    result += (result ? '\n\n' : '') + line.slice(0, maxChars);
  }
  return result;
}

export async function streamRealDeckLayoutGeneration(
  outline: DeckOutline,
  theme: ThemeConfig,
  materials: MaterialSource[],
  onSlideReady: (slide: Slide, index: number, total: number) => void,
  signal?: AbortSignal,
  onToolEvent?: (log: AgentToolCallLog) => void,
  options?: {
    designMode?: DesignMode;
    assetKit?: DeckAssetKit;
    visualDirection?: DeckVisualDirection;
  }
): Promise<void> {
  const isCompetitionKit = options?.designMode !== 'minimal-classic';
  const visualDirection = options?.visualDirection ?? outline.visualDirection ?? options?.assetKit?.visualDirection;
  const activeTools = isCompetitionKit
    ? PPT_LAYOUT_TOOL_DEFINITIONS.filter((t) => t.function.name !== 'build_svg_widget')
    : PPT_LAYOUT_TOOL_DEFINITIONS;

  const chunksMap = new Map<string, MaterialChunk>();
  const allSelectedChunks: MaterialChunk[] = [];
  for (const m of materials) {
    for (const c of m.chunks) {
      chunksMap.set(c.id, c);
      if (c.selected) allSelectedChunks.push(c);
    }
  }

  const total = outline.slides.length;
  const previousLayouts: string[] = [];

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) break;
    const item = outline.slides[i];
    const boundFacts = resolveRelevantFactsForSlide(item, chunksMap, allSelectedChunks);
    const deckContext = {
      deckTitle: outline.deckTitle,
      narrativeArcSummary: outline.narrativeArcSummary,
      prevTitle: outline.slides[i - 1]?.title,
      nextTitle: outline.slides[i + 1]?.title,
    };

    const userPrompt = isCompetitionKit
      ? buildCompetitionLayoutUserPrompt(
          item,
          i,
          total,
          boundFacts,
          theme,
          previousLayouts,
          deckContext,
          visualDirection
        )
      : buildLayoutUserPrompt(
          item,
          i,
          total,
          boundFacts,
          theme,
          previousLayouts,
          deckContext
        );
    const sysPrompt = isCompetitionKit ? COMPETITION_LAYOUT_SYSTEM_PROMPT : LAYOUT_SYSTEM_PROMPT;
    let generatedSlide: Slide | null = null;
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      if (signal?.aborted) break;
      try {
        const msgPayload: ChatMessage[] = [
          { role: 'system', content: sysPrompt },
          {
            role: 'user',
            content:
              attempt < 2
                ? buildMultimodalUserContent(userPrompt, theme.referenceImages)
                : `${userPrompt}\n\n【极简收束重试】请忽略复杂修辞，确保严禁未转义英文半角双引号并输出完整闭合纯 JSON。`,
          },
        ];
        const raw =
          attempt === 0
            ? await callChatCompletionWithTools(
                msgPayload,
                activeTools,
                { materials, theme },
                {
                  expectJson: true,
                  signal,
                  temperature: 0.65,
                  maxTokens: 8192,
                  maxRounds: 2,
                  onToolEvent,
                }
              )
            : await callChatCompletion(msgPayload, {
                expectJson: attempt === 1,
                stream: true,
                signal,
                temperature: attempt === 1 ? 0.5 : 0.3,
                maxTokens: 8192,
              });
        const parsed = extractJsonFromLLMText<RawLLMSlidePayload>(raw);
        generatedSlide = hydrateSlideFromLLMJson(parsed, item, theme, chunksMap, {
          designMode: options?.designMode,
          assetKit: options?.assetKit,
          visualDirection,
        });
        break;
      } catch (err) {
        if ((err as Error).name === 'AbortError') throw err;
        lastError = err;
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 700));
        }
      }
    }

    if (signal?.aborted) break;

    if (generatedSlide) {
      previousLayouts.push(summarizeSlideComposition(generatedSlide));
      onSlideReady(generatedSlide, i, total);
    } else {
      console.warn(
        `[PPTer] 第 ${i + 1} 页布局生成重试后仍失败，已切换多样化备选构图:`,
        (lastError as Error)?.message
      );
      if (i === 0 && (lastError as Error)?.message?.includes('LLM 请求失败')) {
        throw lastError;
      }
      const fallbackSlide = isCompetitionKit
        ? buildCompetitionSlideFromOutlineItem(item, theme, chunksMap, options?.assetKit)
        : buildSlideFromOutlineItem(item, theme, chunksMap);
      previousLayouts.push(summarizeSlideComposition(fallbackSlide));
      onSlideReady(fallbackSlide, i, total);
    }
  }
}

export async function relayoutRealSlideWithAI(slide: Slide, theme: ThemeConfig): Promise<Slide> {
  const raw = await callChatCompletion(
    [
      { role: 'system', content: RELAYOUT_SYSTEM_PROMPT },
      {
        role: 'user',
        content: buildMultimodalUserContent(
          buildRelayoutUserPrompt(slide, theme),
          theme.referenceImages
        ),
      },
    ],
    { temperature: 0.45 }
  );

  const updates = extractJsonFromLLMText<
    Array<{ id: string; x: number; y: number; width: number; height: number }>
  >(raw);
  const map = new Map(updates.map((u) => [u.id, u]));
  const nextElements = slide.elements.map((el) => {
    const u = map.get(el.id);
    if (!u) return el;
    return {
      ...el,
      x: Number(u.x),
      y: Number(u.y),
      width: Number(u.width),
      height: Number(u.height),
    };
  });

  return normalizeSlideFromLLM({
    ...slide,
    elements: nextElements,
    layoutDirtyForImageGen: true,
  });
}

export async function executeRealEditorInstruction(
  slide: Slide,
  instruction: string,
  deck: PresentationDeck,
  materials: MaterialSource[] = [],
  onToolEvent?: (log: AgentToolCallLog) => void
): Promise<{ slide: Slide; summary: string }> {
  let workingSlide = slide;
  let mutatedViaTool = false;

  const toolCtx: AgentToolExecutionContext = {
    materials,
    theme: deck.theme,
    get currentSlide() {
      return workingSlide;
    },
    onSlideMutated: (next) => {
      workingSlide = next;
      mutatedViaTool = true;
    },
  };

  const raw = await callChatCompletionWithTools(
    [
      { role: 'system', content: EDITOR_CHAT_SYSTEM_PROMPT },
      {
        role: 'user',
        content: buildMultimodalUserContent(
          buildEditorChatUserPrompt(slide, instruction, deck.title),
          deck.theme.referenceImages
        ),
      },
    ],
    PPT_EDITOR_TOOL_DEFINITIONS,
    toolCtx,
    { expectJson: true, temperature: 0.35, maxRounds: 4, onToolEvent }
  );

  // 若模型已通过 mutate_slide_elements 工具直接修改了画布，直接采用工具结果并用大模型答复作摘要
  if (mutatedViaTool) {
    let summaryText = raw.trim();
    try {
      const maybeJson = extractJsonFromLLMText<{ summary?: string }>(raw);
      if (maybeJson?.summary) summaryText = maybeJson.summary;
    } catch {
      // plain text explanation from model
    }
    return {
      slide: workingSlide,
      summary: summaryText || '已通过内置画布工具完成当前页叠层与元素优化。',
    };
  }

  const parsed = extractJsonFromLLMText<{
    summary?: string;
    updates?: Array<{
      id: string;
      x?: number;
      y?: number;
      width?: number;
      height?: number;
      text?: string;
      fontSize?: number;
      color?: string;
      prompt?: string;
    }>;
  }>(raw);

  const updateMap = new Map((parsed.updates || []).map((u) => [u.id, u]));
  const nextElements = slide.elements.map((el) => {
    const u = updateMap.get(el.id);
    if (!u) return el;
    const baseUpdated = {
      ...el,
      x: u.x ?? el.x,
      y: u.y ?? el.y,
      width: u.width ?? el.width,
      height: u.height ?? el.height,
    };
    if (baseUpdated.type === 'text') {
      return {
        ...baseUpdated,
        plainTextFallback: typeof u.text === 'string' ? u.text : baseUpdated.plainTextFallback,
        content: typeof u.text === 'string' ? plainTextToTipTapDoc(u.text) : baseUpdated.content,
        textStyle: {
          ...baseUpdated.textStyle,
          ...(typeof u.fontSize === 'number' ? { fontSize: u.fontSize } : {}),
          ...(typeof u.color === 'string' ? { color: u.color } : {}),
        },
      };
    }
    if (baseUpdated.type === 'image' && typeof u.prompt === 'string') {
      return {
        ...baseUpdated,
        placeholderMeta: {
          ...baseUpdated.placeholderMeta,
          prompt: u.prompt,
        },
      };
    }
    return baseUpdated;
  });

  return {
    slide: normalizeSlideFromLLM({ ...slide, elements: nextElements }),
    summary: parsed.summary || '已根据指令完成当前页优化。',
  };
}

export interface ResolvedAspectRatio {
  aspectRatio: '21:9' | '16:9' | '3:2' | '4:3' | '1:1' | '3:4' | '2:3' | '9:16';
  orientationLabel: string;
  preferredSize: string;
  openaiSize: '1536x1024' | '1024x1536' | '1024x1024';
  dalle3Size: '1792x1024' | '1024x1792' | '1024x1024';
  fallbackSize: '1024x1024';
}

export function resolveTargetAspectRatio(width: number, height: number): ResolvedAspectRatio {
  const ratio = width / Math.max(1, height);
  const candidates: Array<ResolvedAspectRatio & { targetRatio: number }> = [
    {
      aspectRatio: '21:9',
      targetRatio: 21 / 9,
      orientationLabel: 'ultra-wide landscape',
      preferredSize: '1536x640',
      openaiSize: '1536x1024',
      dalle3Size: '1792x1024',
      fallbackSize: '1024x1024',
    },
    {
      aspectRatio: '16:9',
      targetRatio: 16 / 9,
      orientationLabel: 'widescreen landscape',
      preferredSize: '1792x1024',
      openaiSize: '1536x1024',
      dalle3Size: '1792x1024',
      fallbackSize: '1024x1024',
    },
    {
      aspectRatio: '3:2',
      targetRatio: 3 / 2,
      orientationLabel: 'landscape',
      preferredSize: '1536x1024',
      openaiSize: '1536x1024',
      dalle3Size: '1792x1024',
      fallbackSize: '1024x1024',
    },
    {
      aspectRatio: '4:3',
      targetRatio: 4 / 3,
      orientationLabel: 'landscape 4:3',
      preferredSize: '1152x896',
      openaiSize: '1536x1024',
      dalle3Size: '1792x1024',
      fallbackSize: '1024x1024',
    },
    {
      aspectRatio: '1:1',
      targetRatio: 1,
      orientationLabel: 'square',
      preferredSize: '1024x1024',
      openaiSize: '1024x1024',
      dalle3Size: '1024x1024',
      fallbackSize: '1024x1024',
    },
    {
      aspectRatio: '3:4',
      targetRatio: 3 / 4,
      orientationLabel: 'portrait 3:4',
      preferredSize: '896x1152',
      openaiSize: '1024x1536',
      dalle3Size: '1024x1792',
      fallbackSize: '1024x1024',
    },
    {
      aspectRatio: '2:3',
      targetRatio: 2 / 3,
      orientationLabel: 'portrait',
      preferredSize: '1024x1536',
      openaiSize: '1024x1536',
      dalle3Size: '1024x1792',
      fallbackSize: '1024x1024',
    },
    {
      aspectRatio: '9:16',
      targetRatio: 9 / 16,
      orientationLabel: 'vertical portrait',
      preferredSize: '1024x1792',
      openaiSize: '1024x1536',
      dalle3Size: '1024x1792',
      fallbackSize: '1024x1024',
    },
  ];

  let best = candidates[1];
  let bestDiff = Infinity;
  for (const c of candidates) {
    const diff = Math.abs(Math.log(ratio / c.targetRatio));
    if (diff < bestDiff) {
      bestDiff = diff;
      best = c;
    }
  }
  return best;
}

export interface RealImageSlotRequest {
  slideId: string;
  target: 'background' | string;
  role: PlaceholderRole;
  prompt: string;
  boundDataContext: string[];
  width: number;
  height: number;
}

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

/**
 * 调用多模态 LLM 从用户上传的模板参考截图中提取真实配色与 7 维视觉风格基因（LearnedStyleProfile）。
 * 当模型未配置、处于 Mock 模式或解析失败时安全返回 null，绝不阻断应用流程。
 */
export async function analyzeReferenceImagesStyleWithLLM(
  styleName: string,
  referenceImages: string[],
  fallbackColors?: Partial<ThemeConfig['colors']>,
  signal?: AbortSignal
): Promise<{
  colors?: Partial<ThemeConfig['colors']>;
  styleProfile: LearnedStyleProfile;
  description?: string;
} | null> {
  const s = useSettingsStore.getState();
  if (s.useMockMode || !hasValidLlmConfig()) return null;

  const validImages = referenceImages
    .map((u) => u.trim())
    .filter((u) => /^(data:image\/|https?:\/\/)/i.test(u))
    .slice(0, 4);
  if (validImages.length === 0) return null;

  const prompt = `你是一位资深 PPT 视觉艺术总监与品牌设计师。请仔细观察随附的 ${validImages.length} 张参考模板截图（模板名称：「${styleName}」），提炼出完整可复用的设计规范与视觉风格基因，并**仅输出合法纯 JSON 对象**（以 { 开头、} 结尾，禁止 Markdown 代码块）。

【提炼要求】
1. **colors**：提取截图中真实呈现的十六进制色板（#RRGGBB），确保 textPrimary 与 background / surface 之间具备高对比可读性。
2. **styleProfile**：精准刻画这套模板与众不同的视觉气质，让后续 PPT 页面排版与 AI 生图模型能 100% 复刻同款美学：
   - \`aestheticName\`：简短精准的中文化风格定名（如「深邃磨砂暗黑科技风」「暖调杂志人文社论风」「极简红调学术图解风」）
   - \`moodKeywords\`：3~6 个精准英文视觉风格关键词数组
   - \`paletteRule\`：背景、卡片面、文字、主强调色的面积占比与克制使用规则
   - \`cardChromeStyle\`：卡片边框粗细、圆角大小、表面通透度、细分隔强调线特征（保持高级克制，拒绝廉价大块纯色实心块）
   - \`svgMotifStyle\`：原生 SVG 矢量线条、箭头、徽章、底纹或图解几何语汇特征
   - \`imageArtDirection\`：**英文撰写 35~65 词的精准生图画风指令**（详细描述截图中配图或风格适配的艺术媒介、构图质感、光影方向、材质纹理与色温调性，用于直接指导 Stage 4 AI 生图！）
   - \`typographyStyle\`：标题/正文字号对比、字重与排版呼吸感描述
   - \`layoutRhythm\`：常见版面构图节奏与层次感特征

【输出 JSON 结构】
{
  "description": "一句话总结参考截图的核心视觉美学气质",
  "colors": {
    "primary": "#18181b",
    "secondary": "#3f3f46",
    "accent": "#2563eb",
    "background": "#ffffff",
    "surface": "#f8fafc",
    "textPrimary": "#0f172a",
    "textSecondary": "#475569",
    "border": "#e2e8f0"
  },
  "styleProfile": {
    "aestheticName": "风格定名",
    "moodKeywords": ["keyword1", "keyword2", "keyword3", "keyword4"],
    "paletteRule": "...",
    "cardChromeStyle": "...",
    "svgMotifStyle": "...",
    "imageArtDirection": "...",
    "typographyStyle": "...",
    "layoutRhythm": "..."
  }
}`;

  try {
    const raw = await callChatCompletion(
      [
        {
          role: 'system',
          content:
            '你是视觉设计系统分析专家。只输出合法纯 JSON 对象，字符串内部严禁出现未转义英文半角双引号。',
        },
        {
          role: 'user',
          content: buildMultimodalUserContent(prompt, validImages),
        },
      ],
      {
        expectJson: true,
        temperature: 0.2,
        maxTokens: 1600,
        signal,
      }
    );

    const parsed = extractJsonFromLLMText<{
      description?: string;
      colors?: Partial<Record<keyof ThemeConfig['colors'], string>>;
      styleProfile?: Partial<LearnedStyleProfile>;
    }>(raw);

    if (!parsed?.styleProfile?.aestheticName || !parsed?.styleProfile?.imageArtDirection) {
      return null;
    }

    const pickHex = (candidate: unknown, fallback?: string): string | undefined => {
      if (typeof candidate === 'string' && HEX_COLOR_RE.test(candidate.trim())) {
        return candidate.trim().toLowerCase();
      }
      return fallback;
    };

    const sanitizedColors: Partial<ThemeConfig['colors']> = {
      primary: pickHex(parsed.colors?.primary, fallbackColors?.primary),
      secondary: pickHex(parsed.colors?.secondary, fallbackColors?.secondary),
      accent: pickHex(parsed.colors?.accent, fallbackColors?.accent),
      background: pickHex(parsed.colors?.background, fallbackColors?.background),
      surface: pickHex(parsed.colors?.surface, fallbackColors?.surface),
      textPrimary: pickHex(parsed.colors?.textPrimary, fallbackColors?.textPrimary),
      textSecondary: pickHex(parsed.colors?.textSecondary, fallbackColors?.textSecondary),
      border: pickHex(parsed.colors?.border, fallbackColors?.border),
    };

    return {
      description:
        typeof parsed.description === 'string' && parsed.description.trim()
          ? parsed.description.trim()
          : undefined,
      colors: sanitizedColors,
      styleProfile: {
        aestheticName: String(parsed.styleProfile.aestheticName).trim(),
        moodKeywords: Array.isArray(parsed.styleProfile.moodKeywords)
          ? parsed.styleProfile.moodKeywords.map((k) => String(k).trim()).filter(Boolean).slice(0, 6)
          : ['editorial', 'clean presentation visual'],
        paletteRule: String(parsed.styleProfile.paletteRule || '').trim() || '遵循截图主辅色彩比例',
        cardChromeStyle:
          String(parsed.styleProfile.cardChromeStyle || '').trim() ||
          '通透卡片配合细边框与克制主题色强调线',
        svgMotifStyle:
          String(parsed.styleProfile.svgMotifStyle || '').trim() ||
          '精细矢量细线图标与轻量流向箭头',
        imageArtDirection: String(parsed.styleProfile.imageArtDirection).trim(),
        typographyStyle:
          String(parsed.styleProfile.typographyStyle || '').trim() ||
          '强粗对比标题配宽松易读正文',
        layoutRhythm:
          typeof parsed.styleProfile.layoutRhythm === 'string'
            ? parsed.styleProfile.layoutRhythm.trim()
            : undefined,
        extractedByVision: true,
      },
    };
  } catch (err) {
    console.warn('[PPTer] 多模态提取截图风格基因失败，将回退到默认风格规则:', err);
    return null;
  }
}

export function buildImageGenerationPrompt(
  slot: Pick<RealImageSlotRequest, 'role' | 'prompt' | 'boundDataContext'> & {
    width?: number;
    height?: number;
  },
  theme: ThemeConfig,
  globalConfig: {
    globalStylePreset: VisualArtPresetId;
    lockThemePalette: boolean;
  }
): string {
  const preset = VISUAL_ART_PRESETS.find((p) => p.id === globalConfig.globalStylePreset);
  const ar = resolveTargetAspectRatio(slot.width ?? 1280, slot.height ?? 720);

  if (slot.role === 'art_title') {
    const labelRule =
      slot.boundDataContext.length > 0
        ? ` Render ONLY the exact Chinese/English title characters "${slot.boundDataContext.join('')}" in expressive, harmonious staggered-size calligraphy/3D metallic display typography — never invent extra words, subtitles, gibberish letters, or watermarks.`
        : ' Render clean stylized display typography only, no random gibberish text or watermarks.';
    return `${slot.prompt}.${labelRule} Isolated cleanly on a completely uniform flat solid background with ZERO grid lines, ZERO checkerboard pattern, ZERO background clutter. Target aspect ratio: ${ar.aspectRatio}. Crisp ultra-high resolution.`;
  }

  if (slot.role === 'ui_asset') {
    return `${slot.prompt}. Strict rule: PURE ornamental UI frame/banner/badge/pedestal hardware graphic ONLY — ZERO text, ZERO letters, ZERO numbers, ZERO checkerboard patterns, ZERO dividing grid lines inside or outside the frames. Target aspect ratio: ${ar.aspectRatio}. Sharp clean edges, high resolution.`;
  }

  const explicitlyRequestsText =
    /文字|标注|标签|标题|数字|图表|节点|流程|文案|text|label|title|caption|chart|diagram/i.test(
      slot.prompt
    );
  const needsTextInImage =
    slot.role === 'data_visual' ||
    slot.role === 'diagram' ||
    slot.boundDataContext.length > 0 ||
    explicitlyRequestsText;

  const dataClause =
    slot.boundDataContext.length > 0
      ? ` Key facts/labels to include accurately: ${slot.boundDataContext.join('; ')}.`
      : '';
  const textRuleClause = needsTextInImage
    ? ' Render only the exact labels or metrics explicitly requested in the prompt cleanly and legibly; avoid garbled text or watermarks.'
    : ' Pure visual composition without unsolicited text, random numbers, or watermarks.';
  const paletteClause = globalConfig.lockThemePalette
    ? ` Harmonize with palette primary ${theme.colors.primary}, accent ${theme.colors.accent}, background ${theme.colors.background}.`
    : '';
  const ratioClause = ` Target aspect ratio: ${ar.aspectRatio} (${ar.orientationLabel}). Compose within the ${ar.aspectRatio} frame with all key subjects and any labels comfortably inside the central 85% safe area with clean margins so nothing is cropped at the edges.`;

  const useTemplateStyle =
    globalConfig.globalStylePreset === 'match-template' || !preset?.promptSuffix;
  const resolvedStyle = useTemplateStyle
    ? [
        theme.styleProfile?.imageArtDirection || theme.visualStyle.stylePromptSuffix,
        theme.styleProfile?.moodKeywords?.length
          ? `mood: ${theme.styleProfile.moodKeywords.slice(0, 5).join(', ')}`
          : '',
        theme.styleProfile?.aestheticName
          ? `matching "${theme.styleProfile.aestheticName}" template visual style`
          : '',
      ]
        .filter(Boolean)
        .join(', ')
    : preset.promptSuffix;

  return `${slot.prompt}.${dataClause}${paletteClause}${ratioClause} Style: ${resolvedStyle}.${textRuleClause} High resolution.`;
}

export async function generateRealImageCandidates(
  slot: RealImageSlotRequest,
  theme: ThemeConfig,
  globalConfig: {
    globalStylePreset: VisualArtPresetId;
    lockThemePalette: boolean;
    variantCount: 1 | 2 | 3;
  },
  signal?: AbortSignal,
  overrideAuth?: {
    baseUrl: string;
    apiKey: string;
    model: string;
    protocol: ImageProtocolType;
  },
  extraOptions?: {
    transparentBackground?: boolean;
    forceVariantCount?: 1 | 2 | 3;
  }
): Promise<ImageCandidate[]> {
  const s = useSettingsStore.getState();
  const baseUrl = normalizeBaseUrl(overrideAuth?.baseUrl ?? s.imageBaseUrl);
  const apiKey = (overrideAuth?.apiKey ?? s.imageApiKey).trim();
  const model = (overrideAuth?.model ?? s.imageModel).trim();
  const protocol = overrideAuth?.protocol ?? s.imageProtocol;

  if (!baseUrl || !model) {
    throw new Error('请先在设置中配置生图 Base URL 与模型名称');
  }
  if (!apiKey && !isLocalEndpoint(baseUrl)) {
    throw new Error('请先在设置中填写生图 API Key');
  }

  const ar = resolveTargetAspectRatio(slot.width, slot.height);
  const fullPrompt = buildImageGenerationPrompt(slot, theme, globalConfig);
  const effectiveN = extraOptions?.forceVariantCount ?? Math.min(2, globalConfig.variantCount);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (apiKey) headers['Authorization'] = `Bearer ${apiKey}`;

  if (protocol === 'chat_multimodal') {
    const refImageUrl =
      slot.role !== 'art_title' &&
      slot.role !== 'ui_asset' &&
      globalConfig.globalStylePreset === 'match-template'
        ? theme.referenceImages?.find((u) => /^(data:image\/|https?:\/\/)/i.test(u.trim()))
        : undefined;
    const textInstruction = `Generate an image for a presentation slide. Aspect ratio MUST strictly be ${ar.aspectRatio} (${ar.orientationLabel}).${
      refImageUrl
        ? ' Study the attached reference slide screenshot ONLY for artistic style, color palette, lighting, texture, and material mood — NEVER copy any sample text, layout boxes, or unrelated objects from the screenshot.'
        : ''
    } Return the image directly or as a markdown image URL / data URI. Prompt: ${fullPrompt}`;

    const sendMultimodal = (withImageConfig: boolean, includeStyleRef: boolean) =>
      proxyFetch(`${baseUrl}/chat/completions`, {
        method: 'POST',
        headers,
        signal,
        body: JSON.stringify({
          model,
          ...(withImageConfig ? { image_config: { aspect_ratio: ar.aspectRatio } } : {}),
          messages: [
            {
              role: 'user',
              content:
                includeStyleRef && refImageUrl
                  ? buildMultimodalUserContent(textInstruction, [refImageUrl])
                  : textInstruction,
            },
          ],
        }),
      });

    let resp = await sendMultimodal(true, Boolean(refImageUrl));
    if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
      resp = await sendMultimodal(false, Boolean(refImageUrl));
    }
    if (!resp.ok && refImageUrl && (resp.status === 400 || resp.status === 415 || resp.status === 422)) {
      resp = await sendMultimodal(true, false);
      if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
        resp = await sendMultimodal(false, false);
      }
    }
    if (!resp.ok) {
      throw new Error(`生图请求失败 (${resp.status}): ${await readErrorMessage(resp)}`);
    }
    const json = (await resp.json()) as {
      choices?: Array<{ message?: { content?: string; images?: Array<{ image_url?: { url?: string } }> } }>;
    };
    const msg = json.choices?.[0]?.message;
    const imgFromArr = msg?.images?.[0]?.image_url?.url;
    const content = msg?.content || '';
    const mdMatch = content.match(/!\[[^\]]*\]\(([^)]+)\)/);
    const dataMatch = content.match(/(data:image\/[a-zA-Z+]+;base64,[A-Za-z0-9+/=]+)/);
    const url = imgFromArr || mdMatch?.[1] || dataMatch?.[1];
    if (!url) {
      throw new Error('多模态接口未返回可识别的图片 URL 或 Base64');
    }
    return [
      {
        id: `real_cand_${Date.now()}`,
        url,
        promptUsed: fullPrompt,
        width: slot.width,
        height: slot.height,
        createdAt: new Date().toISOString(),
      },
    ];
  }

  // OpenAI Images API (/images/generations)
  const lowerModel = model.toLowerCase();
  const isDalle = lowerModel.includes('dall-e');
  const isGptImage = lowerModel.includes('gpt-image');
  const initialSize = isDalle
    ? ar.dalle3Size
    : isGptImage
      ? ar.openaiSize
      : ar.preferredSize;

  const requestImages = async (
    size: string,
    includeExtra: boolean,
    n = effectiveN,
    withTransparent = Boolean(extraOptions?.transparentBackground && isGptImage)
  ) =>
    proxyFetch(`${baseUrl}/images/generations`, {
      method: 'POST',
      headers,
      signal,
      body: JSON.stringify({
        model,
        prompt: fullPrompt,
        n,
        size,
        ...(withTransparent ? { background: 'transparent' } : {}),
        ...(includeExtra && !isDalle && !isGptImage ? { aspect_ratio: ar.aspectRatio } : {}),
        ...(includeExtra ? { response_format: 'b64_json' } : {}),
      }),
    });

  let resp = await requestImages(initialSize, true);
  if (!resp.ok && extraOptions?.transparentBackground && isGptImage && (resp.status === 400 || resp.status === 422)) {
    resp = await requestImages(initialSize, true, effectiveN, false);
  }
  if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
    // 兼容部分标准接口不支持 aspect_ratio 或 response_format，使用精确 OpenAI 尺寸重试
    resp = await requestImages(isDalle ? ar.dalle3Size : ar.openaiSize, false, 1, false);
  }
  if (!resp.ok && (resp.status === 400 || resp.status === 422)) {
    // 终极兜底：1024x1024
    resp = await requestImages(ar.fallbackSize, false, 1, false);
  }

  if (!resp.ok) {
    throw new Error(`生图请求失败 (${resp.status}): ${await readErrorMessage(resp)}`);
  }

  const data = (await resp.json()) as {
    data?: Array<{ b64_json?: string; url?: string }>;
  };

  const candidates: ImageCandidate[] = (data.data || [])
    .map((item, idx) => {
      const url = item.b64_json ? `data:image/png;base64,${item.b64_json}` : item.url;
      if (!url) return null;
      return {
        id: `real_cand_${Date.now()}_${idx}`,
        url,
        promptUsed: fullPrompt,
        width: slot.width,
        height: slot.height,
        createdAt: new Date().toISOString(),
      };
    })
    .filter((c): c is ImageCandidate => Boolean(c));

  if (candidates.length === 0) {
    throw new Error('生图接口未返回有效图片数据');
  }
  return candidates;
}

export async function testImageModelConnection(params: {
  baseUrl: string;
  apiKey: string;
  model: string;
  protocol: ImageProtocolType;
}): Promise<{ ok: boolean; latencyMs: number; message: string; previewUrl?: string }> {
  const start = Date.now();
  try {
    const dummyTheme: ThemeConfig = {
      id: 'test',
      name: 'test',
      description: '',
      colors: {
        primary: '#18181b',
        secondary: '#3f3f46',
        accent: '#2563eb',
        background: '#ffffff',
        surface: '#f4f4f5',
        textPrimary: '#09090b',
        textSecondary: '#52525b',
        border: '#e4e4e7',
      },
      typography: {
        headingFont: 'sans-serif',
        bodyFont: 'sans-serif',
        titleSizePx: 40,
        headingSizePx: 28,
        bodySizePx: 16,
      },
      visualStyle: {
        presetId: 'minimal-3d',
        stylePromptSuffix: 'minimal geometric cube',
        defaultCornerRadius: 8,
      },
    };
    const cands = await generateRealImageCandidates(
      {
        slideId: 'test',
        target: 'test',
        role: 'illustration',
        prompt: 'A minimalist clean geometric icon on white background',
        boundDataContext: [],
        width: 512,
        height: 512,
      },
      dummyTheme,
      { globalStylePreset: 'minimal-3d', lockThemePalette: false, variantCount: 1 },
      undefined,
      params
    );
    const ms = Date.now() - start;
    return {
      ok: true,
      latencyMs: ms,
      message: `生图测试成功 (${ms}ms)，已返回 ${cands.length} 张测试图`,
      previewUrl: cands[0]?.url,
    };
  } catch (err) {
    const ms = Date.now() - start;
    return {
      ok: false,
      latencyMs: ms,
      message: (err as Error).message || '生图连接测试失败',
    };
  }
}

export async function streamRealBatchImageGeneration(
  slots: RealImageSlotRequest[],
  theme: ThemeConfig,
  globalConfig: {
    globalStylePreset: VisualArtPresetId;
    lockThemePalette: boolean;
    variantCount: 1 | 2 | 3;
  },
  callbacks: {
    onStatus: (slideId: string, target: 'background' | string, status: 'queued' | 'generating', progress: number) => void;
    onComplete: (slideId: string, target: 'background' | string, candidates: ImageCandidate[]) => void;
    onError: (slideId: string, target: 'background' | string, message: string) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  for (const s of slots) {
    callbacks.onStatus(s.slideId, s.target, 'queued', 0);
  }

  for (const slot of slots) {
    if (signal?.aborted) break;
    try {
      callbacks.onStatus(slot.slideId, slot.target, 'generating', 35);
      const candidates = await generateRealImageCandidates(slot, theme, globalConfig, signal);
      callbacks.onComplete(slot.slideId, slot.target, candidates);
    } catch (err) {
      if ((err as Error).name === 'AbortError') break;
      callbacks.onError(
        slot.slideId,
        slot.target,
        (err as Error).message || '生图服务调用失败'
      );
    }
  }
}
