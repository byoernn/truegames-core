// GameRoom: ein Durable Object pro Partie. Name = Partie-Code.
// Nutzt die WebSocket-Hibernation: Verbindungen bleiben offen, das Objekt darf schlafen.
import { DurableObject } from 'cloudflare:workers';
import { RoomLogic } from './room-logic.js';
import { sqliteStore } from './sqlite-store.js';
import { sha256 } from '../shared/protocol.js';
import { verify } from '../shared/crypto.js';

/** Liefert die Klasse GameRoom für ein Plugin: `export class GameRoom extends createGameRoom(plugin) {}` */
export function createGameRoom(plugin, { limits } = {}) {
  return class GameRoom extends DurableObject {
    constructor(ctx, env) {
      super(ctx, env);
      this.logic = new RoomLogic({
        plugin,
        store: sqliteStore(ctx.storage.sql),
        now: () => Date.now(),
        hash: sha256,
        setAlarm: (at) => (at == null ? ctx.storage.deleteAlarm() : ctx.storage.setAlarm(at)),
        limits,
        verifyToken: async (token) => (env.SESSION_SECRET ? (await verify(env.SESSION_SECRET, 'session', token))?.pid ?? null : null),
        directory: env.GATE ? { link: (pid, code, seats) => gate(env).link(pid, code, seats), unlink: (code, pid) => gate(env).unlink(code, pid) } : null,
      });
      this.nextId = 0;
      // ping beantwortet die Laufzeit selbst, ohne das Objekt zu wecken.
      ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('{"t":"ping"}', '{"t":"pong"}'));
    }

    #sockets() {
      return this.ctx.getWebSockets().map((ws) => wrap(ws));
    }

    async fetch(request) {
      const url = new URL(request.url);
      const code = request.headers.get('x-room-code') || '';
      if (request.headers.get('Upgrade') === 'websocket') {
        await this.logic.load();
        if (!this.logic.exists) return new Response('not_found', { status: 404 });
        const pair = new WebSocketPair();
        this.ctx.acceptWebSocket(pair[1]);
        pair[1].serializeAttachment({ id: this.nextId++, seats: [], hello: false });
        return new Response(null, { status: 101, webSocket: pair[0] });
      }
      if (request.method === 'POST' && url.pathname.endsWith('/create')) {
        try {
          const body = await request.json();
          const out = await this.logic.create({ ...body, code });
          return Response.json(out);
        } catch (e) {
          if (typeof e?.code === 'string' && e.code) return Response.json({ error: e.code }, { status: 400 });
          // Programmierfehler oder Speicher: Ursache nur ins Protokoll
          console.error('room_error', e?.stack || e);
          return Response.json({ error: 'server_error' }, { status: 500 });
        }
      }
      if (request.method === 'GET') {
        await this.logic.load();
        const p = this.logic.preview();
        return p ? Response.json(p) : Response.json({ error: 'not_found' }, { status: 404 });
      }
      return new Response('method_not_allowed', { status: 405 });
    }

    async webSocketMessage(ws, message) {
      const raw = typeof message === 'string' ? message : '';
      try {
        await this.logic.onMessage(wrap(ws), raw, this.#sockets());
      } catch (e) {
        console.error('room_error', e?.stack || e);
        wrap(ws).sendText(JSON.stringify({ t: 'error', code: 'server_error' }));
      }
    }

    async webSocketClose(ws, code) {
      try { ws.close(code === 1005 ? 1000 : code, 'bye'); } catch { /* schon zu */ }
      this.logic.onClose(this.#sockets().filter((s) => s.ws !== ws));
    }

    async webSocketError(ws) {
      this.logic.onClose(this.#sockets().filter((s) => s.ws !== ws));
    }

    async alarm() {
      await this.logic.onAlarm(this.#sockets());
    }
  };
}

const gate = (env) => env.GATE.get(env.GATE.idFromName('gate'));

// Ein Attachment pro Socket im Speicher; nach dem Aufwachen aus dem Attachment gelesen.
const cache = new WeakMap();
function wrap(ws) {
  return {
    ws,
    get attachment() {
      if (!cache.has(ws)) cache.set(ws, ws.deserializeAttachment() || { seats: [] });
      return cache.get(ws);
    },
    save(att) { cache.set(ws, att); ws.serializeAttachment(att); },
    sendText(text) { try { ws.send(text); } catch { /* geschlossen */ } },
    close(code, reason) { try { ws.close(code, reason); } catch { /* geschlossen */ } },
  };
}
