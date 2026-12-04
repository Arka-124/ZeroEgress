/**
 * ZeroEgress Network Traffic & Egress Auditor
 * Monitors network activity in real-time across fetch, XMLHttpRequest,
 * Worker/SharedWorker, WebSocket, and navigator.sendBeacon to prove
 * that zero sensitive file data is transmitted to any external server.
 */

export interface NetworkAuditReport {
  isOnline: boolean;
  externalEgressCount: number;
  externalBytesSent: number;
  localFetchCount: number;
  isAirGapped: boolean;
  lastCheckedAt: number;
}

type AuditListener = (report: NetworkAuditReport) => void;

function estimatePayloadSize(body: unknown): number {
  if (!body) return 0;
  if (typeof body === 'string') {
    return typeof TextEncoder !== 'undefined' ? new TextEncoder().encode(body).byteLength : body.length;
  }
  if (typeof Blob !== 'undefined' && body instanceof Blob) return body.size;
  if (body instanceof ArrayBuffer) return body.byteLength;
  if (ArrayBuffer.isView(body)) return body.byteLength;
  if (typeof URLSearchParams !== 'undefined' && body instanceof URLSearchParams) {
    return body.toString().length;
  }
  if (typeof FormData !== 'undefined' && body instanceof FormData) {
    let total = 0;
    body.forEach((value) => {
      if (typeof value === 'string') total += value.length;
      else if (typeof Blob !== 'undefined' && value instanceof Blob) total += value.size;
    });
    return total;
  }
  return 0;
}

export function isLocalUrl(rawUrl: string, baseHref?: string): boolean {
  if (!rawUrl) return true;
  if (rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) return true;

  const base = baseHref || (typeof window !== 'undefined' ? window.location.href : 'http://localhost');
  try {
    const parsed = new URL(rawUrl, base);
    if (parsed.protocol === 'blob:' || parsed.protocol === 'data:') return true;

    const baseUrl = new URL(base);
    if (parsed.protocol === 'ws:' || parsed.protocol === 'wss:') {
      return parsed.host === baseUrl.host;
    }
    return parsed.origin === baseUrl.origin;
  } catch {
    return false;
  }
}

class NetworkAuditor {
  private externalEgressCount = 0;
  private externalBytesSent = 0;
  private localFetchCount = 0;
  private listeners = new Set<AuditListener>();
  private isInitialized = false;

  constructor() {
    if (typeof window !== 'undefined') {
      this.init();
    }
  }

  private recordRequest(url: string, body?: unknown): boolean {
    const local = isLocalUrl(url);
    if (local) {
      this.localFetchCount++;
    } else {
      this.externalEgressCount++;
      this.externalBytesSent += estimatePayloadSize(body);
    }
    this.notify();
    return local;
  }

  private init(): void {
    if (this.isInitialized) return;
    this.isInitialized = true;

    window.addEventListener('online', () => this.notify());
    window.addEventListener('offline', () => this.notify());

    const record = this.recordRequest.bind(this);
    const addExternalBytes = (bytes: number) => {
      this.externalBytesSent += bytes;
      this.notify();
    };

    // 1. Intercept fetch()
    if (typeof window.fetch === 'function') {
      const originalFetch = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const input = args[0];
        const url =
          typeof input === 'string'
            ? input
            : input instanceof URL
              ? input.toString()
              : (input as Request).url;
        record(url, args[1]?.body);
        return originalFetch(...args);
      };
    }

    // 2. Intercept XMLHttpRequest
    if (typeof XMLHttpRequest !== 'undefined') {
      const xhrUrls = new WeakMap<XMLHttpRequest, string>();
      const originalOpen = XMLHttpRequest.prototype.open;
      const originalSend = XMLHttpRequest.prototype.send;

      XMLHttpRequest.prototype.open = function (
        method: string,
        url: string | URL,
        asyncFlag?: boolean,
        username?: string | null,
        password?: string | null
      ) {
        xhrUrls.set(this, typeof url === 'string' ? url : url.toString());
        return originalOpen.call(this, method, url, asyncFlag ?? true, username ?? null, password ?? null);
      };

      XMLHttpRequest.prototype.send = function (body?: Document | XMLHttpRequestBodyInit | null) {
        const url = xhrUrls.get(this) || '';
        record(url, body);
        return originalSend.call(this, body);
      };
    }

