export type Language = 'ru' | 'en';
export type ThemeMode = 'light' | 'dark';
export type ToolContextId = 'tasks' | 'calendar' | 'documents' | 'meetings' | 'telegram';
export type ActiveViewMode = 'workspace' | 'admin' | 'settings';
export type LeftTab = 'chats' | 'tools';
export type ApiProviderId =
  | 'openai'
  | 'google'
  | 'anthropic'
  | 'deepseek'
  | 'xai'
  | 'qwen'
  | 'mistral'
  | 'groq'
  | 'openrouter'
  | 'routerai'
  | 'custom';
export type ModelProviderId =
  | 'openai'
  | 'google'
  | 'anthropic'
  | 'deepseek'
  | 'xai'
  | 'qwen'
  | 'mistral'
  | 'other';
export type DialogModelId = string;
export type EchoCheckModelId = string;
export type ReasoningEffort = 'off' | 'low' | 'medium' | 'high' | 'xhigh';
export type SttProvider = 'nemotron' | 'openai_whisper';
export type CallModelId = 'gemini-4-live' | 'gpt-live-1.1';
export type EndpointConnectionMode = 'default' | 'provider' | 'custom';

export interface ReasoningStep {
  id: string;
  stepTitle: string;
  toolNameRu?: string;
  thought: string;
  outcome?: string;
  durationMs?: number;
  isLoop?: boolean;
}

export interface FormFieldOption {
  value: string;
  label: string;
}

export interface FormFieldSpec {
  name: string;
  label: string;
  type: 'text' | 'textarea' | 'select' | 'date' | 'datetime' | 'slider' | 'checkbox';
  required?: boolean;
  placeholder?: string;
  defaultValue?: string | number | boolean;
  min?: number;
  max?: number;
  step?: number;
  options?: FormFieldOption[];
}

export interface InteractiveFormSpec {
  formId: string;
  title: string;
  description?: string;
  actionType: string;
  submitLabel: string;
  cancelLabel?: string;
  fields: FormFieldSpec[];
  submitted?: boolean;
  cancelled?: boolean;
  submittedValues?: Record<string, string | number | boolean>;
}

export interface WorkspaceArtifact {
  id: string;
  type: 'table' | 'list' | 'text' | 'links' | 'summary';
  title: string;
  subtitle?: string;
  columns?: string[];
  rows?: string[][];
  items?: { label: string; detail?: string; meta?: string }[];
  content?: string;
  links?: { label: string; url: string; note?: string }[];
  createdAt: string;
}

export interface MessageMetrics {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationSec: number;
  costUsd: number;
  costRub: number;
  model: string;
  reasoningEffort?: ReasoningEffort;
}

export interface ChatMessage {
  id: string;
  chatId: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
  reasoningSteps?: ReasoningStep[];
  form?: InteractiveFormSpec;
  artifacts?: WorkspaceArtifact[];
  metrics?: MessageMetrics;
}

