import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomManager } from './src/engine/roomManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'src', 'public');
const ENGINE_DIR = path.join(__dirname, 'src', 'engine');

const DOMAIN_ERRORS = new Set([
  'ROOM_NOT_FOUND',
  'UNAUTHORIZED',
  'HOST_ONLY',
  'ROOM_FULL',
  'GAME_ALREADY_STARTED',
  'NEED_3_TO_6_PLAYERS',
  'NOT_YOUR_TURN',
  'NOT_ROUND_END',
  'GAME_NOT_STARTED',
]);

export function createSkullModule(options = {}) {
  const basePath = (options.basePath || '/games/skull').replace(/\/+$/, '');
  const roomManager = new RoomManager({ basePath });
  const router = express.Router();

  router.use(express.json({ limit: '64kb' }));

  router.get('/health', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ status: 'ok', game: 'skull', multiplayer: true, activeRooms: roomManager.rooms.size });
  });

  router.get('/api/rooms', (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(roomManager.listPublicRooms());
  });

  router.post('/api/rooms', (req, res, next) => {
    try {
      const body = req.body || {};
      const { room, member, reconnected } = roomManager.createOrJoinRoom(
        body.roomId,
        body.name,
        body.token,
      );
      res.set('Cache-Control', 'no-store');
      res.json({
        roomId: room.roomId,
        playerId: member.id,
        token: member.token,
        reconnected,
        state: roomManager.buildPayloadForViewer(room, member.id),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/rooms/:roomId/state', (req, res, next) => {
    try {
      const roomId = req.params.roomId;
      const token = String(req.query.token || '');
      const since = Number(req.query.since || 0);
      const { room, member } = roomManager.authenticate(roomId, token);
      res.set('Cache-Control', 'no-store');
      if (since > 0 && room.version === since) {
        res.json({ unchanged: true, version: room.version });
        return;
      }
      res.json({
        unchanged: false,
        version: room.version,
        state: roomManager.buildPayloadForViewer(room, member.id),
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/api/rooms/:roomId/events', (req, res, next) => {
    try {
      const roomId = req.params.roomId;
      const token = String(req.query.token || '');
      roomManager.authenticate(roomId, token);

      req.socket?.setNoDelay?.(true);
      res.status(200);
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, no-transform');
      res.setHeader('X-Accel-Buffering', 'no');
      if (typeof res.flushHeaders === 'function') res.flushHeaders();

      // 2 KB padding comment helps flush reverse-proxy buffers (e.g. Cloudflare Tunnel)
      res.write(`retry: 1500\n:${' '.repeat(2048)}\n\n`);

      const unsubscribe = roomManager.subscribe(roomId, token, (payload) => {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      });

      const keepalive = setInterval(() => {
        try {
          res.write(': ping\n\n');
        } catch {
          clearInterval(keepalive);
        }
      }, 12000);

      req.on('close', () => {
        clearInterval(keepalive);
        unsubscribe();
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/api/rooms/:roomId/:subRoute', (req, res, next) => {
    try {
      const roomId = req.params.roomId;
      const subRoute = req.params.subRoute;
      const body = req.body || {};
      const token = body.token || '';

      switch (subRoute) {
        case 'add-bot':
          roomManager.addBot(roomId, token, body.personality || null);
          break;
        case 'remove-member':
          roomManager.removeMember(roomId, token, body.targetMemberId);
          break;
        case 'start':
          roomManager.startGame(roomId, token);
          break;
        case 'action':
          roomManager.performAction(roomId, token, body.move || {});
          break;
        case 'rematch':
          roomManager.rematch(roomId, token);
          break;
        case 'lobby':
          roomManager.returnToLobby(roomId, token);
          break;
        default:
          res.status(404).json({ error: 'NOT_FOUND' });
          return;
      }

      let state = null;
      try {
        const { room, member } = roomManager.authenticate(roomId, token);
        state = roomManager.buildPayloadForViewer(room, member.id);
      } catch {
        // Player may have removed themselves from the room
      }

      res.set('Cache-Control', 'no-store');
      res.json(state ? { ok: true, state } : { ok: true });
    } catch (err) {
      next(err);
    }
  });

  router.use('/engine', express.static(ENGINE_DIR, { maxAge: 0 }));
  router.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: '7d' }));
  router.use(
    express.static(PUBLIC_DIR, {
      setHeaders: (res, filePath) => {
        if (!/\.(jpg|jpeg|png|webp|svg|ico)$/i.test(filePath)) {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }),
  );

  router.use((err, _req, res, _next) => {
    if (err && DOMAIN_ERRORS.has(err.message)) {
      res.status(400).json({ error: err.message });
      return;
    }
    console.error('Skull router error:', err);
    res.status(500).json({ error: err?.message || 'INTERNAL_ERROR' });
  });

  return {
    router,
    roomManager,
    listHubRooms: () => roomManager.listPublicRooms(),
    closeRoom: (roomId) => roomManager.closeRoom(roomId),
  };
}
