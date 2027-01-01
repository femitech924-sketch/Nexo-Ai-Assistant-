import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Check,
  Copy,
  Download,
  FilePlus2,
  FileSearch,
  FileText,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { MarkdownMessage } from './MarkdownMessage.tsx';
import type {
  DocumentFormat,
  GeneratedDocumentSummary,
  PendingAttachment,
} from '../types.ts';

const DOCX_MIME =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const ACCEPTED_DOC_TYPES =
  `application/pdf,.docx,${DOCX_MIME},text/plain,text/csv,text/markdown,application/json,image/png,image/jpeg,image/webp`;
const MAX_CLIENT_BYTES = 8 * 1024 * 1024;

interface DocumentStudioProps {
  creditsRemaining: number;
  onCreditsUpdate: (creditsRemaining: number, creditsUsed: number, docDelta?: number) => void;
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
      const idx = result.indexOf(',');
      if (idx === -1) {
        reject(new Error('Could not read file data.'));
        return;
      }
      resolve(result.slice(idx + 1));
    };
    reader.onerror = () => reject(new Error('Could not read the selected file.'));
    reader.readAsDataURL(file);
  });
}

function formatDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

export function DocumentStudio({ creditsRemaining, onCreditsUpdate }: DocumentStudioProps) {
  const [tab, setTab] = useState<'analyze' | 'create'>('analyze');

  // Analyze state
  const [analyzeFile, setAnalyzeFile] = useState<PendingAttachment | null>(null);
  const [analyzeMode, setAnalyzeMode] = useState<'summarize' | 'key_points' | 'action_items' | 'qa'>('summarize');
  const [question, setQuestion] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<string | null>(null);
  const [analysisCopied, setAnalysisCopied] = useState(false);

  // Create state
  const [docTitle, setDocTitle] = useState('');
  const [docFormat, setDocFormat] = useState<DocumentFormat>('pdf');
  const [docPrompt, setDocPrompt] = useState('');
  const [createSourceFile, setCreateSourceFile] = useState<PendingAttachment | null>(null);
  const [generating, setGenerating] = useState(false);

  // Library state
  const [documents, setDocuments] = useState<GeneratedDocumentSummary[]>([]);
  const [docsLoading, setDocsLoading] = useState(true);
  const [previewDoc, setPreviewDoc] = useState<GeneratedDocumentSummary | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const analyzeInputRef = useRef<HTMLInputElement | null>(null);
  const createInputRef = useRef<HTMLInputElement | null>(null);

  const loadDocuments = useCallback(async () => {
    setDocsLoading(true);
    try {
      const res = await authFetch('/api/documents');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load documents.');
      }
      const allDocs = (data.documents ?? []) as GeneratedDocumentSummary[];
      setDocuments(allDocs.filter((d) => d.format !== 'pptx'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved documents.');
    } finally {
      setDocsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDocuments();
  }, [loadDocuments]);

  const readSelectedFile = async (
    e: ChangeEvent<HTMLInputElement>,
    setter: (att: PendingAttachment | null) => void,
  ) => {
    setError(null);
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    if (file.size > MAX_CLIENT_BYTES) {
      setError('File is too large. Please upload a file smaller than 8 MB.');
      return;
    }

    let mimeType = file.type.toLowerCase();
    const lower = file.name.toLowerCase();
    if (!mimeType || mimeType === 'application/octet-stream') {
      if (lower.endsWith('.docx')) mimeType = DOCX_MIME;
      else if (lower.endsWith('.pdf')) mimeType = 'application/pdf';
      else if (lower.endsWith('.csv')) mimeType = 'text/csv';
      else if (lower.endsWith('.md')) mimeType = 'text/markdown';
      else if (lower.endsWith('.json')) mimeType = 'application/json';
      else if (lower.endsWith('.txt')) mimeType = 'text/plain';
    }

    try {
      const base64Data = await fileToBase64(file);
      setter({
        name: file.name,
        mimeType: mimeType || 'text/plain',
        base64Data,
        sizeBytes: file.size,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read file.');
    }
  };

  const handleAnalyze = async () => {
    if (!analyzeFile) {
      setError('Please upload a PDF, DOCX, TXT, CSV, or image file first.');
      return;
    }
    if (analyzeMode === 'qa' && !question.trim()) {
      setError('Please enter your question about the file.');
      return;
    }

    setAnalyzing(true);
    setError(null);
    setNotice(null);
    setAnalysisResult(null);

    try {
      const res = await authFetch('/api/documents/analyze', {
        method: 'POST',
        body: JSON.stringify({
          attachment: {
            name: analyzeFile.name,
            mimeType: analyzeFile.mimeType,
            base64Data: analyzeFile.base64Data,
          },
          mode: analyzeMode,
          question: question.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not analyze this document.');
      }
      setAnalysisResult(String(data.result || ''));
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to analyze document.');
    } finally {
      setAnalyzing(false);
    }
  };

  const handleGenerate = async () => {
    if (!docPrompt.trim()) {
      setError('Please describe the document you want to create.');
      return;
    }

    setGenerating(true);
    setError(null);
    setNotice(null);

    try {
      const res = await authFetch('/api/documents/generate', {
        method: 'POST',
        body: JSON.stringify({
          title: docTitle.trim(),
          format: docFormat,
          prompt: docPrompt.trim(),
          attachment: createSourceFile
            ? {
                name: createSourceFile.name,
                mimeType: createSourceFile.mimeType,
                base64Data: createSourceFile.base64Data,
              }
            : null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not generate document.');
      }
      const created = data.document as GeneratedDocumentSummary;
      setDocuments((prev) => [created, ...prev]);
      setPreviewDoc(created);
      setNotice(`Created "${created.title}" (${created.format.toUpperCase()}). Ready to download below.`);
      setDocPrompt('');
      setDocTitle('');
      setCreateSourceFile(null);

      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed, 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate document.');
    } finally {
      setGenerating(false);
    }
  };

  const handleDownload = async (doc: GeneratedDocumentSummary) => {
    setDownloadingId(doc.id);
    setError(null);
    try {
      const res = await authFetch(`/api/documents/${doc.id}/download`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Download failed.');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const safeName = match?.[1] || `nexo-document.${doc.format}`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = safeName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download file.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleDelete = async (docId: number) => {
    setError(null);
    try {
      const res = await authFetch(`/api/documents/${docId}`, { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not delete document.');
      }
      setDocuments((prev) => prev.filter((d) => d.id !== docId));
      if (previewDoc?.id === docId) setPreviewDoc(null);
      setConfirmDeleteId(null);
      onCreditsUpdate(creditsRemaining, -1, -1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete document.');
    }
  };

  const handleCopyAnalysis = async () => {
    if (!analysisResult) return;
    try {
      await navigator.clipboard.writeText(analysisResult);
      setAnalysisCopied(true);
      window.setTimeout(() => setAnalysisCopied(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Document Studio
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Read PDF, Word DOCX, TXT, and CSV files, or generate real downloadable documents.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => {
              setTab('analyze');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'analyze'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileSearch className="w-3.5 h-3.5" />
            <span>Analyze file</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('create');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'create'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FilePlus2 className="w-3.5 h-3.5" />
            <span>Create document</span>
          </button>
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss error"
            className="cursor-pointer hover:opacity-70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="flex items-center justify-between gap-3 rounded-xl border border-emerald-300 dark:border-emerald-900/70 bg-emerald-50 dark:bg-emerald-950/40 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-200"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            aria-label="Dismiss message"
            className="cursor-pointer hover:opacity-70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {tab === 'analyze' ? (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
            <input
              ref={analyzeInputRef}
              type="file"
              accept={ACCEPTED_DOC_TYPES}
              onChange={(e) => void readSelectedFile(e, setAnalyzeFile)}
              className="hidden"
            />

            {analyzeFile ? (
              <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-4 py-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileText className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {analyzeFile.name}
                    </p>
                    <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatFileSize(analyzeFile.sizeBytes)}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setAnalyzeFile(null);
                    setAnalysisResult(null);
                  }}
                  aria-label="Remove file"
                  className="p-2 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => analyzeInputRef.current?.click()}
                className="w-full rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 bg-slate-50/70 dark:bg-slate-900/40 px-4 py-8 flex flex-col items-center gap-2 text-center transition-colors cursor-pointer"
              >
                <Upload className="w-6 h-6 text-blue-600 dark:text-blue-400" />
                <span className="text-sm font-medium text-slate-900 dark:text-white">
                  Tap to upload a document
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  PDF, Word DOCX, TXT, CSV, MD, JSON, or image · up to 8 MB
                </span>
              </button>
            )}

            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                What should NEXO AI do?
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['summarize', 'Summarize'],
                    ['key_points', 'Key points'],
                    ['action_items', 'Action items'],
                    ['qa', 'Ask question'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setAnalyzeMode(value)}
                    className={`h-10 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      analyzeMode === value
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {analyzeMode === 'qa' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="doc-question"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Your question
                </label>
                <input
                  id="doc-question"
                  type="text"
                  value={question}
                  onChange={(e) => setQuestion(e.target.value)}
                  placeholder="e.g., What is the payment deadline mentioned in this contract?"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>
            )}

            <button
              type="button"
              disabled={!analyzeFile || analyzing || creditsRemaining <= 0}
              onClick={() => void handleAnalyze()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold transition-all cursor-pointer"
            >
              {analyzing ? 'Reading document…' : 'Analyze document (1 credit)'}
            </button>
          </div>

          {analysisResult && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Analysis Result
                </h2>
                <button
                  type="button"
                  onClick={() => void handleCopyAnalysis()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  {analysisCopied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{analysisCopied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <MarkdownMessage content={analysisResult} />
            </div>
          )}
        </section>
      ) : (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Export format
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    ['pdf', 'PDF (.pdf)'],
                    ['docx', 'Word (.docx)'],
                    ['csv', 'CSV (.csv)'],
                    ['txt', 'Text (.txt)'],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setDocFormat(value)}
                    className={`h-10 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      docFormat === value
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="doc-title"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Document title
              </label>
              <input
                id="doc-title"
                type="text"
                value={docTitle}
                onChange={(e) => setDocTitle(e.target.value)}
                placeholder="e.g., Q1 Business Proposal"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="doc-prompt"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Describe what NEXO AI should write
              </label>
              <textarea
                id="doc-prompt"
                rows={4}
                value={docPrompt}
                onChange={(e) => setDocPrompt(e.target.value)}
                placeholder={
                  docFormat === 'csv'
                    ? 'e.g., Create a monthly personal budget tracker with columns for Category, Planned, Actual, Notes across 10 everyday expenses.'
                    : 'e.g., Write a clean 1-page business proposal introducing FEMITECH EMPIRE digital services to local small businesses.'
                }
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
            </div>

            <div className="space-y-2">
              <input
                ref={createInputRef}
                type="file"
                accept={ACCEPTED_DOC_TYPES}
                onChange={(e) => void readSelectedFile(e, setCreateSourceFile)}
                className="hidden"
              />
              {createSourceFile ? (
                <div className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs">
                  <FileText className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
                  <span className="truncate max-w-[200px] text-slate-900 dark:text-white">
                    {createSourceFile.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCreateSourceFile(null)}
                    aria-label="Remove reference file"
                    className="text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => createInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline underline-offset-4 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>Optional: attach a source file to convert or build from</span>
                </button>
              )}
            </div>

            <button
              type="button"
              disabled={!docPrompt.trim() || generating || creditsRemaining < 2}
              onClick={() => void handleGenerate()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold transition-all cursor-pointer"
            >
              {generating
                ? `Creating ${docFormat.toUpperCase()}…`
                : `Create ${docFormat.toUpperCase()} (2 credits)`}
            </button>
          </div>
        </section>
      )}

      {previewDoc && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                {previewDoc.title}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {previewDoc.format.toUpperCase()} preview · {formatDate(previewDoc.createdAt)}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                disabled={downloadingId === previewDoc.id}
                onClick={() => void handleDownload(previewDoc)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {downloadingId === previewDoc.id
                    ? 'Preparing…'
                    : `Download .${previewDoc.format}`}
                </span>
              </button>
              <button
                type="button"
                onClick={() => setPreviewDoc(null)}
                aria-label="Close preview"
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {previewDoc.format === 'csv' ? (
            <pre className="p-4 rounded-xl bg-slate-900 text-slate-100 text-xs overflow-x-auto font-mono leading-relaxed">
              {previewDoc.content}
            </pre>
          ) : (
            <MarkdownMessage content={previewDoc.content} />
          )}
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Your Saved Documents
        </h2>

        {docsLoading ? (
          <div className="space-y-2">
            <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
          </div>
        ) : documents.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 px-5 py-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No generated documents yet. Switch to Create document above to make your first PDF, Word, CSV, or TXT file.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
            {documents.map((doc) => (
              <div
                key={doc.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5"
              >
                <button
                  type="button"
                  onClick={() => setPreviewDoc(doc)}
                  className="text-left min-w-0 flex-1 space-y-0.5 cursor-pointer"
                >
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {doc.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {doc.format.toUpperCase()} · {formatDate(doc.createdAt)}
                  </p>
                </button>

                <div className="flex items-center gap-2 shrink-0">
                  {confirmDeleteId === doc.id ? (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleDelete(doc.id)}
                        className="h-8 px-3 rounded-lg bg-red-600 hover:bg-red-500 text-xs font-medium text-white cursor-pointer"
                      >
                        Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="h-8 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                      >
                        Cancel
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={downloadingId === doc.id}
                        onClick={() => void handleDownload(doc)}
                        className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-100 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{downloadingId === doc.id ? 'Preparing…' : 'Download'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(doc.id)}
                        aria-label={`Delete ${doc.title}`}
                        className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