    // 3. Intercept Worker & SharedWorker instantiation
    if (typeof window.Worker === 'function') {
      const OriginalWorker = window.Worker;
      const WrappedWorker = function (
        this: Worker,
        scriptURL: string | URL,
        options?: WorkerOptions
      ) {
        const url = typeof scriptURL === 'string' ? scriptURL : scriptURL.toString();
        record(url);
        return new OriginalWorker(scriptURL, options);
      } as unknown as typeof Worker;
      WrappedWorker.prototype = OriginalWorker.prototype;
      window.Worker = WrappedWorker;
    }

    if (typeof window.SharedWorker === 'function') {
      const OriginalSharedWorker = window.SharedWorker;
      const WrappedSharedWorker = function (
        this: SharedWorker,
        scriptURL: string | URL,
        options?: string | WorkerOptions
      ) {
        const url = typeof scriptURL === 'string' ? scriptURL : scriptURL.toString();
        record(url);
        return new OriginalSharedWorker(scriptURL, options);
      } as unknown as typeof SharedWorker;
      WrappedSharedWorker.prototype = OriginalSharedWorker.prototype;
      window.SharedWorker = WrappedSharedWorker;
    }

    // 4. Intercept WebSocket connections & outgoing frames
    if (typeof window.WebSocket === 'function') {
      const OriginalWebSocket = window.WebSocket;
      const WrappedWebSocket = function (
        this: WebSocket,
        url: string | URL,
        protocols?: string | string[]
      ) {
        const urlStr = typeof url === 'string' ? url : url.toString();
        const local = record(urlStr);
        const ws = protocols !== undefined
          ? new OriginalWebSocket(url, protocols)
          : new OriginalWebSocket(url);

        if (!local) {
          const originalWsSend = ws.send.bind(ws);
          ws.send = (data: string | ArrayBufferLike | Blob | ArrayBufferView) => {
            addExternalBytes(estimatePayloadSize(data));
            return originalWsSend(data as Parameters<WebSocket['send']>[0]);
          };
        }
        return ws;
      } as unknown as typeof WebSocket;
      WrappedWebSocket.prototype = OriginalWebSocket.prototype;
      Object.assign(WrappedWebSocket, {
        CONNECTING: OriginalWebSocket.CONNECTING,
        OPEN: OriginalWebSocket.OPEN,
        CLOSING: OriginalWebSocket.CLOSING,
        CLOSED: OriginalWebSocket.CLOSED,
      });
      window.WebSocket = WrappedWebSocket;
    }

    // 5. Intercept navigator.sendBeacon
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      const originalSendBeacon = navigator.sendBeacon.bind(navigator);
      navigator.sendBeacon = (url: string | URL, data?: BodyInit | null) => {
        const urlStr = typeof url === 'string' ? url : url.toString();
        this.recordRequest(urlStr, data);
        return originalSendBeacon(url, data);
      };
    }
  }

  public getReport(): NetworkAuditReport {
    const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true;
    return {
      isOnline,
      externalEgressCount: this.externalEgressCount,
      externalBytesSent: this.externalBytesSent,
      localFetchCount: this.localFetchCount,
      isAirGapped: this.externalEgressCount === 0 && this.externalBytesSent === 0,
      lastCheckedAt: Date.now(),
    };
  }

  public subscribe(listener: AuditListener): () => void {
    this.listeners.add(listener);
    listener(this.getReport());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const report = this.getReport();
    this.listeners.forEach((cb) => {
      try {
        cb(report);
      } catch {
        // Ignore subscriber error
      }
    });
  }
}

export const networkAuditor = new NetworkAuditor();
