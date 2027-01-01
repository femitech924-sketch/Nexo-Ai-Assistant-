import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent } from 'react';
import {
  ArrowUp,
  Bot,
  Check,
  Copy,
  ExternalLink,
  Globe,
  Mic,
  MicOff,
  Paperclip,
  Pencil,
  RefreshCw,
  RotateCcw,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { MarkdownMessage } from './MarkdownMessage.tsx';
import type { ChatMessage, PendingAttachment, ThinkingMode, WebSource } from '../types.ts';

const MASCOT_SRC = '/src/assets/images/nexo_mascot_1798409171413.jpg';
const MAX_CLIENT_BYTES = 8 * 1024 * 1024;
const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ACCEPTED_TYPES =
  `image/png,image/jpeg,image/webp,image/gif,application/pdf,.docx,${DOCX_MIME},text/plain,text/csv,text/markdown,application/json`;

const STARTER_PROMPTS = [
  'Draft a polite follow-up email to a potential business client.',
  'Explain how compound interest works with a simple monthly example.',
  'Create a focused 5-day productivity plan for launching a small project.',
  'Write a clean JavaScript function to format currency values.',
];

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

interface ChatWorkspaceProps {
  messages: ChatMessage[];
  messagesLoading: boolean;
  streamingText: string;
  isStreaming: boolean;
  chatError: string | null;
  creditsRemaining: number;
  thinkingMode: ThinkingMode;
  onChangeThinkingMode: (mode: ThinkingMode) => void;
  webSearch: boolean;
  onToggleWebSearch: () => void;
  onSendMessage: (content: string, attachment: PendingAttachment | null) => Promise<void>;
  onEditMessage: (messageId: number, newContent: string) => Promise<void>;
  onRegenerate: () => Promise<void>;
  onStopStreaming: () => void;
  onRetryLast: () => void;
  onDismissError: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      if (commaIndex === -1) {
        reject(new Error('Could not read file data.'));
        return;
      }
      resolve(result.slice(commaIndex + 1));
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function parseSources(raw?: string | null): WebSource[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is WebSource =>
        Boolean(item) &&
        typeof item === 'object' &&
        typeof (item as WebSource).url === 'string' &&
        typeof (item as WebSource).title === 'string',
    );
  } catch {
    return [];
  }
}

function parseFollowUps(raw?: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((s): s is string => typeof s === 'string' && s.trim().length > 0);
  } catch {
    return [];
  }
}

