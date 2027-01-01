import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Edit3,
  MessageSquareText,
  Presentation,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import type {
  GeneratedDocumentSummary,
  PresentationDeck,
  PresentationSlide,
  PresentationTheme,
  SlideLayout,
} from '../types.ts';

interface PresentationStudioProps {
  creditsRemaining: number;
  onCreditsUpdate: (creditsRemaining: number, creditsUsed: number, docDelta?: number) => void;
}

const AUDIENCES = [
  'Business Pitch',
  'Client Proposal',
  'Workshop / Training',
  'Educational Lesson',
  'Product Launch',
  'Executive Summary',
];

const SLIDE_COUNTS = [4, 6, 8, 10, 12];

const THEME_OPTIONS: Array<{
  id: PresentationTheme;
  label: string;
  swatch: string;
  slideBg: string;
  coverBg: string;
  cardBg: string;
  accentBar: string;
  titleText: string;
  bodyText: string;
  mutedText: string;
}> = [
  {
    id: 'midnight',
    label: 'Midnight Navy',
    swatch: 'bg-[#090E1A] ring-blue-500',
    slideBg: 'bg-[#090E1A]',
    coverBg: 'bg-gradient-to-br from-[#090E1A] via-[#0F172A] to-[#1E1B4B]',
    cardBg: 'bg-[#111A2E]',
    accentBar: 'bg-blue-500',
    titleText: 'text-white',
    bodyText: 'text-slate-200',
    mutedText: 'text-blue-300',
  },
  {
    id: 'ocean',
    label: 'Ocean Blue',
    swatch: 'bg-[#0C4A6E] ring-sky-400',
    slideBg: 'bg-slate-50',
    coverBg: 'bg-gradient-to-br from-[#0C4A6E] to-[#0284C7]',
    cardBg: 'bg-slate-200/80',
    accentBar: 'bg-sky-600',
    titleText: 'text-slate-900',
    bodyText: 'text-slate-700',
    mutedText: 'text-sky-700',
  },
  {
    id: 'slate',
    label: 'Clean Slate',
    swatch: 'bg-slate-800 ring-slate-400',
    slideBg: 'bg-white',
    coverBg: 'bg-slate-900',
    cardBg: 'bg-slate-100',
    accentBar: 'bg-slate-900',
    titleText: 'text-slate-900',
    bodyText: 'text-slate-600',
    mutedText: 'text-slate-500',
  },
  {
    id: 'violet',
    label: 'Violet Modern',
    swatch: 'bg-[#1E1B4B] ring-violet-500',
    slideBg: 'bg-[#0F0D1F]',
    coverBg: 'bg-gradient-to-br from-[#1E1B4B] via-[#2E1065] to-[#0F0D1F]',
    cardBg: 'bg-[#1C1836]',
    accentBar: 'bg-violet-500',
    titleText: 'text-white',
    bodyText: 'text-violet-100',
    mutedText: 'text-violet-300',
  },
];

