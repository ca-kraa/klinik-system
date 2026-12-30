import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from '@nanostores/react';
import { ArrowLeft, Lock, Plus, Search, Send, X } from 'lucide-react';
import { $sessionId, $staff } from '../../stores/clinic';
import type { StaffRole } from '../../stores/seed';
import { useI18n, type TranslationKey } from '../../lib/i18n';
import { isDesktopApp } from '../../lib/platform';
import { showSystemNotification } from '../../lib/notifications';
import { SessionCheck, useWorkspaceAccess } from './WorkspaceGate';
import AccessDenied from './AccessDenied';
import {
  fetchChatContacts,
  fetchChatMessages,
  fetchChatUnread,
  markChatRead,
  sendChatMessage,
  type ChatMessage,
  type ChatPeer,
} from '../../lib/chat';

const ALL_ROLES: StaffRole[] = ['register', 'dokter', 'apoteker', 'terapis', 'superadmin'];

const ROLE_LABEL_KEYS: Record<string, TranslationKey> = {
  register: 'role.register',
  dokter: 'role.dokter',
  apoteker: 'role.apoteker',
  terapis: 'role.therapist',
  superadmin: 'role.superadmin',
};

const QUICK_REPLIES: TranslationKey[] = [
  'chat.quick.ready',
  'chat.quick.rx',
  'chat.quick.cashier',
  'chat.quick.stock',
];

let chatSoundBroken = false;
const playChatSound = () => {
  if (chatSoundBroken || typeof window === 'undefined' || typeof Audio === 'undefined') return;
  try {
    const audio = new Audio('/audio/notif-chat.mp3');
    audio.addEventListener('error', () => {
      chatSoundBroken = true;
    });
    
    void audio.play().catch(() => undefined);
  } catch {
    chatSoundBroken = true;
  }
};


const initialsOf = (name: string) =>
  name
    .replace(/^dr\.\s*/i, '')
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0))
    .join('')
    .toUpperCase();

const formatTime = (timestamp: number, yesterdayLabel: string, daysAgo: (n: number) => string) => {
  const date = new Date(timestamp);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startOfDay = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const dayDiff = Math.round((startOfToday - startOfDay) / 86_400_000);
  if (dayDiff === 0) {
    return date.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
  }
  if (dayDiff === 1) return yesterdayLabel;
  return daysAgo(dayDiff);
};

interface ContactRow {
  staffId: string;
  name: string;
  role: string;
  online: boolean;
}

