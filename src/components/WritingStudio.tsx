import { useMemo, useState } from 'react';
import { diffWords } from 'diff';
import {
  AlertCircle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  FileCheck2,
  PenLine,
  SearchCheck,
  Sparkles,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { MarkdownMessage } from './MarkdownMessage.tsx';
import type {
  SeoAiSuggestion,
  WritingActionId,
  WritingTemplateId,
} from '../types.ts';

interface WritingStudioProps {
  creditsRemaining: number;
  onCreditsUpdate: (creditsRemaining: number, creditsUsed: number, docDelta?: number) => void;
}

const TEMPLATES: Array<{ id: WritingTemplateId; label: string; placeholder: string }> = [
  {
    id: 'email',
    label: 'Email',
    placeholder:
      'e.g., Write a follow-up email to a client who asked for a quote on a company website last week. Keep it warm and ask if they want a quick call.',
  },
  {
    id: 'letter',
    label: 'Letter',
    placeholder:
      'e.g., Write a formal partnership introduction letter from FEMITECH EMPIRE to a local training academy.',
  },
  {
    id: 'article',
    label: 'Article',
    placeholder:
      'e.g., Write a practical blog post explaining 5 simple ways small businesses can save time using AI tools.',
  },
  {
    id: 'proposal',
    label: 'Proposal',
    placeholder:
      'e.g., Create a proposal for managing social media and designing monthly promotional flyers for a retail store.',
  },
  {
    id: 'social',
    label: 'Social captions',
    placeholder:
      'e.g., Write captions announcing the launch of our new AI assistant platform, NEXO AI.',
  },
  {
    id: 'marketing',
    label: 'Marketing copy',
    placeholder:
      'e.g., Landing page headline, 3 benefits, and call-to-action for a mobile-friendly business website design service.',
  },
  {
    id: 'cv',
    label: 'CV / Cover',
    placeholder:
      'e.g., Write a strong CV summary and 4 achievement bullets for a customer support specialist with 3 years experience.',
  },
  {
    id: 'custom',
    label: 'Custom',
    placeholder: 'Describe anything you want written — speech, script, policy, bio, or announcement.',
  },
];

const IMPROVE_ACTIONS: Array<{ id: WritingActionId; label: string }> = [
  { id: 'grammar', label: 'Fix grammar' },
  { id: 'rewrite', label: 'Rewrite clearer' },
  { id: 'shorten', label: 'Shorten' },
  { id: 'expand', label: 'Expand' },
  { id: 'professional', label: 'Make formal' },
  { id: 'translate', label: 'Translate' },
];

const TONES = ['Professional', 'Friendly', 'Persuasive', 'Executive', 'Academic', 'Conversational'];
const LENGTHS = ['Short', 'Medium', 'Detailed'];
const LANGUAGES = [
  'English',
  'French',
  'Spanish',
  'Portuguese',
  'Arabic',
  'Yoruba',
  'Hausa',
  'Igbo',
  'Swahili',
];

interface SeoCheck {
  label: string;
  detail: string;
  status: 'good' | 'warn' | 'issue';
}

function analyzeSeo(
  keywordRaw: string,
  titleRaw: string,
  metaRaw: string,
  bodyRaw: string,
): {
  checks: SeoCheck[];
  wordCount: number;
  readMinutes: number;
  avgSentenceWords: number;
  goodCount: number;
} {
  const keyword = keywordRaw.trim().toLowerCase();
  const title = titleRaw.trim();
  const meta = metaRaw.trim();
  const body = bodyRaw.trim();

  const words = body ? body.split(/\s+/).filter(Boolean) : [];
  const wordCount = words.length;
  const readMinutes = Math.max(1, Math.ceil(wordCount / 200));

  const sentences = body
    ? body
        .split(/[.!?]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    : [];
  const avgSentenceWords =
    sentences.length > 0 ? Math.round(wordCount / sentences.length) : 0;

  const checks: SeoCheck[] = [];

  // Title length
  if (!title) {
    checks.push({
      label: 'SEO title missing',
      detail: 'Add a clear headline between 30 and 60 characters.',
      status: 'issue',
    });
  } else if (title.length >= 30 && title.length <= 60) {
    checks.push({
      label: 'SEO title length looks great',
      detail: `${title.length} characters (recommended: 30–60).`,
      status: 'good',
    });
  } else {
    checks.push({
      label: title.length < 30 ? 'SEO title is a bit short' : 'SEO title may get cut off',
      detail: `${title.length} characters (recommended: 30–60).`,
      status: 'warn',
    });
  }

  // Meta description length
  if (!meta) {
    checks.push({
      label: 'Meta description missing',
      detail: 'Add a 120–160 character summary so more people click from search results.',
      status: 'issue',
    });
  } else if (meta.length >= 120 && meta.length <= 160) {
    checks.push({
      label: 'Meta description length is ideal',
      detail: `${meta.length} characters (recommended: 120–160).`,
      status: 'good',
    });
  } else {
    checks.push({
      label: meta.length < 120 ? 'Meta description is short' : 'Meta description may truncate',
      detail: `${meta.length} characters (recommended: 120–160).`,
      status: 'warn',
    });
  }

  // Focus keyword checks
  if (keyword) {
    const inTitle = title.toLowerCase().includes(keyword);
    checks.push({
      label: inTitle ? 'Keyword appears in SEO title' : 'Keyword missing from SEO title',
      detail: inTitle
        ? `Found "${keywordRaw.trim()}" in your title.`
        : `Include "${keywordRaw.trim()}" naturally near the start of your title.`,
      status: inTitle ? 'good' : 'issue',
    });

    const inMeta = meta.toLowerCase().includes(keyword);
    checks.push({
      label: inMeta ? 'Keyword appears in meta description' : 'Keyword missing from meta description',
      detail: inMeta
        ? `Found "${keywordRaw.trim()}" in your search snippet.`
        : 'Adding your focus phrase helps readers see relevance quickly.',
      status: inMeta ? 'good' : 'warn',
    });

    if (body) {
      const lowerBody = body.toLowerCase();
      const first100 = words.slice(0, 100).join(' ').toLowerCase();
      const inIntro = first100.includes(keyword);
      checks.push({
        label: inIntro ? 'Keyword appears in opening paragraph' : 'Keyword missing from opening',
        detail: inIntro
          ? 'Search engines spot your main topic right away.'
          : 'Try mentioning your focus keyword in the first 100 words.',
        status: inIntro ? 'good' : 'warn',
      });

      const escaped = keyword.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matches = lowerBody.match(new RegExp(escaped, 'g')) ?? [];
      const density = wordCount > 0 ? (matches.length / wordCount) * 100 : 0;
      if (matches.length === 0) {
        checks.push({
          label: 'Keyword not found in body text',
          detail: 'Use the focus phrase naturally in your draft.',
          status: 'issue',
        });
      } else if (density > 3.5) {
        checks.push({
          label: 'Keyword repeated too often',
          detail: `${matches.length} uses (${density.toFixed(1)}%). Aim for 0.5%–2.5% so it reads naturally.`,
          status: 'warn',
        });
      } else {
        checks.push({
          label: 'Healthy keyword balance',
          detail: `${matches.length} uses (${density.toFixed(1)}% of body text).`,
          status: 'good',
        });
      }
    }
  } else {
    checks.push({
      label: 'Add a focus keyword for deeper checks',
      detail: 'Optional — enter the main phrase you want people to search for.',
      status: 'warn',
    });
  }

  // Readability checks
  if (body) {
    if (wordCount >= 300) {
      checks.push({
        label: 'Solid content length',
        detail: `${wordCount} words (~${readMinutes} min read).`,
        status: 'good',
      });
    } else {
      checks.push({
        label: 'Short draft length',
        detail: `${wordCount} words. Detailed pages often cover at least 300 words.`,
        status: 'warn',
      });
    }

    if (avgSentenceWords <= 20) {
      checks.push({
        label: 'Easy-to-read sentence length',
        detail: `Average of ${avgSentenceWords} words per sentence.`,
        status: 'good',
      });
    } else {
      checks.push({
        label: 'Some sentences are quite long',
        detail: `Average of ${avgSentenceWords} words per sentence. Try splitting long lines for mobile readers.`,
        status: 'warn',
      });
    }
  }

  const goodCount = checks.filter((c) => c.status === 'good').length;
  return { checks, wordCount, readMinutes, avgSentenceWords, goodCount };
}

export function WritingStudio({ creditsRemaining, onCreditsUpdate }: WritingStudioProps) {
  const [tab, setTab] = useState<'write' | 'improve' | 'seo'>('write');

  // Write tab state
  const [template, setTemplate] = useState<WritingTemplateId>('email');
  const [tone, setTone] = useState('Professional');
  const [language, setLanguage] = useState('English');
  const [length, setLength] = useState('Medium');
  const [brief, setBrief] = useState('');
  const [draftResult, setDraftResult] = useState('');
  const [generatingDraft, setGeneratingDraft] = useState(false);
  const [draftCopied, setDraftCopied] = useState(false);

  // Improve & Diff tab state
  const [sourceText, setSourceText] = useState('');
  const [action, setAction] = useState<WritingActionId>('grammar');
  const [targetLanguage, setTargetLanguage] = useState('French');
  const [improving, setImproving] = useState(false);
  const [diffBase, setDiffBase] = useState('');
  const [revisedText, setRevisedText] = useState('');
  const [changeSummary, setChangeSummary] = useState('');
  const [showDiff, setShowDiff] = useState(true);
  const [revisedCopied, setRevisedCopied] = useState(false);

  // SEO Checker tab state
  const [seoKeyword, setSeoKeyword] = useState('');
  const [seoTitle, setSeoTitle] = useState('');
  const [seoMeta, setSeoMeta] = useState('');
  const [seoBody, setSeoBody] = useState('');
  const [optimizingSeo, setOptimizingSeo] = useState(false);
  const [seoSuggestion, setSeoSuggestion] = useState<SeoAiSuggestion | null>(null);

  // Shared status
  const [savingFormat, setSavingFormat] = useState<'pdf' | 'docx' | 'txt' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeTemplate = TEMPLATES.find((t) => t.id === template) ?? TEMPLATES[0]!;

  const wordDiff = useMemo(() => {
    if (!diffBase || !revisedText) return [];
    return diffWords(diffBase, revisedText);
  }, [diffBase, revisedText]);

  const seoReport = useMemo(
    () => analyzeSeo(seoKeyword, seoTitle, seoMeta, seoBody),
    [seoKeyword, seoTitle, seoMeta, seoBody],
  );

  const handleGenerateDraft = async () => {
    if (!brief.trim()) {
      setError('Please describe what you want NEXO AI to write.');
      return;
    }
    setGeneratingDraft(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/writing/generate', {
        method: 'POST',
        body: JSON.stringify({
          template,
          tone,
          language,
          length,
          brief: brief.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not generate draft.');
      }
      setDraftResult(String(data.content ?? ''));
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate draft.');
    } finally {
      setGeneratingDraft(false);
    }
  };

  const handleImproveText = async () => {
    if (!sourceText.trim()) {
      setError('Paste the text you want to improve first.');
      return;
    }
    setImproving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/writing/improve', {
        method: 'POST',
        body: JSON.stringify({
          text: sourceText.trim(),
          action,
          targetLanguage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not improve text.');
      }
      setDiffBase(String(data.originalText ?? sourceText.trim()));
      setRevisedText(String(data.revisedText ?? ''));
      setChangeSummary(String(data.summaryOfChanges ?? ''));
      setShowDiff(action !== 'translate');
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to improve text.');
    } finally {
      setImproving(false);
    }
  };

  const handleOptimizeSeo = async () => {
    if (!seoKeyword.trim() && !seoTitle.trim() && !seoBody.trim()) {
      setError('Add a focus keyword, title, or draft text so NEXO AI can suggest improvements.');
      return;
    }
    setOptimizingSeo(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/writing/seo-optimize', {
        method: 'POST',
        body: JSON.stringify({
          keyword: seoKeyword.trim(),
          seoTitle: seoTitle.trim(),
          metaDescription: seoMeta.trim(),
          body: seoBody.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not generate SEO suggestions.');
      }
      setSeoSuggestion(data.suggestion as SeoAiSuggestion);
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to optimize right now.');
    } finally {
      setOptimizingSeo(false);
    }
  };

  const handleSaveToDocs = async (
    title: string,
    content: string,
    format: 'pdf' | 'docx' | 'txt',
  ) => {
    if (!content.trim()) return;
    setSavingFormat(format);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/documents/save', {
        method: 'POST',
        body: JSON.stringify({
          title,
          content,
          format,
          sourceName: 'Writing Studio',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not save draft.');
      }
      setNotice(`Saved to Document Studio as .${format.toUpperCase()} — open Docs to download.`);
      onCreditsUpdate(creditsRemaining, -1, 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save draft.');
    } finally {
      setSavingFormat(null);
    }
  };

  const copyText = async (text: string, setFlag: (val: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setFlag(true);
      window.setTimeout(() => setFlag(false), 1800);
    } catch {
      // Ignore clipboard errors
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Writing & SEO Studio
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Draft emails, proposals, and articles, compare edits with live highlights, and tune pages for search.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 self-start sm:self-auto overflow-x-auto max-w-full">
          <button
            type="button"
            onClick={() => {
              setTab('write');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'write'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <PenLine className="w-3.5 h-3.5" />
            <span>Write</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('improve');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'improve'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            <span>Improve & Diff</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setTab('seo');
              setError(null);
            }}
            className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              tab === 'seo'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <SearchCheck className="w-3.5 h-3.5" />
            <span>SEO Checker</span>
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
            aria-label="Dismiss notice"
            className="cursor-pointer hover:opacity-70"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {tab === 'write' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Choose what to write
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTemplate(t.id)}
                    className={`h-10 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      template === t.id
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="writing-tone"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Tone
                </label>
                <select
                  id="writing-tone"
                  value={tone}
                  onChange={(e) => setTone(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  {TONES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="writing-lang"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Language
                </label>
                <select
                  id="writing-lang"
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  {LANGUAGES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="writing-length"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Length
                </label>
                <select
                  id="writing-length"
                  value={length}
                  onChange={(e) => setLength(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  {LENGTHS.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="writing-brief"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Your brief
              </label>
              <textarea
                id="writing-brief"
                rows={4}
                value={brief}
                onChange={(e) => setBrief(e.target.value)}
                placeholder={activeTemplate.placeholder}
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
            </div>

            <button
              type="button"
              disabled={!brief.trim() || generatingDraft || creditsRemaining <= 0}
              onClick={() => void handleGenerateDraft()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{generatingDraft ? 'Writing draft…' : `Write ${activeTemplate.label} (1 credit)`}</span>
            </button>
          </div>

          {draftResult && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Your Draft
                </h2>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void copyText(draftResult, setDraftCopied)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {draftCopied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{draftCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setSourceText(draftResult);
                      setDiffBase('');
                      setRevisedText('');
                      setTab('improve');
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <span>Polish & diff</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={savingFormat !== null}
                    onClick={() =>
                      void handleSaveToDocs(`${activeTemplate.label} Draft`, draftResult, 'docx')
                    }
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <span>{savingFormat === 'docx' ? 'Saving…' : 'Save .docx'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={savingFormat !== null}
                    onClick={() =>
                      void handleSaveToDocs(`${activeTemplate.label} Draft`, draftResult, 'pdf')
                    }
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
                  >
                    <span>{savingFormat === 'pdf' ? 'Saving…' : 'Save .pdf'}</span>
                  </button>
                </div>
              </div>
              <MarkdownMessage content={draftResult} />
            </div>
          )}
        </section>
      )}

      {tab === 'improve' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Choose an edit action
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                {IMPROVE_ACTIONS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setAction(item.id)}
                    className={`h-10 px-2.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      action === item.id
                        ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {action === 'translate' && (
              <div className="max-w-xs space-y-1.5">
                <label
                  htmlFor="target-lang"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Translate into
                </label>
                <select
                  id="target-lang"
                  value={targetLanguage}
                  onChange={(e) => setTargetLanguage(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                >
                  {LANGUAGES.map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="improve-source"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Paste your original text
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {sourceText.length} / 10000
                </span>
              </div>
              <textarea
                id="improve-source"
                rows={6}
                maxLength={10000}
                value={sourceText}
                onChange={(e) => setSourceText(e.target.value)}
                placeholder="Paste a paragraph, email, caption, or article draft here to see NEXO AI's before & after edit highlights…"
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
            </div>

            <button
              type="button"
              disabled={!sourceText.trim() || improving || creditsRemaining <= 0}
              onClick={() => void handleImproveText()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{improving ? 'Polishing text…' : 'Improve text (1 credit)'}</span>
            </button>
          </div>

          {revisedText && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-0.5">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    {showDiff ? 'Before & After Highlights' : 'Revised Text'}
                  </h2>
                  {changeSummary && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">{changeSummary}</p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {action !== 'translate' && (
                    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                      <button
                        type="button"
                        onClick={() => setShowDiff(true)}
                        className={`h-8 px-2.5 rounded-md text-xs font-medium cursor-pointer ${
                          showDiff
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Highlights
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowDiff(false)}
                        className={`h-8 px-2.5 rounded-md text-xs font-medium cursor-pointer ${
                          !showDiff
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-sm'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Clean
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => void copyText(revisedText, setRevisedCopied)}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    {revisedCopied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{revisedCopied ? 'Copied' : 'Copy'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSourceText(revisedText);
                      setNotice('Replaced original text with the revised version.');
                    }}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-xs font-semibold cursor-pointer"
                  >
                    Use revised
                  </button>
                </div>
              </div>

              {showDiff && action !== 'translate' ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>
                      <span className="inline-block w-2.5 h-2.5 rounded-xs bg-rose-200 dark:bg-rose-900/80 mr-1.5 align-middle" />
                      Removed
                    </span>
                    <span>
                      <span className="inline-block w-2.5 h-2.5 rounded-xs bg-emerald-200 dark:bg-emerald-900/80 mr-1.5 align-middle" />
                      Added
                    </span>
                  </div>

                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 text-sm leading-7 whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                    {wordDiff.map((part, idx) => {
                      if (part.added) {
                        return (
                          <ins
                            key={idx}
                            className="no-underline rounded px-0.5 bg-emerald-100 text-emerald-950 dark:bg-emerald-900/60 dark:text-emerald-200 font-medium"
                          >
                            {part.value}
                          </ins>
                        );
                      }
                      if (part.removed) {
                        return (
                          <del
                            key={idx}
                            className="rounded px-0.5 bg-rose-100 text-rose-900 dark:bg-rose-950/80 dark:text-rose-300 line-through"
                          >
                            {part.value}
                          </del>
                        );
                      }
                      return <span key={idx}>{part.value}</span>;
                    })}
                  </div>
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-4 text-sm leading-7 whitespace-pre-wrap text-slate-800 dark:text-slate-200">
                  {revisedText}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {tab === 'seo' && (
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 space-y-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6">
            <div className="space-y-1.5">
              <label
                htmlFor="seo-keyword"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Focus keyword
              </label>
              <input
                id="seo-keyword"
                type="text"
                value={seoKeyword}
                onChange={(e) => setSeoKeyword(e.target.value)}
                placeholder="e.g., AI productivity platform"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="seo-title"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  SEO title
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {seoTitle.length} / 60
                </span>
              </div>
              <input
                id="seo-title"
                type="text"
                value={seoTitle}
                onChange={(e) => setSeoTitle(e.target.value)}
                placeholder="e.g., NEXO AI — All-in-One AI Productivity Platform"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="seo-meta"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Meta description
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {seoMeta.length} / 160
                </span>
              </div>
              <textarea
                id="seo-meta"
                rows={3}
                value={seoMeta}
                onChange={(e) => setSeoMeta(e.target.value)}
                placeholder="Write a clear summary showing what visitors will learn or get on this page…"
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="seo-body"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Article or page content
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {seoReport.wordCount} words · {seoReport.readMinutes} min read
                </span>
              </div>
              <textarea
                id="seo-body"
                rows={6}
                value={seoBody}
                onChange={(e) => setSeoBody(e.target.value)}
                placeholder="Paste your article or page copy here for live keyword and readability checks…"
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
            </div>

            <button
              type="button"
              disabled={optimizingSeo || creditsRemaining <= 0}
              onClick={() => void handleOptimizeSeo()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{optimizingSeo ? 'Analyzing SEO…' : 'Optimize with AI (1 credit)'}</span>
            </button>
          </div>

          <div className="lg:col-span-5 space-y-5">
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Search Snippet Preview
              </p>
              <div className="space-y-1">
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  femitechempire.com › page
                </p>
                <p className="text-base font-semibold text-blue-700 dark:text-blue-400 leading-snug line-clamp-2">
                  {seoTitle.trim() || 'Your SEO title appears here'}
                </p>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-3">
                  {seoMeta.trim() ||
                    'Your meta description previews how this page looks inside search engine results.'}
                </p>
              </div>
            </div>

            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Live Checklist
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {seoReport.goodCount} / {seoReport.checks.length} passed
                </span>
              </div>

              <ul className="space-y-3">
                {seoReport.checks.map((check) => (
                  <li key={check.label} className="flex items-start gap-2.5 text-xs sm:text-sm">
                    {check.status === 'good' ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : check.status === 'warn' ? (
                      <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div className="space-y-0.5 min-w-0">
                      <p className="font-medium text-slate-900 dark:text-white">{check.label}</p>
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {check.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>

            {seoSuggestion && (
              <div className="rounded-2xl border border-blue-200 dark:border-blue-900/70 bg-blue-50/60 dark:bg-blue-950/30 p-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  AI Recommendations
                </h2>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Suggested Title
                    </p>
                    <button
                      type="button"
                      onClick={() => setSeoTitle(seoSuggestion.seoTitle)}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  <p className="text-sm text-slate-900 dark:text-white">{seoSuggestion.seoTitle}</p>
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Suggested Meta Description
                    </p>
                    <button
                      type="button"
                      onClick={() => setSeoMeta(seoSuggestion.metaDescription)}
                      className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Apply
                    </button>
                  </div>
                  <p className="text-sm text-slate-800 dark:text-slate-200 leading-relaxed">
                    {seoSuggestion.metaDescription}
                  </p>
                </div>

                {seoSuggestion.suggestedHeadings.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Heading Ideas (H2)
                    </p>
                    <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                      {seoSuggestion.suggestedHeadings.map((heading, idx) => (
                        <li key={idx}>{heading}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {seoSuggestion.improvements.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-xs font-medium text-slate-600 dark:text-slate-300">
                      Next Improvements
                    </p>
                    <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300 list-disc pl-4">
                      {seoSuggestion.improvements.map((tip, idx) => (
                        <li key={idx}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
