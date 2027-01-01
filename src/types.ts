export interface UserProfile {
  id: number;
  email: string;
  displayName: string | null;
  photoUrl: string | null;
  plan: string;
  creditsRemaining: number;
  creditsUsed: number;
  themePreference: 'dark' | 'light';
  customInstructions: string;
  conversationCount: number;
  documentCount: number;
  createdAt: string;
}

export type ThinkingMode = 'fast' | 'balanced' | 'deep';
export type DocumentFormat = 'pdf' | 'docx' | 'csv' | 'txt' | 'pptx';

export interface WebSource {
  title: string;
  url: string;
}

export interface ConversationSummary {
  id: number;
  title: string;
  model: string;
  createdAt: string;
  updatedAt: string;
}

export interface ChatMessage {
  id: number;
  conversationId: number;
  role: 'user' | 'assistant';
  content: string;
  attachmentName?: string | null;
  attachmentMimeType?: string | null;
  sourcesJson?: string | null;
  followUpsJson?: string | null;
  createdAt: string;
}

export interface UsageLogEntry {
  id: number;
  feature: string;
  creditsCost: number;
  metadata: string | null;
  createdAt: string;
}

export interface PendingAttachment {
  name: string;
  mimeType: string;
  base64Data: string;
  sizeBytes: number;
}

export interface GeneratedDocumentSummary {
  id: number;
  title: string;
  format: DocumentFormat;
  sourceName: string | null;
  content: string;
  createdAt: string;
}

export type WritingTemplateId =
  | 'email'
  | 'letter'
  | 'article'
  | 'proposal'
  | 'social'
  | 'marketing'
  | 'cv'
  | 'custom';

export type WritingActionId =
  | 'grammar'
  | 'rewrite'
  | 'shorten'
  | 'expand'
  | 'professional'
  | 'translate';

export interface SeoAiSuggestion {
  seoTitle: string;
  metaDescription: string;
  suggestedHeadings: string[];
  improvements: string[];
}

export type PresentationTheme = 'midnight' | 'ocean' | 'slate' | 'violet';
export type SlideLayout = 'title' | 'bullets' | 'two_column' | 'quote';

export interface PresentationSlide {
  title: string;
  layout: SlideLayout;
  bullets: string[];
  speakerNotes: string;
}

export interface PresentationDeck {
  deckTitle: string;
  subtitle: string;
  audience: string;
  theme: PresentationTheme;
  slides: PresentationSlide[];
}

export type TaskPriority = 'low' | 'medium' | 'high';

export interface TaskItem {
  id: number;
  title: string;
  priority: TaskPriority;
  dueDate: string | null;
  completed: boolean;
  createdAt: string;
}

export interface PlanStep {
  phase: string;
  task: string;
  priority: TaskPriority;
  timeframe: string;
}

export interface ActionPlan {
  planTitle: string;
  overview: string;
  steps: PlanStep[];
}
