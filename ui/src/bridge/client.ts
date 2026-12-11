/**
 * Connection to the local Archmage bridge.
 *
 * The bridge exposes the unmodified XMage session API: `session(method, ...args)` invokes the SessionImpl method of
 * the same name, so every user action reaches the engine exactly as it did from the Swing client.
 */
import type { ClientEvent } from './types';

type Target = 'session' | 'cards' | 'bridge' | 'feeds' | 'host' | 'update';
type Pending = { resolve: (value: unknown) => void; reject: (reason: Error) => void };
type Listener = (event: ClientEvent) => void;
export type SocketState = 'connecting' | 'open' | 'closed';

/** Wraps a value so the bridge hands the engine a specific Java type for `Object` parameters. */
export const javaValue = {
  uuid: (value: string) => ({ $uuid: value }),
  int: (value: number) => ({ $int: value }),
  string: (value: string) => ({ $string: value }),
  boolean: (value: boolean) => ({ $boolean: value }),
};

export class RpcError extends Error {
  readonly method: string;
  constructor(method: string, message: string) {
    super(message);
    this.method = method;
    this.name = 'RpcError';
  }
}

/** The message of anything thrown. */
export const errorMessage = (e: unknown): string => (e instanceof Error ? e.message : String(e));

class BridgeClient {
  private socket: WebSocket | null = null;
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly listeners = new Set<Listener>();
  private readonly stateListeners = new Set<(state: SocketState) => void>();
  private retryMs = 250;
  private queue: string[] = [];
  /** watched feed topics, with how many watches each; the bridge drops them with the socket, so they are re-sent */
  private readonly watched = new Map<string, number>();
  private readonly feedHandlers = new Map<string, Set<(data: unknown) => void>>();
  state: SocketState = 'closed';

  connect(): void {
    if (this.socket) return;
    const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
    const socket = new WebSocket(`${protocol}://${location.host}/ws`);
    this.socket = socket;
    this.setState('connecting');

    socket.onopen = () => {
      this.retryMs = 250;
      this.setState('open');
      for (const frame of this.queue) socket.send(frame);
      this.queue = [];
      for (const topic of this.watched.keys()) this.sendFeed('watch', topic);
    };
    socket.onmessage = (message) => this.receive(String(message.data));
    socket.onclose = () => {
      this.socket = null;
      this.setState('closed');
      for (const [, call] of this.pending) call.reject(new Error('Lost connection to the Archmage bridge'));
      this.pending.clear();
      window.setTimeout(() => this.connect(), this.retryMs);
      this.retryMs = Math.min(this.retryMs * 2, 4000);
    };
  }

  call<T = unknown>(target: Target, method: string, ...args: unknown[]): Promise<T> {
    const id = this.nextId++;
    const frame = JSON.stringify({ id, target, method, args });
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, {
        resolve: resolve as (value: unknown) => void,
        reject: (error) => reject(error),
      });
      if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(frame);
      else this.queue.push(frame);
    });
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onState(listener: (state: SocketState) => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  /**
   * Has the bridge push `topic` (Feeds.java) while the returned stop function is not called; watches of one topic
   * are counted, and the bridge is told only of the first and the last. The data arrives through {@link onFeed}.
   */
  watch(topic: string): () => void {
    const count = this.watched.get(topic) ?? 0;
    this.watched.set(topic, count + 1);
    if (count === 0) this.sendFeed('watch', topic);
    let stopped = false;
    return () => {
      if (stopped) return;
      stopped = true;
      const left = (this.watched.get(topic) ?? 1) - 1;
      if (left > 0) {
        this.watched.set(topic, left);
        return;
      }
      this.watched.delete(topic);
      this.sendFeed('unwatch', topic);
    };
  }

  /** Runs a watched topic's server query now (and its cadence from there). */
  refresh(topic: string): void {
    if (this.watched.has(topic)) this.sendFeed('refresh', topic);
  }

  /** Calls `handler` with each value pushed for `topic`; returns the stop function. */
  onFeed<T>(topic: string, handler: (data: T) => void): () => void {
    const handlers = this.feedHandlers.get(topic) ?? new Set();
    const h = handler as (data: unknown) => void;
    handlers.add(h);
    this.feedHandlers.set(topic, handlers);
    return () => {
      handlers.delete(h);
      if (!handlers.size && this.feedHandlers.get(topic) === handlers) this.feedHandlers.delete(topic);
    };
  }

  /** A feed event: hands the data to the topic's handlers. */
  deliverFeed(topic: string, data: unknown): void {
    for (const handler of this.feedHandlers.get(topic) ?? []) handler(data);
  }

  /** feed calls go out only on an open socket: a closed one has no watches, and they are all sent again on open */
  private sendFeed(method: 'watch' | 'unwatch' | 'refresh', topic: string): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.call('feeds', method, topic).catch(() => undefined);
  }

  private receive(raw: string): void {
    const frame = JSON.parse(raw) as
      { id: number; ok: boolean; result?: unknown; error?: string } | { event: string; payload: unknown };
    if ('id' in frame) {
      const call = this.pending.get(frame.id);
      if (!call) return;
      this.pending.delete(frame.id);
      if (frame.ok) call.resolve(frame.result);
      else call.reject(new RpcError(String(frame.id), frame.error ?? 'Unknown error'));
      return;
    }
    const event = { type: frame.event, payload: frame.payload } as ClientEvent;
    for (const listener of this.listeners) listener(event);
  }

  private setState(state: SocketState): void {
    this.state = state;
    for (const listener of this.stateListeners) listener(state);
  }
}

export const bridge = new BridgeClient();

/** Invokes a method of XMage's SessionImpl through the bridge. */
export const session = <T = unknown>(method: string, ...args: unknown[]) =>
  bridge.call<T>('session', method, ...args);

/** Card database and deck file services. */
export const cards = <T = unknown>(method: string, ...args: unknown[]) =>
  bridge.call<T>('cards', method, ...args);

/** Bridge-only helpers (engine defaults, deck library, screen lifecycle). */
export const bridgeApi = <T = unknown>(method: string, ...args: unknown[]) =>
  bridge.call<T>('bridge', method, ...args);

/** Hosting a server on this computer (HostService: status, start, stop). */
export const hostApi = <T = unknown>(method: string, ...args: unknown[]) =>
  bridge.call<T>('host', method, ...args);

/** the app's updater (bridge update.UpdateRpc) */
export const updateApi = <T = unknown>(method: string, ...args: unknown[]) =>
  bridge.call<T>('update', method, ...args);

/**
 * A SessionImpl call whose failure means "nothing" (null), as SessionHandler answered a MageRemoteException with an
 * empty result.
 */
export async function sessionOrNull<T>(method: string, ...args: unknown[]): Promise<T | null> {
  try {
    return await session<T>(method, ...args);
  } catch {
    return null;
  }
}
