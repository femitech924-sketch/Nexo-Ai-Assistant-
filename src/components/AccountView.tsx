import { useEffect, useState } from 'react';
import {
  Bot,
  Check,
  FileText,
  Image as ImageIcon,
  PenLine,
  Presentation,
  RefreshCw,
  Video,
  Wrench,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type { UsageLogEntry, UserProfile } from '../types.ts';

interface AccountViewProps {
  profile: UserProfile | null;
  profileLoading: boolean;
  onRefreshProfile: () => void;
  onSaveInstructions: (instructions: string) => Promise<void>;
  onOpenAssistant: () => void;
  onOpenDocuments: () => void;
  onOpenWriting: () => void;
  onOpenSlides: () => void;
  onOpenTools: () => void;
}

const STUDIOS = [
  {
    name: 'AI Assistant',
    status: 'Active',
    action: 'assistant' as const,
    detail: 'Streaming chat, web search toggle, voice input, read aloud, edit & resend, and memory.',
    icon: Bot,
  },
  {
    name: 'Document Studio',
    status: 'Active',
    action: 'documents' as const,
    detail: 'Read PDF, Word DOCX, TXT, and CSV files and download real PDF, DOCX, CSV, and TXT files.',
    icon: FileText,
  },
  {
    name: 'Image Generator',
    status: 'Phase 7',
    action: null,
    detail: 'Text-to-image generation with styles, previews, and saved history.',
    icon: ImageIcon,
  },
  {
    name: 'Video Generator',
    status: 'Phase 8',
    action: null,
    detail: 'Text-to-video creation, aspect ratios, job tracking, and MP4 downloads.',
    icon: Video,
  },
  {
    name: 'Writing & SEO Studio',
    status: 'Active',
    action: 'writing' as const,
    detail: 'Emails, proposals, CVs, translation, before/after edit highlights, and SEO checker.',
    icon: PenLine,
  },
  {
    name: 'Presentation Studio',
    status: 'Active',
    action: 'slides' as const,
    detail: 'AI slide decks with live preview, inline editing, speaker notes, and PPTX downloads.',
    icon: Presentation,
  },
  {
    name: 'Productivity Tools',
    status: 'Active',
    action: 'tools' as const,
    detail: 'Summarizer, translator, goal planner, calculator, and cloud-synced tasks.',
    icon: Wrench,
  },
];

function formatDateTime(iso: string): string {
  try {
    return new Date(iso).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function AccountView({
  profile,
  profileLoading,
  onRefreshProfile,
  onSaveInstructions,
  onOpenAssistant,
  onOpenDocuments,
  onOpenWriting,
  onOpenSlides,
  onOpenTools,
}: AccountViewProps) {
  const [logs, setLogs] = useState<UsageLogEntry[]>([]);
  const [logsLoading, setLogsLoading] = useState(true);
  const [logsError, setLogsError] = useState<string | null>(null);

  const [instructions, setInstructions] = useState(profile?.customInstructions ?? '');
  const [savingMemory, setSavingMemory] = useState(false);
  const [memorySaved, setMemorySaved] = useState(false);
  const [memoryError, setMemoryError] = useState<string | null>(null);

  useEffect(() => {
    setInstructions(profile?.customInstructions ?? '');
  }, [profile?.customInstructions]);

  const loadLogs = async () => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const res = await authFetch('/api/usage');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load usage history.');
      }
      setLogs((data.logs ?? []) as UsageLogEntry[]);
    } catch (err) {
      setLogsError(err instanceof Error ? err.message : 'Unable to load usage history.');
    } finally {
      setLogsLoading(false);
    }
  };

  useEffect(() => {
    void loadLogs();
  }, [profile?.creditsUsed]);

  const handleSaveMemory = async () => {
    setSavingMemory(true);
    setMemoryError(null);
    setMemorySaved(false);
    try {
      await onSaveInstructions(instructions);
      setMemorySaved(true);
      window.setTimeout(() => setMemorySaved(false), 2200);
    } catch (err) {
      setMemoryError(err instanceof Error ? err.message : 'Unable to save memory.');
    } finally {
      setSavingMemory(false);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-10">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Account & Studios
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Manage personal memory, track credits, and open your active NEXO AI studios.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            onRefreshProfile();
            void loadLogs();
          }}
          className="inline-flex items-center justify-center gap-2 h-10 px-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          <span>Refresh</span>
        </button>
      </div>

      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4" aria-label="Usage overview">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Plan</p>
          <p className="font-display text-xl font-bold text-slate-900 dark:text-white">
            {profileLoading ? '—' : profile?.plan ?? 'FREE'}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Credits Left</p>
          <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {profileLoading ? '—' : profile?.creditsRemaining ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Saved Chats</p>
          <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {profileLoading ? '—' : profile?.conversationCount ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 p-4 space-y-1">
          <p className="text-xs text-slate-500 dark:text-slate-400">Documents</p>
          <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
            {profileLoading ? '—' : profile?.documentCount ?? 0}
          </p>
        </div>
      </section>

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-4">
        <div className="space-y-1">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Personal Memory (Custom Instructions)
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Tell NEXO AI about your business, preferred tone, or how you like answers formatted. Saved privately to your account and applied automatically in every chat and document.
          </p>
        </div>

        <textarea
          rows={4}
          maxLength={1500}
          value={instructions}
          onChange={(e) => setInstructions(e.target.value)}
          placeholder="e.g., I am the founder of FEMITECH EMPIRE. Keep replies clear, friendly, practical, and easy to read on a phone. When drafting emails, use a confident professional tone."
          aria-label="Personal memory instructions"
          className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
        />

        {memoryError && (
          <p className="text-xs text-red-600 dark:text-red-400">{memoryError}</p>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {instructions.length} / 1500
          </span>
          <button
            type="button"
            disabled={savingMemory}
            onClick={() => void handleSaveMemory()}
            className="inline-flex items-center gap-1.5 h-10 px-5 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold transition-all cursor-pointer"
          >
            {memorySaved ? <Check className="w-4 h-4" /> : null}
            <span>
              {savingMemory ? 'Saving…' : memorySaved ? 'Saved' : 'Save memory'}
            </span>
          </button>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          NEXO AI Studios
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {STUDIOS.map((studio) => {
            const Icon = studio.icon;
            const isActive = studio.status === 'Active';
            return (
              <div
                key={studio.name}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 flex flex-col gap-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <Icon className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <span
                    className={`text-xs font-medium whitespace-nowrap ${
                      isActive
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {studio.status}
                  </span>
                </div>
                <div className="space-y-1 flex-1">
                  <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {studio.name}
                  </h3>
                  <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                    {studio.detail}
                  </p>
                </div>
                {studio.action === 'assistant' && (
                  <button
                    type="button"
                    onClick={onOpenAssistant}
                    className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold self-start transition-colors cursor-pointer"
                  >
                    Open Assistant
                  </button>
                )}
                {studio.action === 'documents' && (
                  <button
                    type="button"
                    onClick={onOpenDocuments}
                    className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold self-start transition-colors cursor-pointer"
                  >
                    Open Document Studio
                  </button>
                )}
                {studio.action === 'writing' && (
                  <button
                    type="button"
                    onClick={onOpenWriting}
                    className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold self-start transition-colors cursor-pointer"
                  >
                    Open Writing Studio
                  </button>
                )}
                {studio.action === 'slides' && (
                  <button
                    type="button"
                    onClick={onOpenSlides}
                    className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold self-start transition-colors cursor-pointer"
                  >
                    Open Presentation Studio
                  </button>
                )}
                {studio.action === 'tools' && (
                  <button
                    type="button"
                    onClick={onOpenTools}
                    className="h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold self-start transition-colors cursor-pointer"
                  >
                    Open Tools
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Recent Credit Activity
        </h2>

        {logsError ? (
          <div className="rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200">
            {logsError}
          </div>
        ) : logsLoading ? (
          <div className="space-y-2">
            <div className="h-11 rounded-lg bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-11 rounded-lg bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
          </div>
        ) : logs.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/50 px-5 py-8 text-center space-y-2">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No usage recorded yet. Start a chat or generate a document to see credit logs here.
            </p>
            <button
              type="button"
              onClick={onOpenAssistant}
              className="inline-flex items-center justify-center h-9 px-4 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold transition-colors cursor-pointer"
            >
              Start chatting
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
            <table className="w-full text-left text-xs sm:text-sm">
              <thead className="bg-slate-50 dark:bg-slate-800/70 text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="px-4 py-3 font-medium">Feature</th>
                  <th className="px-4 py-3 font-medium">Activity</th>
                  <th className="px-4 py-3 font-medium text-right">Credits</th>
                  <th className="px-4 py-3 font-medium text-right">Time</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {logs.map((entry) => (
                  <tr key={entry.id}>
                    <td className="px-4 py-3 capitalize font-medium text-slate-900 dark:text-white">
                      {entry.feature}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-slate-400 max-w-xs truncate">
                      {entry.metadata || 'AI request'}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-900 dark:text-white">
                      -{entry.creditsCost}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-right text-slate-500 dark:text-slate-400 whitespace-nowrap">
                      {formatDateTime(entry.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
