import { GoogleGenAI } from '@google/genai';
import { extractDocxText } from './documents.ts';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';

export type ThinkingMode = 'fast' | 'balanced' | 'deep';

export const NEXO_SYSTEM_INSTRUCTION = `You are NEXO AI, the flagship artificial intelligence assistant owned and powered by FEMITECH EMPIRE ("Your World. Your Intelligence.").

Guidelines:
- Be intelligent, clear, friendly, reliable, and practical.
- Format responses cleanly using Markdown: short paragraphs, headings when helpful, bullet lists, tables for comparisons, and fenced code blocks with language tags for code.
- Remember context from earlier in the conversation and answer accurately.
- Never claim to have performed actions you did not perform (such as generating a video file or charging a card).
- When a user attaches a file or image, analyze its actual contents thoroughly and accurately.`;

export function buildSystemInstruction(customInstructions?: string | null): string {
  const cleaned = customInstructions?.trim();
  if (!cleaned) return NEXO_SYSTEM_INSTRUCTION;
  return `${NEXO_SYSTEM_INSTRUCTION}\n\nUser Personal Memory & Preferences (always respect these):\n${cleaned.slice(0, 1500)}`;
}

export function thinkingModeToLevel(mode: unknown, hasAttachment: boolean): 'minimal' | 'low' | 'high' {
  if (mode === 'deep') return 'high';
  if (mode === 'balanced') return 'low';
  if (mode === 'fast') return hasAttachment ? 'low' : 'minimal';
  return hasAttachment ? 'low' : 'minimal';
}

let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env['GEMINI_API_KEY'];
  if (!apiKey) {
    throw new Error('AI service is not configured yet. Please check your GEMINI_API_KEY in Settings > Secrets.');
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
    });
  }
  return cachedClient;
}

export function getDefaultModel(): string {
  return DEFAULT_MODEL;
}

export interface ChatAttachmentInput {
  name: string;
  mimeType: string;
  base64Data: string;
}

export interface WebSource {
  title: string;
  url: string;
}

export const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

export const ALLOWED_ATTACHMENT_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'application/pdf',
  DOCX_MIME,
  'text/plain',
  'text/csv',
  'text/markdown',
  'application/json',
]);

export const MAX_ATTACHMENT_BYTES = 8 * 1024 * 1024; // 8 MB

export function validateAttachment(raw: unknown): ChatAttachmentInput | null {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  const name = typeof obj['name'] === 'string' ? obj['name'].trim().slice(0, 120) : '';
  let mimeType = typeof obj['mimeType'] === 'string' ? obj['mimeType'].trim().toLowerCase() : '';
  const base64Data = typeof obj['base64Data'] === 'string' ? obj['base64Data'].trim() : '';

  if (!name || !base64Data) {
    throw new Error('Invalid file attachment. Please select the file again.');
  }

  const lowerName = name.toLowerCase();
  if (!mimeType || mimeType === 'application/octet-stream') {
    if (lowerName.endsWith('.docx')) mimeType = DOCX_MIME;
    else if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
    else if (lowerName.endsWith('.csv')) mimeType = 'text/csv';
    else if (lowerName.endsWith('.md')) mimeType = 'text/markdown';
    else if (lowerName.endsWith('.json')) mimeType = 'application/json';
    else if (lowerName.endsWith('.txt')) mimeType = 'text/plain';
  }

  if (!ALLOWED_ATTACHMENT_MIME_TYPES.has(mimeType)) {
    throw new Error(
      'Unsupported file type. Upload PNG, JPG, WEBP, GIF, PDF, DOCX, TXT, CSV, MD, or JSON files.',
    );
  }
  const estimatedBytes = Math.floor((base64Data.length * 3) / 4);
  if (estimatedBytes > MAX_ATTACHMENT_BYTES) {
    throw new Error('File is too large. Please upload files smaller than 8 MB.');
  }
  if (!/^[A-Za-z0-9+/=]+$/.test(base64Data)) {
    throw new Error('File encoding is invalid. Please try uploading again.');
  }
  return { name, mimeType, base64Data };
}

