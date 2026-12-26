import dgram from 'node:dgram';
import os from 'node:os';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

/**
 * LAN chat DERMA VE (desktop app saja).
 * - UDP broadcast port 45454 tiap 5 detik untuk menemukan instans lain di LAN.
 * - WebSocket P2P port 8090 (auto-naik bila terpakai) untuk kirim pesan.
 * - Riwayat pesan disimpan di tabel SQLite ChatMessages, dibersihkan > 7 hari.
 * Tidak ada trafik ke Cloudflare/D1.
 */
const DISCOVERY_PORT = Number(process.env.DERMAVE_CHAT_UDP_PORT) || 45454;
const WS_BASE_PORT = Number(process.env.DERMAVE_CHAT_WS_PORT) || 8090;
const BROADCAST_MS = 5_000;
const PEER_TTL_MS = 15_000;
const CLEANUP_MS = 60 * 60 * 1000;
const RETENTION_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_TEXT = 2000;

const broadcastAddresses = () => {
  const targets = new Set(['255.255.255.255']);
  for (const rows of Object.values(os.networkInterfaces())) {
    for (const row of rows ?? []) {
      if (row.family !== 'IPv4' || row.internal) continue;
      const parts = String(row.address).split('.').map(Number);
      const mask = String(row.netmask ?? '255.255.255.0').split('.').map(Number);
      if (parts.length !== 4 || mask.length !== 4) continue;
      targets.add(parts.map((part, index) => (part | (~mask[index] & 255)) & 255).join('.'));
    }
  }
  return [...targets];
};

