import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Calculator,
  CalendarRange,
  Check,
  CheckSquare,
  Copy,
  Languages,
  ListTodo,
  Plus,
  Sparkles,
  Square,
  TextQuote,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { MarkdownMessage } from './MarkdownMessage.tsx';
import type { ActionPlan, TaskItem, TaskPriority } from '../types.ts';

interface ProductivityToolsProps {
  creditsRemaining: number;
  onCreditsUpdate: (creditsRemaining: number, creditsUsed: number) => void;
}

type ToolTab = 'summarize' | 'translate' | 'planner' | 'calculator' | 'tasks';

const SUMMARIZE_STYLES = [
  { id: 'short', label: 'Short summary' },
  { id: 'bullets', label: 'Bullet points' },
  { id: 'executive', label: 'Executive brief' },
  { id: 'simple', label: 'Simple words' },
] as const;

const LANGUAGES = [
  'English',
  'French',
  'Spanish',
  'Portuguese',
  'German',
  'Arabic',
  'Chinese (Simplified)',
  'Hindi',
  'Yoruba',
  'Hausa',
  'Igbo',
  'Swahili',
];

const TIMEFRAMES = ['Today', '3 days', '1 week', '2 weeks', '1 month', '3 months'];

/**
 * Safe recursive-descent arithmetic evaluator (no eval / Function).
 * Supports +, -, *, /, %, parentheses, decimals, and unary minus.
 */
function evaluateMathExpression(raw: string): number {
  const expr = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/\s+/g, '');

  if (!expr) {
    throw new Error('Enter an expression first.');
  }
  if (!/^[0-9+\-*/().%]+$/.test(expr)) {
    throw new Error('Use numbers and +, -, ×, ÷, %, or parentheses.');
  }

  let pos = 0;

  function parseExpression(): number {
    let left = parseTerm();
    while (pos < expr.length && (expr[pos] === '+' || expr[pos] === '-')) {
      const op = expr[pos++];
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parseFactor();
    while (pos < expr.length && (expr[pos] === '*' || expr[pos] === '/')) {
      const op = expr[pos++];
      const right = parseFactor();
      if (op === '/') {
        if (right === 0) throw new Error('Cannot divide by zero.');
        left /= right;
      } else {
        left *= right;
      }
    }
    return left;
  }

  function parseFactor(): number {
    let value = parseUnary();
    while (pos < expr.length && expr[pos] === '%') {
      pos++;
      value /= 100;
    }
    return value;
  }

  function parseUnary(): number {
    if (expr[pos] === '+') {
      pos++;
      return parseUnary();
    }
    if (expr[pos] === '-') {
      pos++;
      return -parseUnary();
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    if (expr[pos] === '(') {
      pos++;
      const value = parseExpression();
      if (expr[pos] !== ')') {
        throw new Error('Missing closing parenthesis.');
      }
      pos++;
      return value;
    }

    const start = pos;
    let hasDot = false;
    while (pos < expr.length && (/[0-9]/.test(expr[pos]!) || expr[pos] === '.')) {
      if (expr[pos] === '.') {
        if (hasDot) throw new Error('Invalid decimal number.');
        hasDot = true;
      }
      pos++;
    }

    if (start === pos) {
      throw new Error('Invalid expression.');
    }
    const num = Number(expr.slice(start, pos));
    if (!Number.isFinite(num)) {
      throw new Error('Number out of range.');
    }
    return num;
  }

  const result = parseExpression();
  if (pos !== expr.length || !Number.isFinite(result)) {
    throw new Error('Could not calculate that expression.');
  }
  return result;
}

function formatNumber(val: number): string {
  if (!Number.isFinite(val)) return '—';
  const rounded = Math.abs(val) < 1e-10 ? 0 : val;
  return new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 }).format(rounded);
}

function wordCountOf(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).filter(Boolean).length : 0;
}

