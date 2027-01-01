import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Bot,
  Download,
  Moon,
  PanelLeft,
  PanelLeftClose,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sun,
} from 'lucide-react';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase.ts';
import { NexoLogo } from './components/NexoLogo.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { OfflineBanner } from './components/OfflineBanner.tsx';
import { Sidebar, type WorkspaceView } from './components/Sidebar.tsx';
import { ChatWorkspace } from './components/ChatWorkspace.tsx';
import { DocumentStudio } from './components/DocumentStudio.tsx';
import { WritingStudio } from './components/WritingStudio.tsx';
import { PresentationStudio } from './components/PresentationStudio.tsx';
import { ProductivityTools } from './components/ProductivityTools.tsx';
import { AccountView } from './components/AccountView.tsx';
import type {
  ChatMessage,
  ConversationSummary,
  PendingAttachment,
  ThinkingMode,
  UserProfile,
} from './types.ts';

const MASCOT_SRC = '/src/assets/images/nexo_mascot_1798409171413.jpg';

interface SsePayload {
  type: 'user_message' | 'delta' | 'done' | 'error';
  text?: string;
  error?: string;
  message?: ChatMessage;
  conversationTitle?: string;
  conversationUpdatedAt?: string;
  creditsRemaining?: number;
  creditsUsed?: number;
}

