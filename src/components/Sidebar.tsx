import { useState } from 'react';
import {
  Check,
  FileText,
  LayoutGrid,
  LogOut,
  MessageSquare,
  Moon,
  PenLine,
  Pencil,
  Plus,
  Presentation,
  Search,
  Sun,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { NexoLogo } from './NexoLogo.tsx';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { ConversationSummary, UserProfile } from '../types.ts';

export type WorkspaceView = 'chat' | 'writing' | 'slides' | 'documents' | 'tools' | 'account';

interface SidebarProps {
  open: boolean;
  onCloseMobile: () => void;
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  conversations: ConversationSummary[];
  activeConversationId: number | null;
  conversationsLoading: boolean;
  onNewChat: () => void;
  onSelectConversation: (id: number) => void;
  onRenameConversation: (id: number, newTitle: string) => Promise<void>;
  onDeleteConversation: (id: number) => Promise<void>;
  profile: UserProfile | null;
  displayName: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onSignOut: () => void;
}

export function Sidebar({
  open,
  onCloseMobile,
  activeView,
  onSelectView,
  conversations,
  activeConversationId,
  conversationsLoading,
  onNewChat,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  profile,
  displayName,
  theme,
  onToggleTheme,
  onSignOut,
}: SidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const filtered = conversations.filter((c) =>
    c.title.toLowerCase().includes(searchQuery.trim().toLowerCase()),
  );

  const startRename = (conv: ConversationSummary) => {
    setConfirmDeleteId(null);
    setEditingId(conv.id);
    setEditTitle(conv.title);
  };

  const commitRename = async (id: number) => {
    const trimmed = editTitle.trim();
    if (!trimmed) {
      setEditingId(null);
      return;
    }
    setBusyId(id);
    try {
      await onRenameConversation(id, trimmed);
      setEditingId(null);
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async (id: number) => {
    setBusyId(id);
    try {
      await onDeleteConversation(id);
      setConfirmDeleteId(null);
    } finally {
      setBusyId(null);
    }
  };

  const sidebarContent = (
    <div className="flex flex-col h-full w-[276px] bg-white dark:bg-[#0C1322] border-r border-slate-200 dark:border-slate-800/90 text-slate-900 dark:text-slate-100">
      <div className="h-16 px-4 flex items-center justify-between gap-2 border-b border-slate-200/80 dark:border-slate-800/80 shrink-0">
        <NexoLogo size={28} />
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close sidebar"
          className="lg:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <div className="p-3 space-y-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            onNewChat();
            onCloseMobile();
          }}
          className="w-full h-11 px-4 rounded-xl bg-gradient-to-r from-blue-600 to-violet-600 hover:from-blue-500 hover:to-violet-500 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 transition-all whitespace-nowrap cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>New chat</span>
        </button>

        <div className="space-y-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-900">
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => {
                onSelectView('chat');
                onCloseMobile();
              }}
              className={`h-9 px-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'chat'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Chat</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectView('writing');
                onCloseMobile();
              }}
              className={`h-9 px-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'writing'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <PenLine className="w-3.5 h-3.5 shrink-0" />
              <span>Write</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectView('slides');
                onCloseMobile();
              }}
              className={`h-9 px-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'slides'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Presentation className="w-3.5 h-3.5 shrink-0" />
              <span>Slides</span>
            </button>
          </div>
          <div className="grid grid-cols-3 gap-1">
            <button
              type="button"
              onClick={() => {
                onSelectView('documents');
                onCloseMobile();
              }}
              className={`h-9 px-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'documents'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0" />
              <span>Docs</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectView('tools');
                onCloseMobile();
              }}
              className={`h-9 px-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'tools'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Wrench className="w-3.5 h-3.5 shrink-0" />
              <span>Tools</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onSelectView('account');
                onCloseMobile();
              }}
              className={`h-9 px-1.5 rounded-md text-[11px] font-medium inline-flex items-center justify-center gap-1 transition-colors whitespace-nowrap cursor-pointer ${
                activeView === 'account'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span>Account</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search chats…"
            aria-label="Search conversations"
            className="w-full h-9 pl-8 pr-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/80 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-2 pb-3 space-y-1">
        <p className="px-2 pt-1 pb-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
          Conversations
        </p>

        {conversationsLoading ? (
          <div className="space-y-1.5 px-2">
            <div className="h-9 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-9 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
            <div className="h-9 rounded-lg bg-slate-100 dark:bg-slate-800/60 animate-pulse" />
          </div>
        ) : filtered.length === 0 ? (
          <p className="px-2 py-4 text-xs text-slate-500 dark:text-slate-400">
            {searchQuery.trim()
              ? 'No matching conversations.'
              : 'Your saved chats will appear here.'}
          </p>
        ) : (
          filtered.map((conv) => {
            const isActive = activeView === 'chat' && activeConversationId === conv.id;
            const isEditing = editingId === conv.id;
            const isConfirmingDelete = confirmDeleteId === conv.id;

            if (isEditing) {
              return (
                <div
                  key={conv.id}
                  className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80"
                >
                  <input
                    type="text"
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') void commitRename(conv.id);
                      if (e.key === 'Escape') setEditingId(null);
                    }}
                    autoFocus
                    aria-label="Conversation title"
                    className="flex-1 min-w-0 h-8 px-2 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none"
                  />
                  <button
                    type="button"
                    disabled={busyId === conv.id}
                    onClick={() => void commitRename(conv.id)}
                    aria-label="Save title"
                    className="w-8 h-8 inline-flex items-center justify-center rounded text-blue-600 dark:text-blue-400 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    aria-label="Cancel rename"
                    className="w-8 h-8 inline-flex items-center justify-center rounded text-slate-500 hover:bg-slate-200 dark:hover:bg-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              );
            }

            if (isConfirmingDelete) {
              return (
                <div
                  key={conv.id}
                  className="flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70"
                >
                  <span className="text-xs text-red-800 dark:text-red-200 truncate">
                    Delete chat?
                  </span>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      disabled={busyId === conv.id}
                      onClick={() => void confirmDelete(conv.id)}
                      className="px-2 py-1 rounded text-xs font-medium bg-red-600 text-white hover:bg-red-500 cursor-pointer"
                    >
                      Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="px-2 py-1 rounded text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={conv.id}
                className={`group flex items-center gap-1 rounded-lg transition-colors ${
                  isActive
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-900 dark:text-blue-100'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    onSelectConversation(conv.id);
                    onCloseMobile();
                  }}
                  className="flex-1 min-w-0 text-left px-2.5 py-2.5 text-xs font-medium truncate cursor-pointer"
                >
                  {conv.title}
                </button>
                <div className="flex items-center pr-1 opacity-100 sm:opacity-0 sm:group-hover:opacity-100 focus-within:opacity-100 transition-opacity shrink-0">
                  <button
                    type="button"
                    onClick={() => startRename(conv)}
                    aria-label={`Rename ${conv.title}`}
                    className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingId(null);
                      setConfirmDeleteId(conv.id);
                    }}
                    aria-label={`Delete ${conv.title}`}
                    className="w-7 h-7 inline-flex items-center justify-center rounded text-slate-500 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-200/70 dark:hover:bg-slate-700/70 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="p-3 border-t border-slate-200 dark:border-slate-800/90 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs text-slate-600 dark:text-slate-400">
          <span className="truncate font-medium text-slate-900 dark:text-white">
            {displayName}
          </span>
          <span className="font-mono tabular-nums whitespace-nowrap shrink-0">
            {profile?.plan ?? 'FREE'} · {profile?.creditsRemaining ?? 0} cr
          </span>
        </div>

        <PWAInstallButton compact />

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleTheme}
            className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button
            type="button"
            onClick={onSignOut}
            className="flex-1 h-10 px-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign out</span>
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <>
      {open && (
        <aside className="hidden lg:block shrink-0 h-screen sticky top-0">
          {sidebarContent}
        </aside>
      )}

      {open && (
        <div className="lg:hidden fixed inset-0 z-40 flex">
          <div
            onClick={onCloseMobile}
            aria-hidden="true"
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-[2px]"
          />
          <aside className="relative z-50 h-full shadow-2xl">{sidebarContent}</aside>
        </div>
      )}
    </>
  );
}