export function ProductivityTools({
  creditsRemaining,
  onCreditsUpdate,
}: ProductivityToolsProps) {
  const [tab, setTab] = useState<ToolTab>('summarize');
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Summarizer state
  const [sumInput, setSumInput] = useState('');
  const [sumStyle, setSumStyle] = useState<(typeof SUMMARIZE_STYLES)[number]['id']>('short');
  const [sumOutput, setSumOutput] = useState('');
  const [summarizing, setSummarizing] = useState(false);
  const [sumCopied, setSumCopied] = useState(false);

  // Translator state
  const [transInput, setTransInput] = useState('');
  const [sourceLang, setSourceLang] = useState('Auto-detect');
  const [targetLang, setTargetLang] = useState('French');
  const [transTone, setTransTone] = useState('Natural');
  const [transOutput, setTransOutput] = useState('');
  const [translating, setTranslating] = useState(false);
  const [transCopied, setTransCopied] = useState(false);

  // Planner state
  const [planGoal, setPlanGoal] = useState('');
  const [planTimeframe, setPlanTimeframe] = useState('1 week');
  const [planNotes, setPlanNotes] = useState('');
  const [planning, setPlanning] = useState(false);
  const [planResult, setPlanResult] = useState<ActionPlan | null>(null);
  const [pushingTasks, setPushingTasks] = useState(false);

  // Calculator state
  const [calcMode, setCalcMode] = useState<'standard' | 'percent' | 'loan'>('standard');
  const [calcExpr, setCalcExpr] = useState('');
  const [calcResult, setCalcResult] = useState<string | null>(null);
  const [calcError, setCalcError] = useState<string | null>(null);
  const [calcHistory, setCalcHistory] = useState<Array<{ expr: string; result: string }>>([]);

  const [pctA, setPctA] = useState('15');
  const [pctB, setPctB] = useState('200');
  const [discountPrice, setDiscountPrice] = useState('100');
  const [discountOff, setDiscountOff] = useState('20');

  const [loanPrincipal, setLoanPrincipal] = useState('10000');
  const [loanRate, setLoanRate] = useState('12');
  const [loanMonths, setLoanMonths] = useState('12');

  // Tasks state
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [tasksLoading, setTasksLoading] = useState(true);
  const [taskFilter, setTaskFilter] = useState<'all' | 'active' | 'done'>('all');
  const [newTaskTitle, setNewTaskTitle] = useState('');
  const [newTaskPriority, setNewTaskPriority] = useState<TaskPriority>('medium');
  const [newTaskDue, setNewTaskDue] = useState('');
  const [addingTask, setAddingTask] = useState(false);

  const loadTasks = useCallback(async () => {
    setTasksLoading(true);
    try {
      const res = await authFetch('/api/tasks');
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data?.error || 'Could not load tasks.');
      }
      setTasks((data.tasks ?? []) as TaskItem[]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load tasks.');
    } finally {
      setTasksLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTasks();
  }, [loadTasks]);

  const copyText = async (text: string, setFlag: (val: boolean) => void) => {
    try {
      await navigator.clipboard.writeText(text);
      setFlag(true);
      window.setTimeout(() => setFlag(false), 1800);
    } catch {
      // Clipboard may be unavailable
    }
  };

  const speakText = (text: string) => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    window.speechSynthesis.speak(utterance);
  };

  const handleSummarize = async () => {
    if (!sumInput.trim()) {
      setError('Paste text to summarize first.');
      return;
    }
    setSummarizing(true);
    setError(null);
    try {
      const res = await authFetch('/api/tools/summarize', {
        method: 'POST',
        body: JSON.stringify({ text: sumInput.trim(), style: sumStyle }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not summarize text.');
      setSumOutput(String(data.summary ?? ''));
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to summarize right now.');
    } finally {
      setSummarizing(false);
    }
  };

  const handleTranslate = async () => {
    if (!transInput.trim()) {
      setError('Enter text to translate first.');
      return;
    }
    setTranslating(true);
    setError(null);
    try {
      const res = await authFetch('/api/tools/translate', {
        method: 'POST',
        body: JSON.stringify({
          text: transInput.trim(),
          sourceLanguage: sourceLang,
          targetLanguage: targetLang,
          tone: transTone,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not translate text.');
      setTransOutput(String(data.translation ?? ''));
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to translate right now.');
    } finally {
      setTranslating(false);
    }
  };

  const handleBuildPlan = async () => {
    if (!planGoal.trim()) {
      setError('Describe the goal you want to plan.');
      return;
    }
    setPlanning(true);
    setError(null);
    setNotice(null);
    try {
      const res = await authFetch('/api/tools/plan', {
        method: 'POST',
        body: JSON.stringify({
          goal: planGoal.trim(),
          timeframe: planTimeframe,
          notes: planNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not create plan.');
      setPlanResult(data.plan as ActionPlan);
      if (typeof data.creditsRemaining === 'number' && typeof data.creditsUsed === 'number') {
        onCreditsUpdate(data.creditsRemaining, data.creditsUsed);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to build plan right now.');
    } finally {
      setPlanning(false);
    }
  };

  const handlePushPlanToTasks = async () => {
    if (!planResult || planResult.steps.length === 0) return;
    setPushingTasks(true);
    setError(null);
    try {
      const res = await authFetch('/api/tasks/batch', {
        method: 'POST',
        body: JSON.stringify({
          items: planResult.steps.map((s) => ({
            title: `${s.phase}: ${s.task}`,
            priority: s.priority,
            dueDate: s.timeframe,
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not add tasks.');
      const added = (data.tasks ?? []) as TaskItem[];
      setTasks((prev) => [...added, ...prev]);
      setNotice(`Added ${added.length} steps to your Tasks list.`);
      setTab('tasks');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add steps to tasks.');
    } finally {
      setPushingTasks(false);
    }
  };

  const handleCalcEvaluate = () => {
    setCalcError(null);
    try {
      const value = evaluateMathExpression(calcExpr);
      const formatted = formatNumber(value);
      setCalcResult(formatted);
      setCalcHistory((prev) => [{ expr: calcExpr.trim(), result: formatted }, ...prev].slice(0, 6));
    } catch (err) {
      setCalcResult(null);
      setCalcError(err instanceof Error ? err.message : 'Invalid calculation.');
    }
  };

  const handleAddTask = async () => {
    const trimmed = newTaskTitle.trim();
    if (!trimmed) {
      setError('Enter a task name first.');
      return;
    }
    setAddingTask(true);
    setError(null);
    try {
      const res = await authFetch('/api/tasks', {
        method: 'POST',
        body: JSON.stringify({
          title: trimmed,
          priority: newTaskPriority,
          dueDate: newTaskDue.trim() || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || 'Could not save task.');
      setTasks((prev) => [data.task as TaskItem, ...prev]);
      setNewTaskTitle('');
      setNewTaskDue('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save task.');
    } finally {
      setAddingTask(false);
    }
  };

  const handleToggleTask = async (task: TaskItem) => {
    setError(null);
    const nextDone = !task.completed;
    setTasks((prev) =>
      prev.map((t) => (t.id === task.id ? { ...t, completed: nextDone } : t)),
    );
    try {
      const res = await authFetch(`/api/tasks/${task.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ completed: nextDone }),
      });
      if (!res.ok) {
        throw new Error('Could not update task.');
      }
    } catch (err) {
      setTasks((prev) =>
        prev.map((t) => (t.id === task.id ? { ...t, completed: task.completed } : t)),
      );
      setError(err instanceof Error ? err.message : 'Unable to update task.');
    }
  };

  const handleDeleteTask = async (taskId: number) => {
    setError(null);
    try {
      const res = await authFetch(`/api/tasks/${taskId}`, { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not delete task.');
      setTasks((prev) => prev.filter((t) => t.id !== taskId));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete task.');
    }
  };

  const handleClearCompleted = async () => {
    setError(null);
    try {
      const res = await authFetch('/api/tasks/completed', { method: 'DELETE' });
      if (!res.ok) throw new Error('Could not clear completed tasks.');
      setTasks((prev) => prev.filter((t) => !t.completed));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to clear completed tasks.');
    }
  };

  // Percentage math
  const pA = Number(pctA) || 0;
  const pB = Number(pctB) || 0;
  const pctOf = (pA / 100) * pB;
  const dPrice = Number(discountPrice) || 0;
  const dOff = Number(discountOff) || 0;
  const savedAmt = dPrice * (dOff / 100);
  const finalPrice = dPrice - savedAmt;

  // Loan math
  const principal = Math.max(0, Number(loanPrincipal) || 0);
  const annualRate = Math.max(0, Number(loanRate) || 0);
  const months = Math.max(1, Math.round(Number(loanMonths) || 1));
  const monthlyRate = annualRate / 100 / 12;
  const monthlyPayment =
    monthlyRate === 0
      ? principal / months
      : (principal * monthlyRate * Math.pow(1 + monthlyRate, months)) /
        (Math.pow(1 + monthlyRate, months) - 1);
  const totalPaid = monthlyPayment * months;
  const totalInterest = Math.max(0, totalPaid - principal);

  const filteredTasks = tasks.filter((t) => {
    if (taskFilter === 'active') return !t.completed;
    if (taskFilter === 'done') return t.completed;
    return true;
  });
  const completedCount = tasks.filter((t) => t.completed).length;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-8">
      <div className="space-y-4 pb-6 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            Productivity Tools
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Everyday essentials in one workspace — summarize, translate, plan goals, run calculations, and track tasks.
          </p>
        </div>

        <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 overflow-x-auto max-w-full">
          {(
            [
              ['summarize', 'Summarize', TextQuote],
              ['translate', 'Translate', Languages],
              ['planner', 'Planner', CalendarRange],
              ['calculator', 'Calculator', Calculator],
              ['tasks', 'Tasks', ListTodo],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                tab === id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{label}</span>
              {id === 'tasks' && tasks.filter((t) => !t.completed).length > 0 && (
                <span className="font-mono tabular-nums text-[10px] opacity-75">
                  ({tasks.filter((t) => !t.completed).length})
                </span>
              )}
            </button>
          ))}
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

      {/* SUMMARIZER */}
      {tab === 'summarize' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {SUMMARIZE_STYLES.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => setSumStyle(s.id)}
                  className={`h-10 px-3 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    sumStyle === s.id
                      ? 'border-blue-600 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="sum-text"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Paste long text, article, or notes
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {wordCountOf(sumInput)} words
                </span>
              </div>
              <textarea
                id="sum-text"
                rows={7}
                value={sumInput}
                onChange={(e) => setSumInput(e.target.value)}
                placeholder="Paste any long message, meeting transcript, report, or article here…"
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
            </div>

            <button
              type="button"
              disabled={!sumInput.trim() || summarizing || creditsRemaining <= 0}
              onClick={() => void handleSummarize()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{summarizing ? 'Summarizing…' : 'Summarize (1 credit)'}</span>
            </button>
          </div>

          {sumOutput && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-0.5">
                  <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                    Summary
                  </h2>
                  <p className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {wordCountOf(sumInput)} words → {wordCountOf(sumOutput)} words
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => speakText(sumOutput)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Listen</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(sumOutput, setSumCopied)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                  >
                    {sumCopied ? (
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{sumCopied ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
              </div>
              <MarkdownMessage content={sumOutput} />
            </div>
          )}
        </section>
      )}

      {/* TRANSLATOR */}
      {tab === 'translate' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
              <div className="sm:col-span-4 space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  From
                </label>
                <select
                  value={sourceLang}
                  onChange={(e) => setSourceLang(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  <option value="Auto-detect">Auto-detect</option>
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-1 flex justify-center">
                <button
                  type="button"
                  onClick={() => {
                    if (sourceLang === 'Auto-detect') return;
                    const prevSource = sourceLang;
                    setSourceLang(targetLang);
                    setTargetLang(prevSource);
                    if (transOutput) {
                      setTransInput(transOutput);
                      setTransOutput('');
                    }
                  }}
                  disabled={sourceLang === 'Auto-detect'}
                  aria-label="Swap languages"
                  className="w-11 h-11 inline-flex items-center justify-center rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <ArrowLeftRight className="w-4 h-4" />
                </button>
              </div>

              <div className="sm:col-span-4 space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  To
                </label>
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  {LANGUAGES.map((lang) => (
                    <option key={lang} value={lang}>
                      {lang}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-3 space-y-1">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300">
                  Style
                </label>
                <select
                  value={transTone}
                  onChange={(e) => setTransTone(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  <option value="Natural">Natural</option>
                  <option value="Formal">Formal</option>
                  <option value="Casual">Casual</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <textarea
                rows={6}
                value={transInput}
                onChange={(e) => setTransInput(e.target.value)}
                placeholder="Type or paste text to translate…"
                aria-label="Text to translate"
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
              <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-slate-950/60 p-3.5 min-h-[164px]">
                <p className="flex-1 text-sm text-slate-900 dark:text-slate-100 whitespace-pre-wrap leading-relaxed">
                  {transOutput || (
                    <span className="text-slate-400">
                      Your translation will appear here.
                    </span>
                  )}
                </p>
                {transOutput && (
                  <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => speakText(transOutput)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Listen</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void copyText(transOutput, setTransCopied)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                    >
                      {transCopied ? (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{transCopied ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={!transInput.trim() || translating || creditsRemaining <= 0}
              onClick={() => void handleTranslate()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
            >
              <Languages className="w-4 h-4" />
              <span>{translating ? 'Translating…' : `Translate to ${targetLang} (1 credit)`}</span>
            </button>
          </div>
        </section>
      )}

      {/* PLANNER */}
      {tab === 'planner' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
            <div className="space-y-1.5">
              <label
                htmlFor="plan-goal"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                What goal do you want to plan?
              </label>
              <textarea
                id="plan-goal"
                rows={3}
                value={planGoal}
                onChange={(e) => setPlanGoal(e.target.value)}
                placeholder="e.g., Launch a new product promotion campaign on Instagram and WhatsApp with a small budget."
                className="w-full resize-y rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40 leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="plan-time"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Timeframe
                </label>
                <select
                  id="plan-time"
                  value={planTimeframe}
                  onChange={(e) => setPlanTimeframe(e.target.value)}
                  className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                >
                  {TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {tf}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1.5">
                <label
                  htmlFor="plan-notes"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Notes or limits (optional)
                </label>
                <input
                  id="plan-notes"
                  type="text"
                  value={planNotes}
                  onChange={(e) => setPlanNotes(e.target.value)}
                  placeholder="e.g., Working solo, 2 hours per day"
                  className="w-full h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
                />
              </div>
            </div>

            <button
              type="button"
              disabled={!planGoal.trim() || planning || creditsRemaining <= 0}
              onClick={() => void handleBuildPlan()}
              className="h-11 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-sm font-semibold inline-flex items-center gap-2 transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{planning ? 'Building plan…' : 'Create action plan (1 credit)'}</span>
            </button>
          </div>

          {planResult && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
                <div className="space-y-1">
                  <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                    {planResult.planTitle}
                  </h2>
                  {planResult.overview && (
                    <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                      {planResult.overview}
                    </p>
                  )}
                </div>
                <button
                  type="button"
                  disabled={pushingTasks}
                  onClick={() => void handlePushPlanToTasks()}
                  className="h-10 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {pushingTasks ? 'Adding…' : 'Add steps to Tasks'}
                </button>
              </div>

              <ol className="divide-y divide-slate-200 dark:divide-slate-800">
                {planResult.steps.map((step, idx) => (
                  <li key={idx} className="py-3.5 flex items-start justify-between gap-4">
                    <div className="space-y-0.5 min-w-0">
                      <p className="text-xs font-medium text-blue-600 dark:text-blue-400">
                        {idx + 1}. {step.phase}
                      </p>
                      <p className="text-sm text-slate-900 dark:text-white leading-relaxed">
                        {step.task}
                      </p>
                    </div>
                    <div className="text-right shrink-0 space-y-0.5 text-xs">
                      <p className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        {step.timeframe}
                      </p>
                      <p
                        className={`capitalize font-medium ${
                          step.priority === 'high'
                            ? 'text-rose-600 dark:text-rose-400'
                            : step.priority === 'low'
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {step.priority}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          )}
        </section>
      )}

      {/* CALCULATOR */}
      {tab === 'calculator' && (
        <section className="space-y-6">
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
            {(
              [
                ['standard', 'Standard'],
                ['percent', 'Percentages'],
                ['loan', 'Loan / Payment'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setCalcMode(id)}
                className={`h-9 px-3.5 rounded-lg text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  calcMode === id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {calcMode === 'standard' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-6 items-start">
              <div className="md:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <div className="space-y-1.5">
                  <label
                    htmlFor="calc-input"
                    className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                  >
                    Expression (uses 0 credits)
                  </label>
                  <input
                    id="calc-input"
                    type="text"
                    value={calcExpr}
                    onChange={(e) => setCalcExpr(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') handleCalcEvaluate();
                    }}
                    placeholder="e.g., (250 * 1.15) - 40"
                    className="w-full h-12 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono text-base tabular-nums text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                  />
                </div>

                {calcError && (
                  <p className="text-xs text-rose-600 dark:text-rose-400">{calcError}</p>
                )}

                {calcResult !== null && (
                  <div className="rounded-xl bg-slate-100 dark:bg-slate-950/70 px-4 py-3 text-right">
                    <p className="text-xs text-slate-500 dark:text-slate-400">Result</p>
                    <p className="font-mono text-2xl sm:text-3xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {calcResult}
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-4 gap-2">
                  {[
                    '7', '8', '9', '÷',
                    '4', '5', '6', '×',
                    '1', '2', '3', '-',
                    '0', '.', '%', '+',
                    '(', ')', 'C', '=',
                  ].map((key) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        if (key === 'C') {
                          setCalcExpr('');
                          setCalcResult(null);
                          setCalcError(null);
                        } else if (key === '=') {
                          handleCalcEvaluate();
                        } else {
                          setCalcExpr((prev) => `${prev}${key}`);
                        }
                      }}
                      className={`h-11 rounded-xl font-mono text-sm font-semibold transition-colors cursor-pointer ${
                        key === '='
                          ? 'bg-gradient-to-r from-blue-600 to-violet-600 text-white'
                          : key === 'C'
                            ? 'bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-900/60'
                            : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white'
                      }`}
                    >
                      {key}
                    </button>
                  ))}
                </div>
              </div>

              <div className="md:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-3">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Recent Results
                </h2>
                {calcHistory.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Your recent calculations will show here.
                  </p>
                ) : (
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                    {calcHistory.map((item, idx) => (
                      <li key={idx} className="py-2 flex items-center justify-between gap-3 text-xs">
                        <button
                          type="button"
                          onClick={() => setCalcExpr(item.expr)}
                          className="font-mono text-slate-600 dark:text-slate-400 truncate hover:underline cursor-pointer"
                        >
                          {item.expr}
                        </button>
                        <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white shrink-0">
                          = {item.result}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {calcMode === 'percent' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Percentage of a Number
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-600 dark:text-slate-400">Percent (%)</label>
                    <input
                      type="number"
                      value={pctA}
                      onChange={(e) => setPctA(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-600 dark:text-slate-400">Of amount</label>
                    <input
                      type="number"
                      value={pctB}
                      onChange={(e) => setPctB(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div className="rounded-xl bg-slate-100 dark:bg-slate-950/70 px-4 py-3">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {pctA}% of {pctB}
                  </p>
                  <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatNumber(pctOf)}
                  </p>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  Discount Calculator
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs text-slate-600 dark:text-slate-400">Original price</label>
                    <input
                      type="number"
                      value={discountPrice}
                      onChange={(e) => setDiscountPrice(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs text-slate-600 dark:text-slate-400">Discount (%)</label>
                    <input
                      type="number"
                      value={discountOff}
                      onChange={(e) => setDiscountOff(e.target.value)}
                      className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
                <div className="rounded-xl bg-slate-100 dark:bg-slate-950/70 px-4 py-3 flex items-baseline justify-between gap-3">
                  <div>
                    <p className="text-xs text-slate-500 dark:text-slate-400">Final price</p>
                    <p className="font-mono text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
                      {formatNumber(finalPrice)}
                    </p>
                  </div>
                  <p className="text-xs font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    Save {formatNumber(savedAmt)}
                  </p>
                </div>
              </div>
            </div>
          )}

          {calcMode === 'loan' && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 sm:p-6 space-y-5 max-w-2xl">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Amount
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={loanPrincipal}
                    onChange={(e) => setLoanPrincipal(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Annual rate (%)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.1"
                    value={loanRate}
                    onChange={(e) => setLoanRate(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-white"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Term (months)
                  </label>
                  <input
                    type="number"
                    min="1"
                    value={loanMonths}
                    onChange={(e) => setLoanMonths(e.target.value)}
                    className="w-full h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-mono tabular-nums text-sm text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Monthly payment</p>
                  <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatNumber(Math.round(monthlyPayment * 100) / 100)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total interest</p>
                  <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatNumber(Math.round(totalInterest * 100) / 100)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Total paid</p>
                  <p className="font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatNumber(Math.round(totalPaid * 100) / 100)}
                  </p>
                </div>
              </div>
            </div>
          )}
        </section>
      )}

      {/* TASKS */}
      {tab === 'tasks' && (
        <section className="space-y-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-5 space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <input
                type="text"
                value={newTaskTitle}
                onChange={(e) => setNewTaskTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleAddTask();
                }}
                placeholder="Add a new task…"
                aria-label="New task title"
                className="sm:col-span-6 h-11 px-3.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
              <select
                value={newTaskPriority}
                onChange={(e) => setNewTaskPriority(e.target.value as TaskPriority)}
                aria-label="Task priority"
                className="sm:col-span-2 h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
              <input
                type="text"
                value={newTaskDue}
                onChange={(e) => setNewTaskDue(e.target.value)}
                placeholder="Due (optional)"
                aria-label="Due date"
                className="sm:col-span-2 h-11 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-sm text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={!newTaskTitle.trim() || addingTask}
                onClick={() => void handleAddTask()}
                className="sm:col-span-2 h-11 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{addingTask ? 'Adding…' : 'Add'}</span>
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900">
              {(
                [
                  ['all', 'All'],
                  ['active', 'Active'],
                  ['done', 'Completed'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTaskFilter(id)}
                  className={`h-8 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    taskFilter === id
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {completedCount > 0 && (
              <button
                type="button"
                onClick={() => void handleClearCompleted()}
                className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
              >
                Clear completed ({completedCount})
              </button>
            )}
          </div>

          {tasksLoading ? (
            <div className="space-y-2">
              <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
              <div className="h-14 rounded-xl bg-slate-200/70 dark:bg-slate-800/60 animate-pulse" />
            </div>
          ) : filteredTasks.length === 0 ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/40 px-5 py-8 text-center">
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {taskFilter === 'all'
                  ? 'No tasks saved yet. Add one above or turn a Planner action plan into tasks.'
                  : `No ${taskFilter === 'active' ? 'active' : 'completed'} tasks right now.`}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60">
              {filteredTasks.map((task) => (
                <div
                  key={task.id}
                  className="flex items-center justify-between gap-3 px-4 py-3"
                >
                  <button
                    type="button"
                    onClick={() => void handleToggleTask(task)}
                    aria-label={task.completed ? `Mark "${task.title}" active` : `Mark "${task.title}" done`}
                    className="flex items-start gap-3 min-w-0 flex-1 text-left cursor-pointer"
                  >
                    {task.completed ? (
                      <CheckSquare className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <Square className="w-5 h-5 text-slate-400 dark:text-slate-500 shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <p
                        className={`text-sm leading-snug break-words ${
                          task.completed
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'font-medium text-slate-900 dark:text-white'
                        }`}
                      >
                        {task.title}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        <span
                          className={`capitalize font-medium ${
                            task.priority === 'high'
                              ? 'text-rose-600 dark:text-rose-400'
                              : task.priority === 'medium'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          {task.priority}
                        </span>
                        {task.dueDate ? ` · ${task.dueDate}` : ''}
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleDeleteTask(task.id)}
                    aria-label={`Delete ${task.title}`}
                    className="w-9 h-9 inline-flex items-center justify-center rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