export default function App() {
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [signingIn, setSigningIn] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [mascotFailed, setMascotFailed] = useState(false);

  const [sidebarOpen, setSidebarOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [activeView, setActiveView] = useState<WorkspaceView>('chat');
  const [thinkingMode, setThinkingMode] = useState<ThinkingMode>('fast');
  const [webSearch, setWebSearch] = useState(false);

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [conversationsLoading, setConversationsLoading] = useState(false);
  const [activeConversationId, setActiveConversationId] = useState<number | null>(null);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [chatError, setChatError] = useState<string | null>(null);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingChat, setExportingChat] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const lastAttemptRef = useRef<{
    content: string;
    attachment: PendingAttachment | null;
  } | null>(null);

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = window.localStorage.getItem('nexo_theme');
      return saved === 'light' ? 'light' : 'dark';
    } catch {
      return 'dark';
    }
  });

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('nexo_theme', theme);
    } catch {
      // Ignore storage failures
    }
  }, [theme]);

  const loadProfile = useCallback(async () => {
    setProfileLoading(true);
    setGlobalError(null);
    try {
      const response = await authFetch('/api/me');
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not load your account.');
      }
      const userProfile = data.user as UserProfile;
      setProfile(userProfile);
      if (userProfile.themePreference === 'light' || userProfile.themePreference === 'dark') {
        setTheme(userProfile.themePreference);
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to reach the server.');
    } finally {
      setProfileLoading(false);
    }
  }, []);

  const loadConversations = useCallback(async () => {
    setConversationsLoading(true);
    try {
      const response = await authFetch('/api/conversations');
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not load conversation history.');
      }
      setConversations((data.conversations ?? []) as ConversationSummary[]);
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to load conversations.');
    } finally {
      setConversationsLoading(false);
    }
  }, []);

  const loadMessages = useCallback(async (conversationId: number) => {
    setMessagesLoading(true);
    setChatError(null);
    try {
      const response = await authFetch(`/api/conversations/${conversationId}/messages`);
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not load conversation messages.');
      }
      setMessages((data.messages ?? []) as ChatMessage[]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to load messages.');
    } finally {
      setMessagesLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void loadProfile();
        void loadConversations();
      } else {
        abortRef.current?.abort();
        setProfile(null);
        setConversations([]);
        setActiveConversationId(null);
        setMessages([]);
        setStreamingText('');
        setIsStreaming(false);
        setProfileLoading(false);
      }
    });
    return () => unsubscribe();
  }, [loadProfile, loadConversations]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setGlobalError(null);
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user') {
        setGlobalError('Sign-in was cancelled. Tap the button again when you are ready.');
      } else if (code === 'auth/popup-blocked') {
        setGlobalError('Your browser blocked the sign-in window. Please allow pop-ups and try again.');
      } else {
        setGlobalError('Sign-in could not be completed. Please try again.');
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    setGlobalError(null);
    abortRef.current?.abort();
    try {
      await logOut();
    } catch {
      setGlobalError('Could not sign out right now. Please try again.');
    }
  };

  const handleToggleTheme = async () => {
    const nextTheme: 'dark' | 'light' = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
    if (firebaseUser) {
      try {
        const res = await authFetch('/api/me/theme', {
          method: 'PATCH',
          body: JSON.stringify({ theme: nextTheme }),
        });
        if (!res.ok) {
          throw new Error('Could not save theme preference.');
        }
        setProfile((prev) => (prev ? { ...prev, themePreference: nextTheme } : prev));
      } catch {
        setGlobalError('Theme updated locally, but could not be saved to your account.');
      }
    }
  };

  const handleSaveInstructions = async (customInstructions: string) => {
    const res = await authFetch('/api/me/instructions', {
      method: 'PATCH',
      body: JSON.stringify({ customInstructions }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data?.error || 'Could not save personal memory.');
    }
    setProfile((prev) =>
      prev ? { ...prev, customInstructions: String(data.customInstructions ?? '') } : prev,
    );
  };

  const handleCreditsUpdate = (
    creditsRemaining: number,
    creditsUsed: number,
    docDelta = 0,
  ) => {
    setProfile((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        creditsRemaining: creditsRemaining >= 0 ? creditsRemaining : prev.creditsRemaining,
        creditsUsed: creditsUsed >= 0 ? creditsUsed : prev.creditsUsed,
        documentCount: Math.max(0, prev.documentCount + docDelta),
      };
    });
  };

  const handleNewChat = () => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingText('');
    setChatError(null);
    setActiveView('chat');
    setActiveConversationId(null);
    setMessages([]);
  };

  const handleSelectConversation = (id: number) => {
    abortRef.current?.abort();
    setIsStreaming(false);
    setStreamingText('');
    setChatError(null);
    setActiveView('chat');
    setActiveConversationId(id);
    void loadMessages(id);
  };

  const handleRenameConversation = async (id: number, newTitle: string) => {
    try {
      const response = await authFetch(`/api/conversations/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: newTitle }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not rename conversation.');
      }
      const updated = data.conversation as ConversationSummary;
      setConversations((prev) => prev.map((c) => (c.id === id ? updated : c)));
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to rename conversation.');
    }
  };

  const handleDeleteConversation = async (id: number) => {
    try {
      const response = await authFetch(`/api/conversations/${id}`, {
        method: 'DELETE',
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data?.error || 'Could not delete conversation.');
      }
      setConversations((prev) => prev.filter((c) => c.id !== id));
      setProfile((prev) =>
        prev ? { ...prev, conversationCount: Math.max(0, prev.conversationCount - 1) } : prev,
      );
      if (activeConversationId === id) {
        setActiveConversationId(null);
        setMessages([]);
      }
    } catch (err) {
      setGlobalError(err instanceof Error ? err.message : 'Unable to delete conversation.');
    }
  };

  const consumeSseStream = async (
    response: Response,
    conversationId: number,
    options: { replaceLastAssistant?: boolean; truncatedFromMessageId?: number } = {},
  ) => {
    const reader = response.body?.getReader();
    if (!reader) {
      throw new Error('Streaming is not available in this browser.');
    }

    const decoder = new TextDecoder();
    let buffer = '';
    let accumulated = '';
    let receivedDone = false;

    const processChunk = (rawChunk: string) => {
      const lines = rawChunk.split(/\r?\n/);
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':') || !line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;

        let payload: SsePayload;
        try {
          payload = JSON.parse(jsonStr) as SsePayload;
        } catch {
          continue;
        }

        if (payload.type === 'user_message' && payload.message) {
          const userMsg = payload.message;
          setMessages((prev) => {
            if (options.truncatedFromMessageId) {
              const idx = prev.findIndex((m) => m.id === options.truncatedFromMessageId);
              if (idx !== -1) {
                return [...prev.slice(0, idx), userMsg];
              }
            }
            if (prev.some((m) => m.id === userMsg.id)) return prev;
            return [...prev, userMsg];
          });
        } else if (payload.type === 'delta' && payload.text) {
          accumulated += payload.text;
          setStreamingText(accumulated);
        } else if (payload.type === 'error') {
          throw new Error(payload.error || 'Could not generate a response.');
        } else if (payload.type === 'done' && payload.message) {
          receivedDone = true;
          const assistantMsg = payload.message;
          setStreamingText('');
          setMessages((prev) => {
            if (options.replaceLastAssistant) {
              const lastIdx = prev.length - 1;
              if (lastIdx >= 0 && prev[lastIdx]?.role === 'assistant') {
                return [...prev.slice(0, lastIdx), assistantMsg];
              }
            }
            if (prev.some((m) => m.id === assistantMsg.id)) return prev;
            return [...prev, assistantMsg];
          });

          if (payload.conversationTitle) {
            const nextTitle = payload.conversationTitle;
            const nextUpdated = payload.conversationUpdatedAt ?? new Date().toISOString();
            setConversations((prev) => {
              const exists = prev.some((c) => c.id === conversationId);
              if (!exists) return prev;
              const updated = prev.map((c) =>
                c.id === conversationId
                  ? { ...c, title: nextTitle, updatedAt: nextUpdated }
                  : c,
              );
              return updated.sort(
                (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
              );
            });
          }

          if (
            typeof payload.creditsRemaining === 'number' &&
            typeof payload.creditsUsed === 'number'
          ) {
            handleCreditsUpdate(payload.creditsRemaining, payload.creditsUsed);
          }
        }
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const parts = buffer.split(/\r?\n\r?\n/);
      buffer = parts.pop() ?? '';

      for (const part of parts) {
        processChunk(part);
      }
    }

    if (buffer.trim()) {
      processChunk(buffer);
    }

    if (!receivedDone) {
      throw new Error('The response stream ended early. Please tap Retry to try again.');
    }
  };

  const handleSendMessage = async (
    content: string,
    attachment: PendingAttachment | null,
  ) => {
    setChatError(null);
    lastAttemptRef.current = { content, attachment };

    let targetId = activeConversationId;
    if (!targetId) {
      try {
        const res = await authFetch('/api/conversations', {
          method: 'POST',
          body: JSON.stringify({ title: 'New Conversation' }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data?.error || 'Could not start conversation.');
        }
        const created = data.conversation as ConversationSummary;
        targetId = created.id;
        setActiveConversationId(created.id);
        setConversations((prev) => [created, ...prev]);
        setProfile((prev) =>
          prev ? { ...prev, conversationCount: prev.conversationCount + 1 } : prev,
        );
      } catch (err) {
        setChatError(err instanceof Error ? err.message : 'Unable to start a new chat.');
        return;
      }
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setStreamingText('');

    try {
      const response = await authFetch(`/api/conversations/${targetId}/messages`, {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          content,
          thinkingMode,
          webSearch,
          attachment: attachment
            ? {
                name: attachment.name,
                mimeType: attachment.mimeType,
                base64Data: attachment.base64Data,
              }
            : null,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Unable to send your message.');
      }

      await consumeSseStream(response, targetId);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStreamingText('');
      } else {
        setChatError(err instanceof Error ? err.message : 'Connection error while streaming.');
        setStreamingText('');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleEditMessage = async (messageId: number, newContent: string) => {
    if (!activeConversationId || isStreaming) return;
    setChatError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setStreamingText('');

    try {
      const response = await authFetch(
        `/api/conversations/${activeConversationId}/messages/${messageId}`,
        {
          method: 'PUT',
          signal: controller.signal,
          body: JSON.stringify({
            content: newContent,
            thinkingMode,
            webSearch,
          }),
        },
      );

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Unable to update your message.');
      }

      await consumeSseStream(response, activeConversationId, {
        truncatedFromMessageId: messageId,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStreamingText('');
      } else {
        setChatError(err instanceof Error ? err.message : 'Unable to resend edited message.');
        setStreamingText('');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleRegenerate = async () => {
    if (!activeConversationId || isStreaming) return;
    setChatError(null);
    const controller = new AbortController();
    abortRef.current = controller;
    setIsStreaming(true);
    setStreamingText('');

    try {
      const response = await authFetch(`/api/conversations/${activeConversationId}/regenerate`, {
        method: 'POST',
        signal: controller.signal,
        body: JSON.stringify({
          thinkingMode,
          webSearch,
        }),
      });

      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Unable to regenerate response.');
      }

      await consumeSseStream(response, activeConversationId, {
        replaceLastAssistant: true,
      });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setStreamingText('');
      } else {
        setChatError(err instanceof Error ? err.message : 'Unable to regenerate right now.');
        setStreamingText('');
      }
    } finally {
      setIsStreaming(false);
      abortRef.current = null;
    }
  };

  const handleStopStreaming = () => {
    abortRef.current?.abort();
  };

  const handleRetryLast = () => {
    const last = lastAttemptRef.current;
    if (!last) {
      setChatError(null);
      return;
    }
    void handleSendMessage(last.content, last.attachment);
  };

  const handleExportChat = async (format: 'pdf' | 'txt') => {
    if (!activeConversationId) return;
    setExportMenuOpen(false);
    setExportingChat(true);
    setChatError(null);
    try {
      const response = await authFetch(
        `/api/conversations/${activeConversationId}/export?format=${format}`,
      );
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw new Error(data?.error || 'Could not export this chat.');
      }
      const blob = await response.blob();
      const disposition = response.headers.get('Content-Disposition') || '';
      const match = /filename="([^"]+)"/.exec(disposition);
      const safeName = match?.[1] || `nexo-chat.${format}`;

      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = safeName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Unable to export conversation.');
    } finally {
      setExportingChat(false);
    }
  };

  const displayName =
    profile?.displayName ||
    firebaseUser?.displayName ||
    profile?.email?.split('@')[0] ||
    'Creator';

  const headerTitle =
    activeView === 'account'
      ? 'Account & Studios'
      : activeView === 'documents'
        ? 'Document Studio'
        : activeView === 'writing'
          ? 'Writing & SEO Studio'
          : activeView === 'slides'
            ? 'Presentation Studio'
            : activeView === 'tools'
              ? 'Productivity Tools'
              : conversations.find((c) => c.id === activeConversationId)?.title ?? 'New chat';

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#090E1A] flex items-center justify-center">
        <p className="text-sm text-slate-600 dark:text-slate-400">Loading NEXO AI…</p>
      </div>
    );
  }

  if (!firebaseUser) {
    return (
      <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090E1A] dark:text-slate-100 transition-colors duration-200 flex flex-col">
        <header className="sticky top-0 z-20 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#090E1A]/85 backdrop-blur-md">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
            <NexoLogo size={32} />
            <div className="flex items-center gap-2">
              <PWAInstallButton />
              <button
                type="button"
                onClick={() => void handleToggleTheme()}
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                className="inline-flex items-center justify-center w-10 h-10 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              >
                {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 py-10 sm:py-16">
          {globalError && (
            <div
              role="alert"
              className="mb-8 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm text-red-800 dark:text-red-200"
            >
              {globalError}
            </div>
          )}

          <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center min-h-[68vh]">
            <div className="lg:col-span-7 space-y-6">
              <p className="text-xs font-medium tracking-wide text-blue-600 dark:text-blue-400">
                FEMITECH EMPIRE · Personal AI Platform
              </p>
              <h1
                className="font-display font-bold tracking-tight text-slate-900 dark:text-white leading-[1.08]"
                style={{ fontSize: 'clamp(2.25rem, 5vw, 3.75rem)', textWrap: 'balance' }}
              >
                Your World. Your Intelligence.
              </h1>
              <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 max-w-xl leading-relaxed">
                Chat with streaming AI, use voice input and read aloud, analyze PDF and Word files,
                and generate real downloadable documents from your phone or desktop.
              </p>

              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => void handleSignIn()}
                  disabled={signingIn}
                  className="inline-flex items-center justify-center gap-2.5 h-12 px-6 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 disabled:opacity-60 text-white font-semibold text-sm sm:text-base transition-all shadow-sm whitespace-nowrap cursor-pointer"
                >
                  <ShieldCheck className="w-5 h-5" />
                  <span>{signingIn ? 'Opening sign-in…' : 'Sign in with Google'}</span>
                </button>
              </div>

              <div className="pt-4 border-t border-slate-200 dark:border-slate-800/80 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-600 dark:text-slate-400">
                <span>Writing & SEO Studio</span>
                <span aria-hidden="true">·</span>
                <span>PowerPoint PPTX decks</span>
                <span aria-hidden="true">·</span>
                <span>PDF, DOCX, CSV & TXT studio</span>
              </div>
            </div>

            <div className="lg:col-span-5 flex justify-center">
              <div className="relative w-full max-w-sm aspect-square rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-[#090E1A]">
                {mascotFailed ? (
                  <div className="w-full h-full flex flex-col items-center justify-center gap-3 bg-gradient-to-br from-[#0F172A] via-[#090E1A] to-[#1E1B4B] p-8 text-center">
                    <Bot className="w-16 h-16 text-blue-400" />
                    <p className="font-display text-lg font-semibold text-white">NEXO AI</p>
                  </div>
                ) : (
                  <img
                    src={MASCOT_SRC}
                    alt="NEXO AI friendly robot mascot"
                    referrerPolicy="no-referrer"
                    onError={() => setMascotFailed(true)}
                    className="w-full h-full object-cover"
                  />
                )}
              </div>
            </div>
          </section>
        </main>

        <footer className="border-t border-slate-200/80 dark:border-slate-800/80 py-6">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span>NEXO AI · Powered by FEMITECH EMPIRE</span>
            <span>Your World. Your Intelligence.</span>
          </div>
        </footer>
        <OfflineBanner />
      </div>
    );
  }

  return (
    <div className="h-screen overflow-hidden flex bg-slate-50 text-slate-900 dark:bg-[#090E1A] dark:text-slate-100 transition-colors duration-200">
      <Sidebar
        open={sidebarOpen}
        onCloseMobile={() => {
          if (window.innerWidth < 1024) setSidebarOpen(false);
        }}
        activeView={activeView}
        onSelectView={setActiveView}
        conversations={conversations}
        activeConversationId={activeConversationId}
        conversationsLoading={conversationsLoading}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onRenameConversation={handleRenameConversation}
        onDeleteConversation={handleDeleteConversation}
        profile={profile}
        displayName={displayName}
        theme={theme}
        onToggleTheme={() => void handleToggleTheme()}
        onSignOut={() => void handleSignOut()}
      />

      <div className="flex-1 flex flex-col min-w-0 h-screen">
        <header className="h-14 sm:h-16 px-3 sm:px-5 border-b border-slate-200/80 dark:border-slate-800/80 bg-white/85 dark:bg-[#090E1A]/85 backdrop-blur-md flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen((prev) => !prev)}
              aria-label={sidebarOpen ? 'Collapse sidebar' : 'Open sidebar'}
              className="inline-flex items-center justify-center w-10 h-10 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0 cursor-pointer"
            >
              {sidebarOpen ? (
                <PanelLeftClose className="w-5 h-5" />
              ) : (
                <PanelLeft className="w-5 h-5" />
              )}
            </button>

            <span className="font-display text-sm sm:text-base font-semibold text-slate-900 dark:text-white truncate">
              {headerTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden sm:inline text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
              {profileLoading ? '—' : `${profile?.creditsRemaining ?? 0} credits`}
            </span>

            {activeView === 'chat' && activeConversationId && messages.length > 0 && (
              <div className="relative">
                <button
                  type="button"
                  disabled={exportingChat || isStreaming}
                  onClick={() => setExportMenuOpen((prev) => !prev)}
                  aria-label="Export conversation"
                  aria-expanded={exportMenuOpen}
                  className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {exportingChat ? 'Exporting…' : 'Export'}
                  </span>
                </button>
                {exportMenuOpen && (
                  <>
                    <div
                      className="fixed inset-0 z-20"
                      aria-hidden="true"
                      onClick={() => setExportMenuOpen(false)}
                    />
                    <div className="absolute right-0 mt-1.5 w-40 z-30 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg py-1">
                      <button
                        type="button"
                        onClick={() => void handleExportChat('pdf')}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Download as PDF
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleExportChat('txt')}
                        className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        Download as TXT
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}

            {activeView === 'chat' && (
              <button
                type="button"
                onClick={handleNewChat}
                aria-label="New chat"
                className="inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New chat</span>
              </button>
            )}
          </div>
        </header>

        {globalError && (
          <div
            role="alert"
            className="mx-4 mt-3 flex items-center justify-between gap-3 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs sm:text-sm text-red-800 dark:text-red-200 shrink-0"
          >
            <span className="truncate">{globalError}</span>
            <button
              type="button"
              onClick={() => {
                setGlobalError(null);
                void loadProfile();
                void loadConversations();
              }}
              className="inline-flex items-center gap-1 font-medium underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Retry</span>
            </button>
          </div>
        )}

        {activeView === 'chat' ? (
          <ChatWorkspace
            messages={messages}
            messagesLoading={messagesLoading}
            streamingText={streamingText}
            isStreaming={isStreaming}
            chatError={chatError}
            creditsRemaining={profile?.creditsRemaining ?? 0}
            thinkingMode={thinkingMode}
            onChangeThinkingMode={setThinkingMode}
            webSearch={webSearch}
            onToggleWebSearch={() => setWebSearch((prev) => !prev)}
            onSendMessage={handleSendMessage}
            onEditMessage={handleEditMessage}
            onRegenerate={handleRegenerate}
            onStopStreaming={handleStopStreaming}
            onRetryLast={handleRetryLast}
            onDismissError={() => setChatError(null)}
          />
        ) : activeView === 'writing' ? (
          <div className="flex-1 overflow-y-auto">
            <WritingStudio
              creditsRemaining={profile?.creditsRemaining ?? 0}
              onCreditsUpdate={handleCreditsUpdate}
            />
          </div>
        ) : activeView === 'slides' ? (
          <div className="flex-1 overflow-y-auto">
            <PresentationStudio
              creditsRemaining={profile?.creditsRemaining ?? 0}
              onCreditsUpdate={handleCreditsUpdate}
            />
          </div>
        ) : activeView === 'documents' ? (
          <div className="flex-1 overflow-y-auto">
            <DocumentStudio
              creditsRemaining={profile?.creditsRemaining ?? 0}
              onCreditsUpdate={handleCreditsUpdate}
            />
          </div>
        ) : activeView === 'tools' ? (
          <div className="flex-1 overflow-y-auto">
            <ProductivityTools
              creditsRemaining={profile?.creditsRemaining ?? 0}
              onCreditsUpdate={handleCreditsUpdate}
            />
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto">
            <AccountView
              profile={profile}
              profileLoading={profileLoading}
              onRefreshProfile={() => {
                void loadProfile();
                void loadConversations();
              }}
              onSaveInstructions={handleSaveInstructions}
              onOpenAssistant={() => setActiveView('chat')}
              onOpenDocuments={() => setActiveView('documents')}
              onOpenWriting={() => setActiveView('writing')}
              onOpenSlides={() => setActiveView('slides')}
              onOpenTools={() => setActiveView('tools')}
            />
          </div>
        )}
      </div>
      <OfflineBanner />
    </div>
  );
}