export interface ChatSession {
  id: string;
  title: string;
  kind: 'general' | 'tool';
  toolId?: ToolContextId;
  autoTitled: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TodoistProject {
  id: string;
  name: string;
  color?: string;
  is_inbox_project?: boolean;
}

export interface TodoistTask {
  id: string;
  project_id: string;
  section_id?: string | null;
  parent_id?: string | null;
  content: string;
  description?: string;
  priority: 1 | 2 | 3 | 4;
  checked?: boolean;
  is_completed?: boolean;
  due?: {
    date: string;
    string?: string;
    datetime?: string | null;
  } | null;
  labels?: string[];
  created_at?: string;
}

export interface SuggestedTask {
  id: string;
  meetingId: string;
  meetingTitle: string;
  title: string;
  description: string;
  suggestedProject: string;
  priority: 1 | 2 | 3 | 4;
  dueDate: string;
  status: 'pending' | 'created' | 'dismissed';
  duplicateWarning?: string;
  createdTaskId?: string;
  sourceType?: 'meeting' | 'telegram';
  telegramChatId?: number;
  telegramMessageId?: number;
  telegramBotMessageId?: number;
}

export interface CalendarAttendee {
  email: string;
  displayName?: string;
  responseStatus?: string;
}

export interface CalendarEvent {
  id: string;
  summary: string;
  description?: string;
  location?: string;
  start: string;
  end: string;
  allDay?: boolean;
  colorId?: string;
  htmlLink?: string;
  hangoutLink?: string;
  attendees?: CalendarAttendee[];
}

export interface DocumentItem {
  id: string;
  title: string;
  sourceType: 'text' | 'rich' | 'file' | 'google_doc' | 'google_sheet' | 'google_slide';
  sourceUrl?: string;
  mimeType?: string;
  content: string;
  richHtml?: string;
  chunkCount: number;
  lastSyncedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface RagChunk {
  id: string;
  sourceType: 'document' | 'meeting' | 'calendar' | 'telegram';
  sourceId: string;
  sourceTitle: string;
  chunkIndex: number;
  text: string;
  embedding: number[];
  embeddingSource: 'openai' | 'local';
  embeddingModel?: string;
  createdAt: string;
}

export interface RagSearchHit {
  id: string;
  sourceType: 'document' | 'meeting' | 'calendar' | 'telegram';
  sourceId: string;
  sourceTitle: string;
  chunkIndex: number;
  text: string;
  score: number;
}

export interface ProposedDocSpec {
  id: string;
  title: string;
  docType: 'text' | 'rich';
  rationale: string;
  content: string;
  createdDocId?: string;
}

export interface MeetingItem {
  id: string;
  title: string;
  startedAt: string;
  durationLabel: string;
  mediaType: 'audio' | 'video' | 'transcript';
  fileName: string;
  summary: string;
  transcript: string;
  keyDecisions: string[];
  suggestedTaskIds: string[];
  proposedDocSpecs: ProposedDocSpec[];
  chunkCount: number;
  createdAt: string;
}

export interface DecisionCostLogEntry {
  id: string;
  timestamp: string;
  module:
    | 'chat'
    | 'tasks'
    | 'calendar'
    | 'documents'
    | 'meetings'
    | 'telegram'
    | 'rag'
    | 'settings'
    | 'system';
  actionType: string;
  decisionSummary: string;
  reasoningSummary: string;
  toolsCalledRu: string[];
  status: 'success' | 'error' | 'info';
  model?: string;
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
  durationSec: number;
  costUsd: number;
  costRub: number;
  details?: string;
}

export interface TelegramGroup {
  chatId: number;
  title: string;
  username?: string;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  discoveredAt: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
  messageCount: number;
  indexedChunkCount: number;
}

export interface TelegramMessageItem {
  id: string;
  chatId: number;
  messageId: number;
  senderName: string;
  senderUsername?: string;
  fromBot: boolean;
  text: string;
  createdAt: string;
  analyzedForTasks?: boolean;
  linkedSuggestedTaskId?: string;
}

export interface NemotronStatus {
  installed: boolean;
  downloading: boolean;
  progressPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  currentFile: string;
  error: string;
  modelLabel: string;
}

export interface CallModelPublicConfig {
  endpointMode: EndpointConnectionMode;
  baseUrl: string;
  hasApiKey: boolean;
  verified: boolean;
  verifyMessage: string;
}

export interface SettingsStatus {
  hasOpenaiKey: boolean;
  openaiBaseUrl: string;
  openaiModel: string;
  openaiCheckModel: string;
  reasoningEffort: ReasoningEffort;
  reasoningByModel?: Record<string, ReasoningEffort>;
  sttProvider: SttProvider;
  sttEndpointMode: EndpointConnectionMode;
  sttBaseUrl: string;
  callModel: CallModelId;
  callEndpointMode: EndpointConnectionMode;
  callBaseUrl: string;
  hasCallApiKey: boolean;
  callVerified: boolean;
  callVerifyMessage: string;
  callConfigs?: Record<CallModelId, CallModelPublicConfig>;
  hasSttOpenaiKey: boolean;
  sttOpenaiVerified: boolean;
  sttOpenaiVerifyMessage: string;
  nemotronStatus?: NemotronStatus;
  availableModels: string[];
  openaiMcpServerUrl: string;
  hasMcpAuthToken: boolean;
  openaiVerified: boolean;
  openaiVerifyMessage: string;
  hasTodoistToken: boolean;
  todoistVerified: boolean;
  todoistVerifyMessage: string;
  telegramBotName: string;
  telegramBotUsername: string;
  hasTelegramToken: boolean;
  telegramVerified: boolean;
  telegramVerifyMessage: string;
  googleClientId: string;
  hasGoogleClientSecret: boolean;
  googleRedirectUri: string;
  googleConnected: boolean;
  googleVerifyMessage: string;
  effectiveCallbackUrl: string;
  usdToRubRate?: number;
}