export function createChatService({ db, logger = console } = {}) {
  if (!db) throw new Error('createChatService: db wajib diisi');

  db.exec(`
    CREATE TABLE IF NOT EXISTS ChatMessages (
      id TEXT PRIMARY KEY,
      from_staff_id TEXT NOT NULL,
      from_name TEXT NOT NULL,
      from_role TEXT,
      to_staff_id TEXT NOT NULL,
      to_name TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER,
      delivered_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS idx_chat_to_from ON ChatMessages(to_staff_id, from_staff_id, created_at);
  `);

  const insertMessage = db.prepare(`
    INSERT OR IGNORE INTO ChatMessages
      (id, from_staff_id, from_name, from_role, to_staff_id, to_name, text, created_at, read_at, delivered_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const selectHistory = db.prepare(`
    SELECT * FROM ChatMessages
    WHERE (from_staff_id = ? AND to_staff_id = ?) OR (from_staff_id = ? AND to_staff_id = ?)
    ORDER BY created_at ASC LIMIT 500
  `);
  const selectUnread = db.prepare(`
    SELECT from_staff_id AS staffId, COUNT(*) AS count
    FROM ChatMessages WHERE to_staff_id = ? AND read_at IS NULL
    GROUP BY from_staff_id
  `);
  const markReadStmt = db.prepare(`
    UPDATE ChatMessages SET read_at = ?
    WHERE to_staff_id = ? AND from_staff_id = ? AND read_at IS NULL
  `);
  const markDeliveredStmt = db.prepare(
    'UPDATE ChatMessages SET delivered_at = ? WHERE id = ? AND delivered_at IS NULL',
  );
  const cleanupStmt = db.prepare('DELETE FROM ChatMessages WHERE created_at < ?');
  const pendingStmt = db.prepare(
    'SELECT * FROM ChatMessages WHERE from_staff_id = ? AND delivered_at IS NULL ORDER BY created_at ASC',
  );

  /** @type {Map<string, {staffId:string, staffName:string, role:string, avatar:string|null, wsPort:number, address:string, lastSeen:number, appVersion:string}>} */
  const peers = new Map();
  let self = null;
  let udpSocket = null;
  let wsServer = null;
  let wsPort = 0;
  let broadcastTimer = null;
  let sweepTimer = null;
  let cleanupTimer = null;
  let clientSockets = new Set();

  const nowIso = () => Date.now();
  const roleLabel = (role) => String(role ?? 'staff');

  const setIdentity = (staff) => {
    if (!staff?.staffId) return;
    const next = {
      staffId: String(staff.staffId),
      staffName: String(staff.name ?? staff.staffId),
      role: roleLabel(staff.role),
      avatar: null,
    };
    if (self && self.staffId === next.staffId && self.staffName === next.staffName && self.role === next.role) return;
    self = next;
    broadcastPresence();
  };

  const announcePayload = () => ({
    staffId: self?.staffId ?? '',
    staffName: self?.staffName ?? '',
    role: self?.role ?? '',
    avatar: self?.avatar ?? null,
    wsPort,
    appVersion: '1.0.0',
  });

  const broadcastPresence = () => {
    if (!udpSocket || !self) return;
    const payload = Buffer.from(JSON.stringify(announcePayload()));
    for (const address of broadcastAddresses()) {
      try {
        udpSocket.send(payload, 0, payload.length, DISCOVERY_PORT, address);
      } catch {
        // Interface tidak mendukung broadcast; lewati.
      }
    }
  };

  const rowToMessage = (row) => ({
    id: row.id,
    fromStaffId: row.from_staff_id,
    fromName: row.from_name,
    fromRole: row.from_role,
    toStaffId: row.to_staff_id,
    toName: row.to_name,
    text: row.text,
    createdAt: Number(row.created_at),
    readAt: row.read_at === null || row.read_at === undefined ? null : Number(row.read_at),
    deliveredAt:
      row.delivered_at === null || row.delivered_at === undefined ? null : Number(row.delivered_at),
  });

  const storeMessage = (message, deliveredAt = null) => {
    insertMessage.run(
      message.id,
      message.fromStaffId,
      message.fromName,
      message.fromRole ?? null,
      message.toStaffId,
      message.toName,
      message.text,
      message.createdAt,
      message.readAt ?? null,
      deliveredAt,
    );
  };

  const sendOverWs = (peer, message) =>
    new Promise((resolve) => {
      if (!peer?.address || !peer?.wsPort) {
        resolve(false);
        return;
      }
      let settled = false;
      const finish = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        try {
          socket.close();
        } catch {
          // abaikan
        }
        resolve(ok);
      };
      let socket;
      try {
        socket = new WebSocket(`ws://${peer.address}:${peer.wsPort}`);
      } catch {
        resolve(false);
        return;
      }
      const timer = setTimeout(() => finish(false), 2500);
      clientSockets.add(socket);
      socket.on('open', () => {
        try {
          socket.send(JSON.stringify({ type: 'message', message }));
        } catch {
          finish(false);
        }
      });
      socket.on('message', (raw) => {
        try {
          const payload = JSON.parse(String(raw));
          if (payload?.type === 'ack' && payload.id === message.id) finish(true);
        } catch {
          // abaikan payload rusak
        }
      });
      socket.on('close', () => {
        clientSockets.delete(socket);
        finish(false);
      });
      socket.on('error', () => {
        clientSockets.delete(socket);
        finish(false);
      });
    });

  const deliverPending = async (staffId) => {
    if (!self) return;
    const rows = pendingStmt.all(staffId);
    for (const row of rows) {
      const peer = peers.get(row.to_staff_id);
      if (!peer || Date.now() - peer.lastSeen > PEER_TTL_MS) continue;
      const ok = await sendOverWs(peer, rowToMessage(row));
      if (ok) markDeliveredStmt.run(Date.now(), row.id);
    }
  };

  const sendMessage = async (staff, { toStaffId, toName, text }) => {
    if (!staff?.staffId) throw new Error('staff_required');
    const clean = String(text ?? '').trim().slice(0, MAX_TEXT);
    if (!clean) throw new Error('text_required');
    const recipient = String(toStaffId ?? '').trim();
    if (!recipient) throw new Error('recipient_required');
    setIdentity(staff);
    const message = {
      id: randomUUID(),
      fromStaffId: self.staffId,
      fromName: self.staffName,
      fromRole: self.role,
      toStaffId: recipient,
      toName: String(toName ?? recipient),
      text: clean,
      createdAt: Date.now(),
      readAt: null,
      deliveredAt: null,
    };
    storeMessage(message, null);
    const peer = peers.get(recipient);
    let delivered = false;
    if (peer && Date.now() - peer.lastSeen <= PEER_TTL_MS) {
      delivered = await sendOverWs(peer, message);
    }
    if (delivered) {
      markDeliveredStmt.run(Date.now(), message.id);
      message.deliveredAt = Date.now();
    }
    return message;
  };

  const contacts = (selfStaffId) => {
    const now = Date.now();
    const list = [];
    for (const [staffId, peer] of peers) {
      if (staffId === selfStaffId) continue;
      if (now - peer.lastSeen > PEER_TTL_MS) continue;
      list.push({
        staffId: peer.staffId,
        staffName: peer.staffName,
        role: peer.role,
        avatar: peer.avatar ?? null,
        address: peer.address,
        wsPort: peer.wsPort,
        lastSeen: peer.lastSeen,
      });
    }
    return list.sort((a, b) => a.staffName.localeCompare(b.staffName));
  };

  const history = (selfStaffId, withStaffId) =>
    selectHistory.all(selfStaffId, withStaffId, withStaffId, selfStaffId).map(rowToMessage);

  const unread = (selfStaffId) =>
    selectUnread.all(selfStaffId).map((row) => ({
      staffId: row.staffId,
      count: Number(row.count) || 0,
    }));

  const markRead = (selfStaffId, fromStaffId) => {
    markReadStmt.run(Date.now(), selfStaffId, fromStaffId);
  };

  const cleanup = () => {
    try {
      const before = db.prepare('SELECT COUNT(*) AS c FROM ChatMessages').get()?.c ?? 0;
      cleanupStmt.run(Date.now() - RETENTION_MS);
      const after = db.prepare('SELECT COUNT(*) AS c FROM ChatMessages').get()?.c ?? 0;
      const deleted = Math.max(0, Number(before) - Number(after));
      logger.log(`[chat] cleanup: deleted ${deleted} messages older than 7 days`);
    } catch (error) {
      logger.warn(`[chat] cleanup gagal: ${error?.message ?? error}`);
    }
  };

  const startUdp = () => {
    try {
      udpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      udpSocket.on('error', (error) => {
        logger.warn(`[chat] UDP discovery tidak tersedia: ${error.message}`);
      });
      udpSocket.on('message', (buffer, rinfo) => {
        try {
          const data = JSON.parse(buffer.toString('utf8'));
          if (!data?.staffId || !data?.wsPort) return;
          if (self && data.staffId === self.staffId) return;
          peers.set(String(data.staffId), {
            staffId: String(data.staffId),
            staffName: String(data.staffName ?? data.staffId),
            role: roleLabel(data.role),
            avatar: data.avatar ?? null,
            wsPort: Number(data.wsPort) || 0,
            address: rinfo.address,
            lastSeen: Date.now(),
            appVersion: String(data.appVersion ?? ''),
          });
        } catch {
          // Paket bukan JSON chat; abaikan.
        }
      });
      udpSocket.bind(DISCOVERY_PORT, '0.0.0.0', () => {
        try {
          udpSocket.setBroadcast(true);
        } catch {
          // abaikan
        }
        broadcastPresence();
      });
    } catch (error) {
      logger.warn(`[chat] gagal memulai UDP discovery: ${error.message}`);
    }
  };

  const startWs = (attempt = 0) =>
    new Promise((resolve) => {
      const port = WS_BASE_PORT + attempt;
      const server = new WebSocketServer({ host: '0.0.0.0', port });
      server.once('listening', () => {
        wsServer = server;
        wsPort = port;
        resolve(true);
      });
      server.once('error', (error) => {
        try {
          server.close();
        } catch {
          // abaikan
        }
        if (error.code === 'EADDRINUSE' && attempt < 20) {
          void startWs(attempt + 1).then(resolve);
          return;
        }
        logger.warn(`[chat] WebSocket server gagal: ${error.message}`);
        resolve(false);
      });
      server.on('connection', (socket) => {
        socket.on('message', (raw) => {
          try {
            const payload = JSON.parse(String(raw));
            if (payload?.type === 'message' && payload.message?.id) {
              const incoming = {
                id: String(payload.message.id),
                fromStaffId: String(payload.message.fromStaffId ?? ''),
                fromName: String(payload.message.fromName ?? ''),
                fromRole: payload.message.fromRole ?? null,
                toStaffId: String(payload.message.toStaffId ?? ''),
                toName: String(payload.message.toName ?? ''),
                text: String(payload.message.text ?? '').slice(0, MAX_TEXT),
                createdAt: Number(payload.message.createdAt) || Date.now(),
                readAt: null,
                deliveredAt: Date.now(),
              };
              if (!incoming.fromStaffId || !incoming.toStaffId) return;
              storeMessage(incoming, Date.now());
              try {
                socket.send(JSON.stringify({ type: 'ack', id: incoming.id }));
              } catch {
                // abaikan
              }
            }
          } catch {
            // abaikan payload rusak
          }
        });
      });
    });

  const start = async () => {
    cleanup();
    await startWs();
    startUdp();
    broadcastTimer = setInterval(() => {
      broadcastPresence();
      if (self) void deliverPending(self.staffId);
    }, BROADCAST_MS);
    sweepTimer = setInterval(() => {
      const now = Date.now();
      for (const [staffId, peer] of peers) {
        if (now - peer.lastSeen > PEER_TTL_MS) peers.delete(staffId);
      }
      if (self) void deliverPending(self.staffId);
    }, 3_000);
    cleanupTimer = setInterval(cleanup, CLEANUP_MS);
    logger.log(`[chat] LAN chat aktif · UDP ${DISCOVERY_PORT} · WS ${wsPort}`);
    return { udpPort: DISCOVERY_PORT, wsPort };
  };

  const stop = () => {
    clearInterval(broadcastTimer);
    clearInterval(sweepTimer);
    clearInterval(cleanupTimer);
    try {
      udpSocket?.close();
    } catch {
      // abaikan
    }
    for (const socket of clientSockets) {
      try {
        socket.close();
      } catch {
        // abaikan
      }
    }
    clientSockets.clear();
    try {
      wsServer?.close();
    } catch {
      // abaikan
    }
  };

  return {
    start,
    stop,
    setIdentity,
    sendMessage,
    contacts,
    history,
    unread,
    markRead,
    cleanup,
    getPorts: () => ({ udpPort: DISCOVERY_PORT, wsPort }),
  };
}