function safeParseDeck(doc: GeneratedDocumentSummary): PresentationDeck | null {
  try {
    const parsed = JSON.parse(doc.content) as PresentationDeck;
    if (!parsed || !Array.isArray(parsed.slides) || parsed.slides.length === 0) return null;
    return parsed;
  } catch {
    return null;
  }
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

export function PresentationStudio({
  creditsRemaining,
  onCreditsUpdate,
}: PresentationStudioProps) {
  const [topic, setTopic] = useState('');
  const [audience, setAudience] = useState('Business Pitch');
  const [slideCount, setSlideCount] = useState(6);
  const [theme, setTheme] = useState<PresentationTheme>('midnight');
  const [generating, setGenerating] = useState(false);

  const [savedDecks, setSavedDecks] = useState<GeneratedDocumentSummary[]>([]);
  const [loadingList, setLoadingList] = useState(true);

  const [activeDocId, setActiveDocId] = useState<number | null>(null);
  const [activeDeck, setActiveDeck] = useState<PresentationDeck | null>(null);
  const [activeSlideIndex, setActiveSlideIndex] = useState(0);
  const [showNotes, setShowNotes] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadDecks = useCallback(async () => {
    setLoadingList(true);
    try {
      const res = await authFetch('/api/documents');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load presentations.');
      }
      const docs = (data.documents ?? []) as GeneratedDocumentSummary[];
      setSavedDecks(docs.filter((d) => d.format === 'pptx'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load saved presentations.');
    } finally {
      setLoadingList(false);
    }
  }, []);

  useEffect(() => {
    void loadDecks();
  }, [loadDecks]);

  const handleGenerate = async () => {
    if (!topic.trim()) {
      setError('Please describe the topic for your presentation.');
      return;
    }
    setGenerating(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/presentations/generate', {
        method: 'POST',
        body: JSON.stringify({
          topic: topic.trim(),
          audience,
          slideCount,
          theme,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not create presentation.');
      }
      const createdDoc = data.document as GeneratedDocumentSummary;
      const createdDeck = data.deck as PresentationDeck;
      setSavedDecks((prev) => [createdDoc, ...prev]);
      setActiveDocId(createdDoc.id);
      setActiveDeck(createdDeck);
      setActiveSlideIndex(0);
      setEditing(false);
      setDirty(false);
      setTopic('');
      setNotice(`Created "${createdDeck.deckTitle}" (${createdDeck.slides.length} slides). Ready to download as .pptx.`);
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed, 1);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate presentation.');
    } finally {
      setGenerating(false);
    }
  };

  const handleOpenDeck = (doc: GeneratedDocumentSummary) => {
    const parsed = safeParseDeck(doc);
    if (!parsed) {
      setError('This presentation could not be opened for preview.');
      return;
    }
    setActiveDocId(doc.id);
    setActiveDeck(parsed);
    setActiveSlideIndex(0);
    setEditing(false);
    setDirty(false);
    setError(null);
  };

  const updateCurrentSlide = (patch: Partial<PresentationSlide>) => {
    if (!activeDeck) return;
    const nextSlides = activeDeck.slides.map((s, idx) =>
      idx === activeSlideIndex ? { ...s, ...patch } : s,
    );
    setActiveDeck({ ...activeDeck, slides: nextSlides });
    setDirty(true);
  };

  const handleSaveDeck = async () => {
    if (!activeDocId || !activeDeck) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch(`/api/presentations/${activeDocId}`, {
        method: 'PATCH',
        body: JSON.stringify({ deck: activeDeck }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save changes.');
      }
      const updatedDoc = data.document as GeneratedDocumentSummary;
      setSavedDecks((prev) => prev.map((d) => (d.id === updatedDoc.id ? updatedDoc : d)));
      setDirty(false);
      setNotice('Presentation changes saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save presentation.');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async (docId: number, fallbackTitle = 'nexo-presentation') => {
    if (dirty && docId === activeDocId) {
      await handleSaveDeck();
    }
    setDownloadingId(docId);
    setError(null);
    try {
      const res = await authFetch(`/api/documents/${docId}/download`);
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        throw new Error(data?.error || 'Download failed.');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('Content-Disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const safeName = match?.[1] || `${fallbackTitle.replace(/\s+/g, '-')}.pptx`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = safeName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download PowerPoint file.');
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
        throw new Error(data?.error || 'Could not delete presentation.');
      }
      setSavedDecks((prev) => prev.filter((d) => d.id !== docId));
      if (activeDocId === docId) {
        setActiveDocId(null);
        setActiveDeck(null);
      }
      setConfirmDeleteId(null);
      onCreditsUpdate(creditsRemaining, -1, -1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete presentation.');
    }
  };

  const activeTheme =
    THEME_OPTIONS.find((t) => t.id === (activeDeck?.theme ?? theme)) ?? THEME_OPTIONS[0]!;
  const currentSlide = activeDeck?.slides[activeSlideIndex] ?? null;
  const isCoverSlide = activeSlideIndex === 0 && currentSlide?.layout === 'title';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="space-y-1 pb-6 border-b border-slate-200 dark:border-slate-800">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
          Presentation Studio
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Turn any topic into a structured slide deck with speaker notes, edit inline, and download a real PowerPoint (.pptx) file.
        </p>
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
            aria-label="Dismiss notice"
            className="cursor-pointer hover:opacity-70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
        <div className="space-y-1.5">
          <label
            htmlFor="deck-topic"
            className="block text-xs font-medium text-slate-700 dark:text-slate-300"
          >
            Presentation topic & key points
          </label>
          <textarea
            id="deck-topic"
            rows={3}
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder="e.g., Pitch deck introducing FEMITECH EMPIRE's digital services for growing African businesses — web design, AI automation, and branding."
            className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
          />
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="space-y-1.5">
            <label
              htmlFor="deck-audience"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Goal / Audience
            </label>
            <select
              id="deck-audience"
              value={audience}
              onChange={(e) => setAudience(e.target.value)}
              className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            >
              {AUDIENCES.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Slides</p>
            <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800/80 h-11 items-center">
              {SLIDE_COUNTS.map((count) => (
                <button
                  key={count}
                  type="button"
                  onClick={() => setSlideCount(count)}
                  className={`h-9 rounded-lg text-xs font-mono tabular-nums font-medium transition-colors cursor-pointer ${
                    slideCount === count
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {count}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-medium text-slate-700 dark:text-slate-300">Theme</p>
            <div className="grid grid-cols-2 gap-1.5">
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTheme(t.id)}
                  className={`h-10 px-2.5 rounded-lg border text-xs font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                    theme === t.id
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  <span className={`w-3 h-3 rounded-full ring-1 shrink-0 ${t.swatch}`} />
                  <span className="truncate">{t.label.split(' ')[0]}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          type="button"
          disabled={!topic.trim() || generating || creditsRemaining < 2}
          onClick={() => void handleGenerate()}
          className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
        >
          <Sparkles className="w-4 h-4" />
          <span>{generating ? 'Building slides…' : `Create ${slideCount}-slide deck (2 credits)`}</span>
        </button>
      </section>

      {activeDeck && activeDocId && currentSlide && (
        <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div className="min-w-0 space-y-0.5">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white truncate">
                {activeDeck.deckTitle}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {activeDeck.slides.length} slides · {activeDeck.audience}
                {dirty ? ' · Unsaved edits' : ''}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <select
                aria-label="Change deck theme"
                value={activeDeck.theme}
                onChange={(e) => {
                  setActiveDeck({ ...activeDeck, theme: e.target.value as PresentationTheme });
                  setDirty(true);
                }}
                className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-900 dark:text-white"
              >
                {THEME_OPTIONS.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => setEditing((prev) => !prev)}
                className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-medium cursor-pointer ${
                  editing
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>{editing ? 'Done editing' : 'Edit slide'}</span>
              </button>

              {dirty && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleSaveDeck()}
                  className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{saving ? 'Saving…' : 'Save'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={downloadingId === activeDocId}
                onClick={() => void handleDownload(activeDocId, activeDeck.deckTitle)}
                className="inline-flex items-center gap-1.5 h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{downloadingId === activeDocId ? 'Preparing…' : 'Download .pptx'}</span>
              </button>
            </div>
          </div>

          {/* Slide preview stage */}
          <div
            className={`relative w-full aspect-video rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 shadow-sm flex flex-col ${
              isCoverSlide ? activeTheme.coverBg : activeTheme.slideBg
            }`}
          >
            <div className={`h-1.5 w-full shrink-0 ${activeTheme.accentBar}`} />

            {isCoverSlide ? (
              <div className="flex-1 flex flex-col justify-center px-6 sm:px-12 py-6 space-y-3 sm:space-y-4">
                <div className={`w-12 h-1 rounded-full ${activeTheme.accentBar}`} />
                <h3 className="font-display text-xl sm:text-3xl md:text-4xl font-bold text-white leading-tight max-w-3xl">
                  {activeDeck.deckTitle}
                </h3>
                {(activeDeck.subtitle || currentSlide.bullets[0]) && (
                  <p className="text-xs sm:text-base md:text-lg text-slate-200 max-w-2xl leading-relaxed">
                    {activeDeck.subtitle || currentSlide.bullets[0]}
                  </p>
                )}
                <p className="pt-4 text-[10px] sm:text-xs text-slate-300 tracking-wide">
                  NEXO AI · FEMITECH EMPIRE · {activeDeck.audience}
                </p>
              </div>
            ) : (
              <div className="flex-1 flex flex-col px-5 sm:px-10 py-4 sm:py-7 gap-3 sm:gap-5 overflow-y-auto">
                <div className="space-y-2">
                  <h3
                    className={`font-display text-base sm:text-2xl font-bold leading-tight ${activeTheme.titleText}`}
                  >
                    {currentSlide.title}
                  </h3>
                  <div className={`h-px w-full ${activeTheme.cardBg}`} />
                </div>

                {currentSlide.layout === 'quote' ? (
                  <div
                    className={`flex-1 rounded-xl ${activeTheme.cardBg} p-5 sm:p-8 flex flex-col items-center justify-center text-center gap-3`}
                  >
                    <p
                      className={`text-sm sm:text-xl italic font-medium leading-relaxed ${activeTheme.titleText}`}
                    >
                      “{currentSlide.bullets[0] || currentSlide.title}”
                    </p>
                    {currentSlide.bullets[1] && (
                      <p className={`text-xs sm:text-sm font-medium ${activeTheme.mutedText}`}>
                        {currentSlide.bullets[1]}
                      </p>
                    )}
                  </div>
                ) : currentSlide.layout === 'two_column' && currentSlide.bullets.length >= 2 ? (
                  <div className="flex-1 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
                    {[
                      currentSlide.bullets.slice(0, Math.ceil(currentSlide.bullets.length / 2)),
                      currentSlide.bullets.slice(Math.ceil(currentSlide.bullets.length / 2)),
                    ].map((col, colIdx) => (
                      <div key={colIdx} className={`rounded-xl ${activeTheme.cardBg} p-4 sm:p-5`}>
                        <ul className={`space-y-2 list-disc pl-4 text-xs sm:text-sm ${activeTheme.bodyText}`}>
                          {col.map((bullet, bIdx) => (
                            <li key={bIdx} className="leading-relaxed">
                              {bullet}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                ) : (
                  <ul
                    className={`flex-1 space-y-2 sm:space-y-3 list-disc pl-5 text-xs sm:text-base ${activeTheme.bodyText}`}
                  >
                    {currentSlide.bullets.map((bullet, bIdx) => (
                      <li key={bIdx} className="leading-relaxed">
                        {bullet}
                      </li>
                    ))}
                  </ul>
                )}

                <div
                  className={`flex items-center justify-between text-[10px] sm:text-xs font-mono tabular-nums ${activeTheme.mutedText}`}
                >
                  <span className="truncate">{activeDeck.deckTitle} · NEXO AI</span>
                  <span className="shrink-0 ml-2">
                    {activeSlideIndex + 1} / {activeDeck.slides.length}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Slide controls + thumb strip */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              disabled={activeSlideIndex === 0}
              onClick={() => setActiveSlideIndex((i) => Math.max(0, i - 1))}
              className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Prev</span>
            </button>

            <span className="text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
              Slide {activeSlideIndex + 1} of {activeDeck.slides.length}
            </span>

            <button
              type="button"
              disabled={activeSlideIndex >= activeDeck.slides.length - 1}
              onClick={() =>
                setActiveSlideIndex((i) => Math.min(activeDeck.slides.length - 1, i + 1))
              }
              className="inline-flex items-center gap-1 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 disabled:opacity-40 cursor-pointer"
            >
              <span>Next</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            {activeDeck.slides.map((s, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => setActiveSlideIndex(idx)}
                className={`px-3 py-2 rounded-lg border text-left min-w-[130px] max-w-[180px] shrink-0 transition-colors cursor-pointer ${
                  idx === activeSlideIndex
                    ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <p className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Slide {idx + 1}
                </p>
                <p className="text-xs font-medium truncate">{s.title}</p>
              </button>
            ))}
          </div>

          {/* Inline slide editor */}
          {editing && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/50 p-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Slide title
                  </label>
                  <input
                    type="text"
                    value={currentSlide.title}
                    onChange={(e) => {
                      updateCurrentSlide({ title: e.target.value });
                      if (isCoverSlide) {
                        setActiveDeck({
                          ...activeDeck,
                          deckTitle: e.target.value,
                          slides: activeDeck.slides.map((s, i) =>
                            i === 0 ? { ...s, title: e.target.value } : s,
                          ),
                        });
                      }
                    }}
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Layout
                  </label>
                  <select
                    value={currentSlide.layout}
                    onChange={(e) =>
                      updateCurrentSlide({ layout: e.target.value as SlideLayout })
                    }
                    className="w-full h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm text-slate-900 dark:text-white"
                  >
                    <option value="title">Cover title</option>
                    <option value="bullets">Bullet list</option>
                    <option value="two_column">Two columns</option>
                    <option value="quote">Quote highlight</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Bullet points (one per line)
                </label>
                <textarea
                  rows={4}
                  value={currentSlide.bullets.join('\n')}
                  onChange={(e) =>
                    updateCurrentSlide({
                      bullets: e.target.value.split('\n').map((line) => line),
                    })
                  }
                  className="w-full resize-y rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white leading-relaxed"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Speaker notes
                </label>
                <textarea
                  rows={3}
                  value={currentSlide.speakerNotes}
                  onChange={(e) => updateCurrentSlide({ speakerNotes: e.target.value })}
                  className="w-full resize-y rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white leading-relaxed"
                />
              </div>
            </div>
          )}

          {/* Speaker notes viewer */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <button
              type="button"
              onClick={() => setShowNotes((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
            >
              <MessageSquareText className="w-3.5 h-3.5" />
              <span>{showNotes ? 'Hide speaker notes' : 'Show speaker notes'}</span>
            </button>
            {showNotes && (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {currentSlide.speakerNotes || 'No speaker notes for this slide.'}
              </p>
            )}
          </div>
        </section>
      )}

      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
          Your Saved Presentations
        </h2>

        {loadingList ? (
          <div className="space-y-2">
            <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
          </div>
        ) : savedDecks.length === 0 ? (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 px-5 py-8 text-center">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              No presentations yet. Enter a topic above to generate and download your first PowerPoint deck.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
            {savedDecks.map((doc) => {
              const parsed = safeParseDeck(doc);
              return (
                <div
                  key={doc.id}
                  className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3.5"
                >
                  <button
                    type="button"
                    onClick={() => handleOpenDeck(doc)}
                    className="flex items-center gap-3 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <Presentation className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {doc.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {parsed ? `${parsed.slides.length} slides` : 'PPTX'} · {formatDate(doc.createdAt)}
                      </p>
                    </div>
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
                          onClick={() => void handleDownload(doc.id, doc.title)}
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
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