function stripMarkdownForSpeech(markdown: string): string {
  return markdown
    .replace(/```[\s\S]*?```/g, ' code block omitted. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/[#*_>~-]+/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

export function ChatWorkspace({
  messages,
  messagesLoading,
  streamingText,
  isStreaming,
  chatError,
  creditsRemaining,
  thinkingMode,
  onChangeThinkingMode,
  webSearch,
  onToggleWebSearch,
  onSendMessage,
  onEditMessage,
  onRegenerate,
  onStopStreaming,
  onRetryLast,
  onDismissError,
}: ChatWorkspaceProps) {
  const [input, setInput] = useState('');
  const [attachment, setAttachment] = useState<PendingAttachment | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [speakingId, setSpeakingId] = useState<number | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [editingMessageId, setEditingMessageId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [mascotFailed, setMascotFailed] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const scrollAnchorRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    scrollAnchorRef.current?.scrollIntoView({ behavior: isStreaming ? 'auto' : 'smooth' });
  }, [messages.length, streamingText, isStreaming]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    setLocalError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_CLIENT_BYTES) {
      setLocalError('File is too large. Please choose a file smaller than 8 MB.');
      return;
    }

    let mimeType = file.type.toLowerCase();
    const lowerName = file.name.toLowerCase();
    if (!mimeType || mimeType === 'application/octet-stream') {
      if (lowerName.endsWith('.docx')) mimeType = DOCX_MIME;
      else if (lowerName.endsWith('.md')) mimeType = 'text/markdown';
      else if (lowerName.endsWith('.csv')) mimeType = 'text/csv';
      else if (lowerName.endsWith('.json')) mimeType = 'application/json';
      else if (lowerName.endsWith('.txt')) mimeType = 'text/plain';
      else if (lowerName.endsWith('.pdf')) mimeType = 'application/pdf';
    }

    try {
      const base64Data = await fileToBase64(file);
      setAttachment({
        name: file.name,
        mimeType: mimeType || 'text/plain',
        base64Data,
        sizeBytes: file.size,
      });
    } catch (err) {
      setLocalError(err instanceof Error ? err.message : 'Unable to attach file.');
    }
  };

  const handleSubmit = async () => {
    if (isStreaming) return;
    const trimmed = input.trim();
    if (!trimmed && !attachment) return;

    recognitionRef.current?.stop();
    setIsListening(false);

    const currentAttachment = attachment;
    setInput('');
    setAttachment(null);
    setLocalError(null);
    await onSendMessage(trimmed, currentAttachment);
  };

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void handleSubmit();
    }
  };

  const handleToggleVoiceInput = () => {
    setLocalError(null);
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SpeechRec) {
      setLocalError('Voice typing is not supported in this browser. Try Chrome on Android.');
      return;
    }

    try {
      const recognition = new SpeechRec();
      recognition.lang = navigator.language || 'en-US';
      recognition.interimResults = false;
      recognition.continuous = false;

      recognition.onresult = (event) => {
        const lastResult = event.results[event.results.length - 1];
        const transcript = lastResult?.[0]?.transcript?.trim();
        if (transcript) {
          setInput((prev) => (prev.trim() ? `${prev.trim()} ${transcript}` : transcript));
        }
      };
      recognition.onerror = (event) => {
        if (event.error === 'not-allowed') {
          setLocalError('Microphone permission denied. Please allow mic access in your browser.');
        } else if (event.error !== 'aborted') {
          setLocalError('Could not capture voice input. Please try again.');
        }
        setIsListening(false);
      };
      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setLocalError('Could not start voice input right now.');
    }
  };

  const handleToggleReadAloud = (msg: ChatMessage) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      setLocalError('Read aloud is not supported in this browser.');
      return;
    }

    if (speakingId === msg.id) {
      window.speechSynthesis.cancel();
      setSpeakingId(null);
      return;
    }

    window.speechSynthesis.cancel();
    const cleanText = stripMarkdownForSpeech(msg.content);
    if (!cleanText) return;

    const utterance = new SpeechSynthesisUtterance(cleanText);
    utterance.rate = 1.0;
    utterance.onend = () => setSpeakingId(null);
    utterance.onerror = () => setSpeakingId(null);
    setSpeakingId(msg.id);
    window.speechSynthesis.speak(utterance);
  };

  const handleCopyMessage = async (msg: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(msg.content);
      setCopiedId(msg.id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const handleSaveEdit = async (messageId: number) => {
    const trimmed = editingText.trim();
    if (!trimmed) {
      setEditingMessageId(null);
      return;
    }
    setEditingMessageId(null);
    setEditingText('');
    await onEditMessage(messageId, trimmed);
  };

  const lastAssistantId = (() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i]?.role === 'assistant') {
        return messages[i]?.id ?? null;
      }
    }
    return null;
  })();

  const canSend = (Boolean(input.trim()) || Boolean(attachment)) && !isStreaming && creditsRemaining > 0;

  return (
    <div className="flex flex-col flex-1 min-h-0">
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-3xl mx-auto space-y-6">
          {messagesLoading ? (
            <div className="space-y-4 py-8">
              <div className="h-12 w-3/4 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse ml-auto" />
              <div className="h-24 w-5/6 rounded-2xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
            </div>
          ) : messages.length === 0 && !isStreaming ? (
            <div className="py-6 sm:py-12 flex flex-col items-center text-center space-y-6">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#090E1A]">
                {mascotFailed ? (
                  <div className="w-full h-full flex items-center justify-center bg-gradient-to-br from-blue-600/20 to-violet-600/20">
                    <Bot className="w-10 h-10 text-blue-400" />
                  </div>
                ) : (
                  <img
                    src={MASCOT_SRC}
                    alt="NEXO AI mascot"
                    referrerPolicy="no-referrer"
                    onError={() => setMascotFailed(true)}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>

              <div className="space-y-2 max-w-md">
                <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
                  What can I help you build or solve?
                </h1>
                <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                  Type or speak your question, attach PDF, Word, CSV, or image files, and pick your speed mode below.
                </p>
              </div>

              <div className="w-full grid grid-cols-1 sm:grid-cols-2 gap-3 text-left pt-2">
                {STARTER_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    disabled={creditsRemaining <= 0}
                    onClick={() => void onSendMessage(prompt, null)}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 hover:bg-slate-100 dark:hover:bg-slate-800/70 disabled:opacity-50 p-4 text-xs sm:text-sm text-slate-700 dark:text-slate-200 leading-relaxed transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {messages.map((msg) => {
                if (msg.role === 'user') {
                  const isEditing = editingMessageId === msg.id;
                  if (isEditing) {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="w-full sm:max-w-[82%] rounded-2xl border border-blue-500 bg-white dark:bg-slate-900 p-3 space-y-2.5">
                          <textarea
                            rows={3}
                            value={editingText}
                            onChange={(e) => setEditingText(e.target.value)}
                            autoFocus
                            aria-label="Edit message"
                            className="w-full resize-none rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                          />
                          <div className="flex items-center justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingMessageId(null);
                                setEditingText('');
                              }}
                              className="h-9 px-3.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!editingText.trim() || isStreaming || creditsRemaining <= 0}
                              onClick={() => void handleSaveEdit(msg.id)}
                              className="h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-semibold text-white cursor-pointer"
                            >
                              Save & send
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  }

                  return (
                    <div key={msg.id} className="group flex flex-col items-end gap-1">
                      <div className="max-w-[88%] sm:max-w-[78%] rounded-2xl rounded-tr-sm bg-blue-600 text-white px-4 py-3 space-y-2">
                        {msg.attachmentName && (
                          <div className="inline-flex items-center gap-1.5 text-xs text-blue-100 border-b border-blue-400/40 pb-1.5">
                            <Paperclip className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate max-w-[220px]">{msg.attachmentName}</span>
                          </div>
                        )}
                        <p className="text-sm sm:text-[15px] leading-relaxed whitespace-pre-wrap break-words">
                          {msg.content}
                        </p>
                      </div>
                      {!isStreaming && creditsRemaining > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setEditingMessageId(msg.id);
                            setEditingText(msg.content);
                          }}
                          className="inline-flex items-center gap-1 px-1 text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Edit</span>
                        </button>
                      )}
                    </div>
                  );
                }

                const isLatestAssistant = msg.id === lastAssistantId;
                const sources = parseSources(msg.sourcesJson);
                const followUps = isLatestAssistant ? parseFollowUps(msg.followUpsJson) : [];

                return (
                  <div key={msg.id} className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#090E1A] shrink-0 mt-0.5">
                      {mascotFailed ? (
                        <div className="w-full h-full flex items-center justify-center">
                          <Bot className="w-4 h-4 text-blue-400" />
                        </div>
                      ) : (
                        <img
                          src={MASCOT_SRC}
                          alt="NEXO AI"
                          referrerPolicy="no-referrer"
                          onError={() => setMascotFailed(true)}
                          className="w-full h-full object-cover"
                        />
                      )}
                    </div>

                    <div className="min-w-0 flex-1 space-y-2.5">
                      <MarkdownMessage content={msg.content} />

                      {sources.length > 0 && (
                        <div className="pt-1 space-y-1.5 border-t border-slate-200/70 dark:border-slate-800/80">
                          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            Web Sources
                          </p>
                          <div className="flex flex-wrap gap-2">
                            {sources.map((src) => (
                              <a
                                key={src.url}
                                href={src.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 max-w-full rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                              >
                                <span className="truncate max-w-[200px]">{src.title}</span>
                                <ExternalLink className="w-3 h-3 shrink-0" />
                              </a>
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-4 pt-0.5">
                        <button
                          type="button"
                          onClick={() => void handleCopyMessage(msg)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          {copiedId === msg.id ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                          <span>{copiedId === msg.id ? 'Copied' : 'Copy'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleToggleReadAloud(msg)}
                          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                        >
                          {speakingId === msg.id ? (
                            <VolumeX className="w-3.5 h-3.5 text-blue-500" />
                          ) : (
                            <Volume2 className="w-3.5 h-3.5" />
                          )}
                          <span>{speakingId === msg.id ? 'Stop audio' : 'Read aloud'}</span>
                        </button>

                        {isLatestAssistant && !isStreaming && creditsRemaining > 0 && (
                          <button
                            type="button"
                            onClick={() => void onRegenerate()}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white transition-colors cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Regenerate</span>
                          </button>
                        )}
                      </div>

                      {followUps.length > 0 && !isStreaming && creditsRemaining > 0 && (
                        <div className="pt-2 flex flex-wrap gap-2">
                          {followUps.map((suggestion) => (
                            <button
                              key={suggestion}
                              type="button"
                              onClick={() => void onSendMessage(suggestion, null)}
                              className="text-left rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 hover:bg-slate-100 dark:hover:bg-slate-800 px-3 py-2 text-xs text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                            >
                              {suggestion}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}

              {isStreaming && (
                <div className="flex items-start gap-3">
                  <div className="w-8 h-8 rounded-lg overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#090E1A] shrink-0 mt-0.5">
                    {mascotFailed ? (
                      <div className="w-full h-full flex items-center justify-center">
                        <Bot className="w-4 h-4 text-blue-400" />
                      </div>
                    ) : (
                      <img
                        src={MASCOT_SRC}
                        alt="NEXO AI"
                        referrerPolicy="no-referrer"
                        onError={() => setMascotFailed(true)}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    {streamingText ? (
                      <MarkdownMessage content={streamingText} />
                    ) : (
                      <p className="text-sm text-slate-500 dark:text-slate-400 py-1">
                        {webSearch ? 'Searching the web…' : 'Thinking…'}
                      </p>
                    )}
                  </div>
                </div>
              )}
            </>
          )}

          <div ref={scrollAnchorRef} />
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-200/80 dark:border-slate-800/80 bg-white/95 dark:bg-[#090E1A]/95 backdrop-blur-md px-3 sm:px-6 py-2.5 sm:py-3">
        <div className="max-w-3xl mx-auto space-y-2">
          {(chatError || localError) && (
            <div
              role="alert"
              className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs sm:text-sm text-red-800 dark:text-red-200"
            >
              <span>{chatError || localError}</span>
              <div className="flex items-center gap-3 shrink-0">
                {chatError && (
                  <button
                    type="button"
                    onClick={onRetryLast}
                    className="inline-flex items-center gap-1 font-medium underline underline-offset-2 cursor-pointer"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Retry</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    onDismissError();
                    setLocalError(null);
                  }}
                  aria-label="Dismiss error"
                  className="hover:opacity-70 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {attachment && (
            <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <Paperclip className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                <span className="font-medium text-slate-900 dark:text-white truncate">
                  {attachment.name}
                </span>
                <span className="text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0 font-mono tabular-nums">
                  {formatFileSize(attachment.sizeBytes)}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="Remove attached file"
                className="p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <div className="flex items-center justify-between gap-2 overflow-x-auto pb-0.5">
            <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 shrink-0">
              {(['fast', 'balanced', 'deep'] as ThinkingMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => onChangeThinkingMode(mode)}
                  className={`h-7 px-2.5 rounded-md text-xs font-medium capitalize transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    thinkingMode === mode
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onToggleWebSearch}
              aria-pressed={webSearch}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                webSearch
                  ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Globe className="w-3.5 h-3.5" />
              <span>Web search</span>
            </button>
          </div>

          <div className="flex items-end gap-1.5 sm:gap-2 rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50 dark:bg-slate-900/90 p-1.5 sm:p-2 focus-within:ring-2 focus-within:ring-blue-500/40">
            <input
              ref={fileInputRef}
              type="file"
              accept={ACCEPTED_TYPES}
              onChange={(e) => void handleFileChange(e)}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={isStreaming}
              aria-label="Attach file"
              title="Attach image, PDF, DOCX, TXT, CSV, MD, or JSON"
              className="inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors shrink-0 cursor-pointer"
            >
              <Paperclip className="w-5 h-5" />
            </button>

            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder={isListening ? 'Listening… speak now' : 'Message NEXO AI…'}
              aria-label="Message NEXO AI"
              className="flex-1 min-w-0 max-h-40 resize-none bg-transparent py-2.5 px-1 text-sm sm:text-[15px] text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none leading-relaxed"
            />

            <button
              type="button"
              onClick={handleToggleVoiceInput}
              disabled={isStreaming}
              aria-label={isListening ? 'Stop voice input' : 'Voice input'}
              title={isListening ? 'Stop listening' : 'Speak your message'}
              className={`inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-xl transition-colors shrink-0 cursor-pointer ${
                isListening
                  ? 'bg-red-600 text-white'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 disabled:opacity-40'
              }`}
            >
              {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
            </button>

            {isStreaming ? (
              <button
                type="button"
                onClick={onStopStreaming}
                aria-label="Stop response"
                className="inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 transition-opacity shrink-0 cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void handleSubmit()}
                disabled={!canSend}
                aria-label="Send message"
                className="inline-flex items-center justify-center w-10 h-10 sm:w-11 sm:h-11 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 text-white hover:from-blue-500 hover:to-violet-500 disabled:opacity-40 transition-all shrink-0 cursor-pointer"
              >
                <ArrowUp className="w-5 h-5" />
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
