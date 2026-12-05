/**
 * Processing receipts: a small JSON record of what was done to which files, on this device.
 *
 * It holds the SHA-256 of every input and output, the steps and their settings, timings,
 * and what the network auditor saw while the job ran. A digest over the whole record makes
 * later edits detectable, and `verifyReceipt` checks files against it, so anyone can confirm
 * that a file is exactly the one that came out of the job.
 */

export interface ReceiptFile {
  name: string;
  size: number;
  sha256: string;
}

export interface ReceiptStep {
  id: string;
  label: string;
  settings: Record<string, unknown>;
}

export interface ProcessingReceipt {
  format: 'zeroegress-receipt/1';
  tool: string;
  steps: ReceiptStep[];
  inputs: ReceiptFile[];
  outputs: ReceiptFile[];
  startedAt: string;
  finishedAt: string;
  durationMs: number;
  network: {
    /** Requests to other hosts while the job ran (expected: 0). */
    externalRequests: number;
    externalBytesSent: number;
    online: boolean;
  };
  environment: {
    app: 'ZeroEgress';
    version: string;
    platform: 'web' | 'desktop' | 'test';
    contentSecurityPolicy: boolean;
  };
  /** SHA-256 of the canonical JSON of every other field. */
  digest: string;
}

export interface NetworkSnapshot {
  externalEgressCount: number;
  externalBytesSent: number;
  isOnline: boolean;
}

const toHex = (buf: ArrayBuffer) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256Hex(data: Blob | Uint8Array | ArrayBuffer | string): Promise<string> {
  let bytes: ArrayBuffer;
  if (typeof data === 'string') bytes = new TextEncoder().encode(data).buffer as ArrayBuffer;
  else if (data instanceof Uint8Array) bytes = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer;
  else if (data instanceof ArrayBuffer) bytes = data;
  else bytes = await data.arrayBuffer();
  return toHex(await globalThis.crypto.subtle.digest('SHA-256', bytes));
}

/** JSON with object keys sorted at every level, so the same data always hashes the same. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

/** Settings are recorded without secrets. */
function redactSettings(settings: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(settings)) {
    if (/password|secret|key/i.test(k)) out[k] = v ? '(set, not recorded)' : '';
    else if (v instanceof Uint8Array || v instanceof ArrayBuffer || (typeof Blob !== 'undefined' && v instanceof Blob)) out[k] = '(binary)';
    else out[k] = v;
  }
  return out;
}

export async function describeFiles(files: { name: string; data: Blob | Uint8Array }[]): Promise<ReceiptFile[]> {
  return Promise.all(
    files.map(async (f) => ({
      name: f.name,
      size: f.data instanceof Uint8Array ? f.data.byteLength : f.data.size,
      sha256: await sha256Hex(f.data),
    }))
  );
}

function detectPlatform(): ProcessingReceipt['environment']['platform'] {
  const g = globalThis as { window?: { __TAURI_INTERNALS__?: unknown }; document?: unknown };
  if (!g.document) return 'test';
  return g.window?.__TAURI_INTERNALS__ ? 'desktop' : 'web';
}

function cspPresent(): boolean {
  const doc = (globalThis as { document?: Document }).document;
  if (!doc) return false;
  return !!doc.querySelector('meta[http-equiv="Content-Security-Policy"]') || detectPlatform() === 'desktop';
}

export async function createReceipt(input: {
  tool: string;
  steps: ReceiptStep[];
  inputs: { name: string; data: Blob | Uint8Array }[];
  outputs: { name: string; data: Blob | Uint8Array }[];
  startedAt: number;
  finishedAt?: number;
  networkBefore: NetworkSnapshot;
  networkAfter: NetworkSnapshot;
  version: string;
}): Promise<ProcessingReceipt> {
  const finishedAt = input.finishedAt ?? Date.now();
  const body: Omit<ProcessingReceipt, 'digest'> = {
    format: 'zeroegress-receipt/1',
    tool: input.tool,
    steps: input.steps.map((s) => ({ ...s, settings: redactSettings(s.settings) })),
    inputs: await describeFiles(input.inputs),
    outputs: await describeFiles(input.outputs),
    startedAt: new Date(input.startedAt).toISOString(),
    finishedAt: new Date(finishedAt).toISOString(),
    durationMs: Math.max(0, finishedAt - input.startedAt),
    network: {
      externalRequests: Math.max(0, input.networkAfter.externalEgressCount - input.networkBefore.externalEgressCount),
      externalBytesSent: Math.max(0, input.networkAfter.externalBytesSent - input.networkBefore.externalBytesSent),
      online: input.networkAfter.isOnline,
    },
    environment: { app: 'ZeroEgress', version: input.version, platform: detectPlatform(), contentSecurityPolicy: cspPresent() },
  };
  return { ...body, digest: await sha256Hex(canonicalJson(body)) };
}

export interface ReceiptVerification {
  /** The receipt has not been edited since it was issued. */
  intact: boolean;
  files: { name: string; sha256: string; match: 'input' | 'output' | 'none'; matchedName?: string }[];
}

export function parseReceipt(json: string): ProcessingReceipt {
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    throw new Error('This is not a valid receipt file (it is not JSON).');
  }
  const r = data as Partial<ProcessingReceipt>;
  if (r?.format !== 'zeroegress-receipt/1' || !Array.isArray(r.inputs) || !Array.isArray(r.outputs) || typeof r.digest !== 'string') {
    throw new Error('This is not a ZeroEgress processing receipt.');
  }
  return r as ProcessingReceipt;
}

/** Checks the receipt's own digest and matches each file by content hash. */
export async function verifyReceipt(receipt: ProcessingReceipt, files: { name: string; data: Blob | Uint8Array }[]): Promise<ReceiptVerification> {
  const { digest, ...body } = receipt;
  const intact = (await sha256Hex(canonicalJson(body))) === digest;
  const described = await describeFiles(files);
  return {
    intact,
    files: described.map((f) => {
      const input = receipt.inputs.find((i) => i.sha256 === f.sha256);
      const output = receipt.outputs.find((o) => o.sha256 === f.sha256);
      return {
        name: f.name,
        sha256: f.sha256,
        match: output ? 'output' : input ? 'input' : 'none',
        matchedName: (output ?? input)?.name,
      };
    }),
  };
}

export function receiptFileName(receipt: ProcessingReceipt): string {
  const stamp = receipt.finishedAt.replace(/[:.]/g, '-').replace(/-\d{3}Z$/, 'Z');
  return `zeroegress-receipt-${stamp}.json`;
}