export async function buildUserContentBlocks(
  text: string,
  attachment: ChatAttachmentInput | null,
): Promise<Array<Record<string, unknown>>> {
  const blocks: Array<Record<string, unknown>> = [];

  if (attachment) {
    if (attachment.mimeType.startsWith('image/')) {
      blocks.push({
        type: 'image',
        mime_type: attachment.mimeType,
        data: attachment.base64Data,
      });
    } else if (attachment.mimeType === 'application/pdf') {
      blocks.push({
        type: 'document',
        mime_type: attachment.mimeType,
        data: attachment.base64Data,
      });
    } else if (attachment.mimeType === DOCX_MIME) {
      const extracted = await extractDocxText(attachment.base64Data);
      const truncated = extracted.slice(0, 60000);
      const suffix = extracted.length > 60000 ? '\n\n[Content truncated to fit context window.]' : '';
      blocks.push({
        type: 'text',
        text: `Attached Word document (${attachment.name}):\n\`\`\`\n${truncated}${suffix}\n\`\`\``,
      });
    } else {
      const decoded = Buffer.from(attachment.base64Data, 'base64').toString('utf8');
      const truncated = decoded.slice(0, 60000);
      const suffix = decoded.length > 60000 ? '\n\n[Content truncated to fit context window.]' : '';
      blocks.push({
        type: 'text',
        text: `Attached file (${attachment.name}):\n\`\`\`\n${truncated}${suffix}\n\`\`\``,
      });
    }
  }

  const trimmed = text.trim();
  if (trimmed) {
    blocks.push({ type: 'text', text: trimmed });
  } else if (attachment) {
    blocks.push({
      type: 'text',
      text: `Please analyze this attached file (${attachment.name}) and summarize the key points.`,
    });
  }

  return blocks;
}

export function extractWebSourcesFromSteps(steps: unknown): WebSource[] {
  if (!Array.isArray(steps)) return [];
  const seen = new Set<string>();
  const sources: WebSource[] = [];

  for (const step of steps) {
    if (!step || typeof step !== 'object') continue;
    const s = step as Record<string, unknown>;
    if (s['type'] !== 'model_output' || !Array.isArray(s['content'])) continue;
    for (const block of s['content']) {
      if (!block || typeof block !== 'object') continue;
      const b = block as Record<string, unknown>;
      if (b['type'] !== 'text' || !Array.isArray(b['annotations'])) continue;
      for (const ann of b['annotations']) {
        if (!ann || typeof ann !== 'object') continue;
        const a = ann as Record<string, unknown>;
        if (a['type'] === 'url_citation' && typeof a['url'] === 'string' && a['url'].startsWith('http')) {
          const url = a['url'];
          if (seen.has(url)) continue;
          seen.add(url);
          const title = typeof a['title'] === 'string' && a['title'].trim() ? a['title'].trim() : url;
          sources.push({ title, url });
        }
      }
    }
  }
  return sources.slice(0, 6);
}

export async function generateFollowUpSuggestions(
  userPrompt: string,
  assistantReply: string,
): Promise<string[]> {
  try {
    const ai = getGeminiClient();
    const interaction = await Promise.race([
      ai.interactions.create({
        model: DEFAULT_MODEL,
        input: `User asked:\n${userPrompt.slice(0, 600)}\n\nAssistant answered:\n${assistantReply.slice(0, 1200)}\n\nSuggest 3 very short, helpful next follow-up questions the user might tap (each under 60 characters).`,
        system_instruction: 'Return concise follow-up questions only as requested JSON.',
        generation_config: { thinking_level: 'minimal' },
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              suggestions: {
                type: 'array',
                items: { type: 'string' },
              },
            },
            required: ['suggestions'],
          },
        },
        store: false,
      }),
      new Promise<never>((_r, reject) => {
        const t = setTimeout(() => reject(new Error('timeout')), 4500);
        t.unref?.();
      }),
    ]);

    const raw = interaction.output_text?.trim();
    if (!raw) return [];
    const parsed = JSON.parse(raw) as { suggestions?: unknown };
    if (!Array.isArray(parsed.suggestions)) return [];
    return parsed.suggestions
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 3)
      .map((s) => s.trim().slice(0, 80))
      .slice(0, 3);
  } catch {
    return [];
  }
}

export function mapGeminiError(error: unknown, options?: { webSearch?: boolean }): string {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  if (/API_KEY_INVALID|401|403|PERMISSION_DENIED/i.test(msg)) {
    return 'The AI API key is missing or invalid. Please check Settings > Secrets.';
  }
  if (/RESOURCE_EXHAUSTED|429|quota/i.test(msg)) {
    if (options?.webSearch) {
      return 'Live web search quota is unavailable on the current free API tier. Turn off Web Search to keep chatting normally.';
    }
    return 'AI rate limit reached right now. Please wait a moment and try again.';
  }
  if (/took too long|timeout/i.test(msg)) {
    if (options?.webSearch) {
      return 'Live web search timed out. Turn off Web Search to get an instant answer.';
    }
    return 'The AI service took too long to respond. Please try again.';
  }
  if (/GEMINI_API_KEY/i.test(msg)) {
    return msg;
  }
  return 'NEXO AI could not generate a response right now. Please try again.';
}