export default function ChatView() {
  const { t } = useI18n();
  const { mounted, me, allowed } = useWorkspaceAccess(ALL_ROLES);
  const staff = useStore($staff);
  const sessionId = useStore($sessionId);

  const [desktop, setDesktop] = useState(false);
  const [online, setOnline] = useState<ChatPeer[]>([]);
  const [messages, setMessages] = useState<Record<string, ChatMessage[]>>({});
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [activeId, setActiveId] = useState<string>('');
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [selfName, setSelfName] = useState('');
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatQuery, setNewChatQuery] = useState('');

  const seenIds = useRef<Set<string>>(new Set());
  const initialised = useRef(false);
  const activeRef = useRef('');
  const selfRef = useRef('');
  const threadRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    setDesktop(isDesktopApp());
  }, []);

  useEffect(() => {
    activeRef.current = activeId;
  }, [activeId]);

  const meId = mounted && me ? me.id : sessionId;

  useEffect(() => {
    selfRef.current = meId ?? '';
  }, [meId]);

  const contacts = useMemo<ContactRow[]>(() => {
    const map = new Map<string, ContactRow>();
    for (const member of staff) {
      if (!member || member.id === meId) continue;
      if (member.active === false) continue;
      map.set(member.id, {
        staffId: member.id,
        name: member.name,
        role: member.role,
        online: false,
      });
    }
    for (const peer of online) {
      if (peer.staffId === meId) continue;
      const existing = map.get(peer.staffId);
      if (existing) {
        existing.online = true;
        existing.name = peer.staffName || existing.name;
        existing.role = peer.role || existing.role;
      } else {
        map.set(peer.staffId, {
          staffId: peer.staffId,
          name: peer.staffName,
          role: peer.role,
          online: true,
        });
      }
    }
    return [...map.values()];
  }, [staff, online, meId]);

  const notifyIncoming = useCallback(
    (message: ChatMessage) => {
      if (message.fromStaffId === selfRef.current) return;
      playChatSound();
      void showSystemNotification(message.fromName, message.text.slice(0, 100), `chat-${message.id}`);
    },
    [],
  );

  const loadContacts = useCallback(async () => {
    if (document.visibilityState === 'hidden') return;
    const [result, unreadItems] = await Promise.all([fetchChatContacts(), fetchChatUnread()]);
    if (result) {
      setOnline(result.online);
      setSelfName(result.self.staffName);
      if (!selfRef.current) selfRef.current = result.self.staffId;
    }
    const nextUnread: Record<string, number> = {};
    for (const item of unreadItems) nextUnread[item.staffId] = item.count;
    setUnread(nextUnread);
    const total = unreadItems.reduce((sum, item) => sum + item.count, 0);
    try {
      window.dispatchEvent(new CustomEvent('dv-chat-unread', { detail: total }));
    } catch {
      
    }
  }, []);

  const loadHistories = useCallback(
    async (list: ContactRow[]) => {
      if (document.visibilityState === 'hidden' || list.length === 0) return;
      const entries = await Promise.all(
        list.map(async (contact) => ({
          staffId: contact.staffId,
          items: await fetchChatMessages(contact.staffId),
        })),
      );
      const next: Record<string, ChatMessage[]> = {};
      const fresh: ChatMessage[] = [];
      for (const entry of entries) {
        next[entry.staffId] = entry.items;
        for (const message of entry.items) {
          if (!seenIds.current.has(message.id)) {
            seenIds.current.add(message.id);
            fresh.push(message);
          }
        }
      }
      setMessages(next);
      if (!initialised.current) {
        initialised.current = true;
        return;
      }
      for (const message of fresh) notifyIncoming(message);
      
      const active = activeRef.current;
      if (active && next[active]?.some((item) => item.fromStaffId === active && item.readAt === null)) {
        await markChatRead(active);
      }
    },
    [notifyIncoming],
  );

  
  useEffect(() => {
    if (!mounted || !desktop || !meId) return;
    let disposed = false;
    let contactTimer = 0;
    let historyTimer = 0;

    const tickContacts = async () => {
      await loadContacts();
      if (!disposed) contactTimer = window.setTimeout(() => void tickContacts(), 5_000);
    };
    const tickHistories = async () => {
      if (!disposed) await loadHistories(contacts);
      if (!disposed) historyTimer = window.setTimeout(() => void tickHistories(), 3_000);
    };

    void tickContacts();
    void tickHistories();
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void loadContacts();
        void loadHistories(contacts);
      }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      disposed = true;
      window.clearTimeout(contactTimer);
      window.clearTimeout(historyTimer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [mounted, desktop, meId, contacts, loadContacts, loadHistories]);

  
  const activeMessages = activeId ? messages[activeId] ?? [] : [];
  useEffect(() => {
    const node = threadRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [activeId, activeMessages.length]);

  
  useEffect(() => {
    const node = inputRef.current;
    if (!node) return;
    node.style.height = 'auto';
    node.style.height = `${Math.min(140, node.scrollHeight)}px`;
  }, [draft]);

  const selectContact = async (contactId: string) => {
    setActiveId(contactId);
    activeRef.current = contactId;
    setUnread((prev) => ({ ...prev, [contactId]: 0 }));
    await markChatRead(contactId);
    const items = await fetchChatMessages(contactId);
    for (const item of items) seenIds.current.add(item.id);
    setMessages((prev) => ({ ...prev, [contactId]: items }));
    window.setTimeout(() => inputRef.current?.focus(), 50);
  };

  const handleSend = async () => {
    const text = draft.trim();
    if (!text || !activeId || sending) return;
    const recipient = contacts.find((contact) => contact.staffId === activeId);
    setSending(true);
    const message = await sendChatMessage(activeId, recipient?.name ?? activeId, text);
    setSending(false);
    if (!message) {
      return;
    }
    seenIds.current.add(message.id);
    setMessages((prev) => ({
      ...prev,
      [activeId]: [...(prev[activeId] ?? []), message],
    }));
    setDraft('');
  };

  if (!mounted) return <SessionCheck />;
  if (!me || !allowed) return <AccessDenied signedIn={Boolean(me)} role={me?.role} />;

  if (!desktop) {
    return (
      <div className="mx-auto max-w-[560px] rounded-md border border-border bg-surface p-6 text-center shadow-hairline">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-md bg-surface-alt text-brand">
          <Lock size={22} strokeWidth={1.6} aria-hidden="true" />
        </div>
        <h2 className="mt-3 text-base font-semibold text-ink">{t('chat.appOnlyTitle')}</h2>
        <p className="mt-1 text-sm text-muted">{t('chat.appOnly')}</p>
      </div>
    );
  }

  const conversationContacts = contacts.filter(
    (contact) => (messages[contact.staffId] ?? []).length > 0,
  );

  const filtered = conversationContacts
    .filter((contact) => {
      const needle = query.trim().toLowerCase();
      if (!needle) return true;
      const roleLabel = t(ROLE_LABEL_KEYS[contact.role] ?? 'chat.roleStaff');
      return (
        contact.name.toLowerCase().includes(needle) || roleLabel.toLowerCase().includes(needle)
      );
    })
    .sort((a, b) => {
      const lastA = (messages[a.staffId] ?? []).at(-1)?.createdAt ?? 0;
      const lastB = (messages[b.staffId] ?? []).at(-1)?.createdAt ?? 0;
      if (lastA !== lastB) return lastB - lastA;
      if (a.online !== b.online) return a.online ? -1 : 1;
      return a.name.localeCompare(b.name);
    });

  
  const registeredStaff = staff
    .filter((member) => member && member.id !== meId && member.active !== false)
    .map((member) => {
      const contact = contacts.find((item) => item.staffId === member.id);
      return {
        id: member.id,
        name: member.name?.trim() || member.id,
        role: member.role,
        online: contact?.online ?? false,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  const newChatStaff = registeredStaff.filter((member) => {
    const needle = newChatQuery.trim().toLowerCase();
    if (!needle) return true;
    const roleLabel = t(ROLE_LABEL_KEYS[member.role] ?? 'chat.roleStaff');
    return (
      member.name.toLowerCase().includes(needle) ||
      member.id.toLowerCase().includes(needle) ||
      roleLabel.toLowerCase().includes(needle)
    );
  });

  const totalUnread = Object.values(unread).reduce((sum, count) => sum + count, 0);
  const activeContact = contacts.find((contact) => contact.staffId === activeId) ?? null;
  const activeRoleLabel = activeContact
    ? t(ROLE_LABEL_KEYS[activeContact.role] ?? 'chat.roleStaff')
    : '';

  return (
    <div className="grid min-h-[560px] overflow-hidden rounded-md border border-border bg-surface shadow-hairline lg:grid-cols-[300px_minmax(0,1fr)] lg:h-[calc(100vh-190px)]">
      {}
      <aside
        className={`flex min-h-0 flex-col border-b border-border bg-surface-alt/50 lg:border-b-0 lg:border-r ${
          activeId ? 'hidden lg:flex' : 'flex'
        }`}
      >
        <div className="border-b border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-ink">{t('chat.title')}</h2>
            <div className="flex items-center gap-1.5">
              {totalUnread > 0 && (
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-sm bg-brand px-1.5 font-mono text-[10px] font-semibold text-white">
                  {totalUnread}
                </span>
              )}
              <button
                type="button"
                onClick={() => {
                  setNewChatQuery('');
                  setNewChatOpen(true);
                }}
                className="tap inline-flex h-8 items-center gap-1 rounded-md border border-brand bg-brand px-2.5 text-[12px] font-semibold text-white transition-colors hover:bg-brand-hover focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                <Plus size={14} strokeWidth={2} aria-hidden="true" />
                {t('chat.newChat')}
              </button>
            </div>
          </div>
          <div className="relative mt-2">
            <Search
              size={14}
              strokeWidth={1.6}
              className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('chat.searchPlaceholder')}
              aria-label={t('chat.searchPlaceholder')}
              className="h-9 w-full rounded-md border border-border bg-surface pl-8 pr-2 text-[13px] text-ink outline-none placeholder:text-muted focus:border-brand"
            />
          </div>
        </div>
        <ul className="scroll-slim min-h-0 flex-1 overflow-y-auto">
          {filtered.length === 0 && (
            <li className="p-4 text-center text-[12px] text-muted">{t('chat.emptyConversations')}</li>
          )}
          {filtered.map((contact) => {
            const list = messages[contact.staffId] ?? [];
            const last = list[list.length - 1];
            const count = contact.staffId === activeId ? 0 : unread[contact.staffId] ?? 0;
            const roleLabel = t(ROLE_LABEL_KEYS[contact.role] ?? 'chat.roleStaff');
            return (
              <li key={contact.staffId}>
                <button
                  type="button"
                  onClick={() => void selectContact(contact.staffId)}
                  aria-current={activeId === contact.staffId ? 'true' : undefined}
                  className={`flex w-full items-center gap-3 border-l-2 px-3 py-2.5 text-left transition-colors ${
                    activeId === contact.staffId
                      ? 'border-brand bg-surface'
                      : 'border-transparent hover:bg-surface'
                  }`}
                >
                  <span className="relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[12px] font-semibold text-brand">
                    {initialsOf(contact.name)}
                    <span
                      aria-hidden="true"
                      className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface ${
                        contact.online ? 'bg-ok' : 'bg-muted'
                      }`}
                    />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13px] font-semibold text-ink">
                        {contact.name}
                      </span>
                      {last && (
                        <span className="shrink-0 text-[10px] text-muted">
                          {formatTime(last.createdAt, t('chat.yesterday'), (n) =>
                            t('chat.daysAgo', { count: n }),
                          )}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2">
                      <span className="truncate text-[11px] text-muted">
                        {roleLabel} · {contact.online ? t('chat.online') : t('chat.offline')}
                        {last ? ` · ${last.text}` : ''}
                      </span>
                      {count > 0 && (
                        <span className="inline-flex h-5 min-w-[20px] shrink-0 items-center justify-center rounded-full bg-danger px-1.5 font-mono text-[10px] font-semibold text-white">
                          {count}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      {}
      <section className={`min-h-0 flex-col ${activeId ? 'flex' : 'hidden lg:flex'}`}>
        {!activeContact ? (
          <div className="flex flex-1 items-center justify-center p-8 text-center text-sm text-muted">
            {t('chat.emptyThread')}
          </div>
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-border bg-surface px-3 py-2.5">
              <button
                type="button"
                onClick={() => setActiveId('')}
                className="tap inline-flex h-9 w-9 items-center justify-center rounded-md border border-border text-ink hover:bg-surface-alt lg:hidden"
                aria-label={t('chat.back')}
              >
                <ArrowLeft size={16} strokeWidth={1.6} aria-hidden="true" />
              </button>
              <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold text-brand">
                {initialsOf(activeContact.name)}
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{activeContact.name}</p>
                <p className="text-[11px] text-muted">
                  {activeRoleLabel} ·{' '}
                  {activeContact.online ? t('chat.online') : t('chat.offline')}
                </p>
              </div>
            </header>

            <div className="border-b border-warn-ink/20 bg-warn-bg px-3 py-2 text-[11px] text-warn-ink">
              {t('chat.privacyNote')}
            </div>

            <div ref={threadRef} className="scroll-slim min-h-0 flex-1 space-y-2 overflow-y-auto bg-bg/40 p-3">
              {activeMessages.length === 0 && (
                <p className="py-8 text-center text-[12px] text-muted">{t('chat.noMessages')}</p>
              )}
              {activeMessages.map((message) => {
                const mine = message.fromStaffId === selfRef.current;
                return (
                  <div key={message.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                    <div className="max-w-[78%]">
                      <div
                        className={`whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-[13px] ${
                          mine
                            ? 'bg-brand text-white'
                            : 'border border-border bg-surface text-ink'
                        }`}
                      >
                        {message.text}
                      </div>
                      <p
                        className={`mt-0.5 text-[10px] text-muted ${mine ? 'text-right' : 'text-left'}`}
                      >
                        {formatTime(message.createdAt, t('chat.yesterday'), (n) =>
                          t('chat.daysAgo', { count: n }),
                        )}
                        {mine && (
                          <span className="ml-1">
                            {message.readAt ? '✓✓' : message.deliveredAt ? '✓' : '…'}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                );
              })}
            </div>

            <footer className="border-t border-border bg-surface p-3">
              <div className="mb-2 flex flex-wrap gap-1.5">
                {QUICK_REPLIES.map((key) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      setDraft(t(key));
                      inputRef.current?.focus();
                    }}
                    className="tap rounded-md border border-border bg-surface-alt px-2 py-1 text-[11px] text-ink transition-colors hover:border-brand hover:bg-surface"
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
              <div className="flex items-end gap-2">
                <textarea
                  ref={inputRef}
                  rows={1}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' && !event.shiftKey) {
                      event.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={t('chat.inputPlaceholder')}
                  aria-label={t('chat.inputPlaceholder')}
                  className="scroll-slim min-h-[40px] flex-1 resize-none rounded-md border border-border bg-bg/40 px-3 py-2 text-[13px] text-ink outline-none placeholder:text-muted focus:border-brand"
                />
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={!draft.trim() || sending}
                  className="tap inline-flex h-10 items-center gap-1.5 rounded-md bg-brand px-3 text-[13px] font-semibold text-white disabled:opacity-50"
                >
                  <Send size={15} strokeWidth={1.8} aria-hidden="true" />
                  {t('chat.send')}
                </button>
              </div>
              <p className="mt-1 text-[10px] text-muted">
                {t('chat.selfLabel', { name: selfName || me.name })}
              </p>
            </footer>
          </>
        )}
      </section>

      {newChatOpen && (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-ink/40 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={t('chat.newChatTitle')}
          onClick={(event) => {
            if (event.target === event.currentTarget) setNewChatOpen(false);
          }}
        >
          <div className="anim-scale flex max-h-[70vh] w-full max-w-[420px] flex-col overflow-hidden rounded-md border border-border bg-surface shadow-hairline">
            <div className="flex items-start justify-between gap-3 border-b border-border px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-ink">{t('chat.newChatTitle')}</h3>
                <p className="mt-0.5 text-[11px] text-muted">{t('chat.newChatHint')}</p>
              </div>
              <button
                type="button"
                onClick={() => setNewChatOpen(false)}
                aria-label={t('chat.newChatClose')}
                className="tap inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border text-ink hover:bg-surface-alt"
              >
                <X size={15} strokeWidth={1.8} aria-hidden="true" />
              </button>
            </div>
            <div className="border-b border-border p-3">
              <div className="relative">
                <Search
                  size={14}
                  strokeWidth={1.6}
                  className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  autoFocus
                  value={newChatQuery}
                  onChange={(event) => setNewChatQuery(event.target.value)}
                  placeholder={t('chat.newChatSearch')}
                  aria-label={t('chat.newChatSearch')}
                  className="h-9 w-full rounded-md border border-border bg-surface pl-8 pr-2 text-[13px] text-ink outline-none placeholder:text-muted focus:border-brand"
                />
              </div>
            </div>
            <ul className="scroll-slim min-h-0 flex-1 overflow-y-auto p-1.5">
              {newChatStaff.length === 0 && (
                <li className="p-4 text-center text-[12px] text-muted">
                  {t('chat.newChatEmpty')}
                </li>
              )}
              {newChatStaff.map((member) => (
                <li key={member.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setNewChatOpen(false);
                      setNewChatQuery('');
                      void selectContact(member.id);
                    }}
                    className="flex w-full items-center gap-3 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-surface-alt focus-visible:ring-2 focus-visible:ring-brand"
                  >
                    <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand/10 text-[11px] font-semibold text-brand">
                      {initialsOf(member.name)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-semibold text-ink">
                        {member.name}
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] text-muted">
                      {t(ROLE_LABEL_KEYS[member.role] ?? 'chat.roleStaff')} · {member.online ? t('chat.online') : t('chat.offline')}
                    </span>
                    </span>
                    <span className="shrink-0 rounded-sm border border-border bg-surface-alt px-2 py-0.5 text-[10px] font-medium text-muted">
                      {member.online ? t('chat.online') : t('chat.offline')}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
