import { apiFetch } from './api';

export interface ChatPeer {
  staffId: string;
  staffName: string;
  role: string;
  avatar?: string | null;
  address?: string;
  wsPort?: number;
  lastSeen?: number;
}

export interface ChatMessage {
  id: string;
  fromStaffId: string;
  fromName: string;
  fromRole?: string | null;
  toStaffId: string;
  toName: string;
  text: string;
  createdAt: number;
  readAt: number | null;
  deliveredAt: number | null;
}

export interface ChatContactsResult {
  self: { staffId: string; staffName: string; role: string };
  online: ChatPeer[];
  ports: { udpPort: number; wsPort: number };
}

const parse = async (response: Response): Promise<unknown> => {
  if (!response.ok) return null;
  return response.json().catch(() => null);
};

export const fetchChatContacts = async (): Promise<ChatContactsResult | null> => {
  const response = await apiFetch('/api/chat/contacts');
  return (await parse(response)) as ChatContactsResult | null;
};

export const fetchChatMessages = async (withStaffId: string): Promise<ChatMessage[]> => {
  const response = await apiFetch(`/api/chat/messages?with=${encodeURIComponent(withStaffId)}`);
  const data = (await parse(response)) as { items?: ChatMessage[] } | null;
  return Array.isArray(data?.items) ? data.items : [];
};

export const sendChatMessage = async (
  toStaffId: string,
  toName: string,
  text: string,
): Promise<ChatMessage | null> => {
  const response = await apiFetch('/api/chat/send', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ toStaffId, toName, text }),
  });
  const data = (await parse(response)) as { message?: ChatMessage } | null;
  return data?.message ?? null;
};

export const markChatRead = async (fromStaffId: string): Promise<void> => {
  await apiFetch('/api/chat/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ fromStaffId }),
  }).catch(() => undefined);
};

export const fetchChatUnread = async (): Promise<{ staffId: string; count: number }[]> => {
  const response = await apiFetch('/api/chat/unread');
  const data = (await parse(response)) as { items?: { staffId: string; count: number }[] } | null;
  return Array.isArray(data?.items) ? data.items : [];
};
