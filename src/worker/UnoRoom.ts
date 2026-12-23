import { DurableObject } from "cloudflare:workers";
import { BaseClient, InvalidActionError, ServerSnapshot } from "redux-mc/server";
import { Action } from "redux-mc/util";

import { ROOM_RETENTION_MS, UnoServer } from "../server/UnoServer";
import * as Uno from "../spec";
import type { Env } from "./index";

const FORMAT = 2;
const SNAPSHOT = "room";
const TIMER_RETRY_MS = 30000;
const booleanRules = Object.entries(Uno.L1.initialState().rules)
  .filter(([, value]) => typeof value === "boolean")
  .map(([name]) => name);

interface Saved {
  format: number;
  server: ServerSnapshot<Uno.Spec>;
}

interface Attachment {
  id: string;
  /** The build it completed its handshake with. */
  build?: string;
}

class RoomSocket extends BaseClient<Uno.Spec> {
  public readonly isHuman = true;

  public constructor(
    store: UnoServer,
    private readonly socket: WebSocket,
    private readonly attachment: Attachment
  ) {
    super(store, attachment.id, attachment.build !== undefined);
  }

  public receive(message: string | ArrayBuffer) {
    if (typeof message !== "string") throw new InvalidActionError("Expected text");
    this.dispatch(JSON.parse(message));
  }

  public override doSend(action: Action) {
    if (this.socket.readyState !== WebSocket.OPEN) return;
    try {
      this.socket.send(JSON.stringify(action));
      if (this.isReady && this.attachment.build === undefined) {
        this.attachment.build = Uno.version;
        this.socket.serializeAttachment(this.attachment);
      }
    } catch {
      console.error("Room socket send failed");
      this.socket.close(1011, "Send failed");
    }
  }

  public override close() {
    if (this.socket.readyState === WebSocket.OPEN) this.socket.close(1000);
  }
}

export class UnoRoom extends DurableObject<Env> {
  private store?: UnoServer;
  private sockets = new Map<WebSocket, RoomSocket>();
  private scheduledAlarm: number | null = null;
  private expired = false;
  private readonly retentionMs: number;

  public constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.retentionMs = env.ROOM_RETENTION_MS === undefined ? ROOM_RETENTION_MS : Number(env.ROOM_RETENTION_MS);
    if (!Number.isSafeInteger(this.retentionMs) || this.retentionMs <= 0) {
      throw new Error("Invalid room retention duration");
    }
    void ctx.blockConcurrencyWhile(async () => {
      const saved = ctx.storage.kv.get<Saved>(SNAPSHOT);
      if (!saved) return;
      if (saved.format !== FORMAT) {
        console.error("Discarding an incompatible room snapshot");
        for (const socket of ctx.getWebSockets()) socket.close(1012, "Room state format changed");
        await ctx.storage.deleteAll();
        return;
      }
      this.scheduledAlarm = await ctx.storage.getAlarm();
      this.restore(saved.server);
    });
  }

  public inUse() {
    return this.store !== undefined;
  }

  public override async fetch(request: Request) {
    const id = request.headers.get("X-Player-ID");
    if (!id || !/^[0-9a-f]{32}$/.test(id)) {
      console.error("Invalid internal room upgrade");
      return new Response("Invalid room upgrade", { status: 400 });
    }
    const store = (this.store ??= this.createStore());
    const { 0: client, 1: server } = new WebSocketPair();
    const attachment: Attachment = { id };
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment(attachment);
    store.addClient(this.attachSocket(store, server, attachment));
    return new Response(null, { status: 101, webSocket: client });
  }

  public override webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    const client = this.sockets.get(socket);
    if (!client) return;
    try {
      client.receive(message);
    } catch (error) {
      // Either way the action changed nothing, and the client gets the room's state again when it reconnects.
      const invalid = error instanceof InvalidActionError || error instanceof SyntaxError;
      console.error(invalid ? "Invalid room socket message" : "Room action failed");
      if (invalid) socket.close(1008, "Invalid message");
      else socket.close(1011, "Action failed");
      this.disconnect(socket);
    }
  }

  public override webSocketClose(socket: WebSocket, code: number) {
    if (socket.readyState === WebSocket.CLOSING) socket.close(code === 1005 || code === 1006 ? 1000 : code);
    this.disconnect(socket);
  }

  public override webSocketError(socket: WebSocket) {
    console.error("Room socket error");
    this.disconnect(socket);
  }

  public override async alarm() {
    this.scheduledAlarm = null;
    const store = this.store;
    if (!store) return;
    let failed = false;
    try {
      store.runTimers();
    } catch {
      failed = true;
      console.error("Room timer failed");
    }
    if (this.expired) {
      this.expired = false;
      this.store = undefined;
      this.scheduledAlarm = null;
      store.dispose();
      await this.ctx.storage.deleteAll();
    } else {
      const next = store.nextTimer();
      const now = Date.now();
      // One that is still due couldn't be saved. Trying again at once would keep the room awake.
      this.setAlarm(failed && next !== null && next <= now ? now + TIMER_RETRY_MS : next);
    }
  }

  private createStore(snapshot?: ServerSnapshot<Uno.Spec>) {
    const store: UnoServer = new UnoServer("", {
      snapshot,
      sync: false,
      externalTimers: true,
      retentionMs: this.retentionMs,
      onCommit: (server) => {
        this.ctx.storage.kv.put<Saved>(SNAPSHOT, { format: FORMAT, server });
        this.setAlarm(store.nextTimer());
      },
      onError: () => console.error("Room AI turn failed"),
      onExpired: () => {
        this.expired = true;
      },
      onGameFinished: ({ duration, turnCount }, { players, rules }) => {
        const roster = Object.values(players);
        const ai = roster.filter((player) => player.isAI).length;
        const enabled = booleanRules.filter((name) => rules[name as keyof Uno.L1.Rules] === true);
        try {
          this.env.GAMES.writeDataPoint({
            indexes: ["game_finished"],
            doubles: [roster.length - ai, ai, duration, turnCount],
            blobs: [enabled.join(",")]
          });
        } catch {
          console.error("Game analytics write failed");
        }
      }
    });
    return store;
  }

  private restore(snapshot: ServerSnapshot<Uno.Spec>) {
    const store = (this.store = this.createStore(snapshot));
    const connected = new Set(snapshot.clients.map(({ id }) => id));
    const clients: RoomSocket[] = [];
    for (const socket of this.ctx.getWebSockets()) {
      if (socket.readyState !== WebSocket.OPEN) continue;
      const data: Attachment | null = socket.deserializeAttachment();
      if (!data || !connected.has(data.id) || (data.build !== undefined && data.build !== Uno.version)) {
        socket.close(1012, "Reconnect to room");
        continue;
      }
      clients.push(this.attachSocket(store, socket, data));
    }
    store.resume(clients);
  }

  private attachSocket(store: UnoServer, socket: WebSocket, attachment: Attachment) {
    const client = new RoomSocket(store, socket, attachment);
    this.sockets.set(socket, client);
    return client;
  }

  private disconnect(socket: WebSocket) {
    const client = this.sockets.get(socket);
    if (!client || !this.store) return;
    this.sockets.delete(socket);
    this.store.removeClient(client);
  }

  private setAlarm(at: number | null) {
    if (at === this.scheduledAlarm) return;
    this.scheduledAlarm = at;
    const { storage } = this.ctx;
    const write = at === null ? storage.deleteAlarm() : storage.setAlarm(at);
    void write.catch(() => this.ctx.abort("Room alarm write failed"));
  }
}
