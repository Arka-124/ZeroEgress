import type { SevenZipModule } from '7z-wasm';

/**
 * 7-Zip (24.09, WebAssembly) for formats beyond ZIP/TAR: extracts 7z, RAR/RAR5, ISO, CAB,
 * XZ, BZip2, GZip, LZH, ARJ, CPIO, RPM, DEB, WIM, DMG, VHD and more, and creates 7z, ZIP,
 * TAR, GZip, BZip2, XZ and WIM, with AES-256 passwords for 7z and ZIP.
 * A fresh instance runs each job, so no file from one job is visible to the next.
 */

export const SEVEN_ZIP_READ = [
  '7z', 'zip', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'tbz', 'tbz2', 'xz', 'txz', 'lzma', 'z', 'zst', 'iso', 'cab', 'arj', 'lzh',
  'lha', 'cpio', 'rpm', 'deb', 'wim', 'dmg', 'vhd', 'vhdx', 'vmdk', 'udf', 'chm', 'msi', 'xar', 'apk', 'jar', 'squashfs',
] as const;

export const SEVEN_ZIP_WRITE = ['7z', 'zip', 'tar', 'tar.gz', 'tar.bz2', 'tar.xz', 'gz', 'bz2', 'xz', 'wim'] as const;
export type SevenZipWriteFormat = (typeof SEVEN_ZIP_WRITE)[number];

export interface ArchiveFile {
  path: string;
  data: Uint8Array;
}

export interface CreateOptions {
  /** 0 (store) to 9 (ultra). */
  level?: number;
  password?: string;
  /** 7z only: also encrypt file names (default true when a password is set). */
  encryptNames?: boolean;
}

async function loadModule(output: string[]): Promise<SevenZipModule> {
  const { default: SevenZip } = await import('7z-wasm');
  const opts: Record<string, unknown> = {
    print: (line: string) => output.push(line),
    printErr: (line: string) => output.push(line),
    // No interactive prompts: an empty stdin answers any question with EOF.
    stdin: () => null,
  };
  if (typeof window !== 'undefined') {
    const { default: wasmUrl } = await import('7z-wasm/7zz.wasm?url');
    opts.locateFile = () => wasmUrl;
  }
  return SevenZip(opts as never);
}

function run(mod: SevenZipModule, args: string[], output: string[]): void {
  let code = 0;
  // Under Node, Emscripten's exit handler writes the job's status to process.exitCode;
  // a failed archive must not change the host's exit status, so it is restored afterwards.
  const host = (globalThis as { process?: { exitCode?: number | string } }).process;
  const hostExitCode = host?.exitCode;
  try {
    const result = mod.callMain(args) as unknown;
    if (typeof result === 'number') code = result;
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (typeof status === 'number') code = status;
    else if (err instanceof Error) throw err;
    // 7-Zip reports some failures by throwing a native exception (a bare number).
    else code = -1;
  } finally {
    if (host) host.exitCode = hostExitCode;
  }
  const text = output.join('\n');
  if (code !== 0 || /\nERROR:|^ERROR:|Wrong password|Can not open the file as archive|Data Error/im.test(text)) {
    if (/Wrong password|Data Error in encrypted/i.test(text)) throw new Error('The password is wrong, or the archive is damaged.');
    if (/Can ?not open the file as|Is not archive/i.test(text)) throw new Error('This file is not an archive 7-Zip can open, or it is damaged.');
    if (/Unexpected end of archive|Headers Error/i.test(text)) throw new Error('The archive is incomplete or damaged.');
    const line = text.split('\n').find((l) => /ERROR/i.test(l)) ?? `7-Zip stopped with code ${code}.`;
    throw new Error(line.replace(/^ERROR:\s*/i, '').trim() || '7-Zip could not finish.');
  }
}

function writeFile(mod: SevenZipModule, path: string, data: Uint8Array) {
  const parts = path.split('/').filter(Boolean);
  let dir = '';
  for (const part of parts.slice(0, -1)) {
    dir += `/${part}`;
    try {
      mod.FS.mkdir(dir);
    } catch {
      /* exists */
    }
  }
  const stream = mod.FS.open(path, 'w+');
  mod.FS.write(stream, data, 0, data.length);
  mod.FS.close(stream);
}

function readTree(mod: SevenZipModule, root: string): ArchiveFile[] {
  const out: ArchiveFile[] = [];
  const walk = (dir: string) => {
    for (const name of mod.FS.readdir(dir) as string[]) {
      if (name === '.' || name === '..') continue;
      const full = `${dir}/${name}`;
      const stat = mod.FS.stat(full);
      if (mod.FS.isDir(stat.mode)) walk(full);
      else out.push({ path: full.slice(root.length + 1), data: mod.FS.readFile(full) as Uint8Array });
    }
  };
  walk(root);
  return out;
}

function inputName(fileName: string, ext: string): string {
  const base = fileName.split(/[\\/]/).pop()?.replace(/[^\w.\- ]+/g, '_').replace(/^\.+/, '') ?? '';
  return base && base.toLowerCase().endsWith(`.${ext}`) ? base : `archive.${ext}`;
}

/** POSIX tar files carry "ustar" at offset 257. */
function isTar(data: Uint8Array): boolean {
  return data.length > 262 && String.fromCharCode(...data.subarray(257, 262)) === 'ustar';
}

/** Keeps archive member names inside the output folder (no absolute paths or `..`). */
function safePath(path: string): string {
  const clean = path
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
    .join('/');
  if (!clean) throw new Error(`Invalid file name in archive: ${path}`);
  return clean;
}

export async function sevenZipExtract(data: Uint8Array, fileName: string, password?: string): Promise<ArchiveFile[]> {
  const output: string[] = [];
  const mod = await loadModule(output);
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? 'bin';
  // Keep the real name: .bz2/.xz/.gz streams without a stored name are named after it.
  const input = `/in/${inputName(fileName, ext)}`;
  writeFile(mod, input, data);
  mod.FS.mkdir('/out');
  try {
    run(mod, ['x', input, '-o/out', '-y', `-p${password ?? ''}`, '-bd', '-bb0'], output);
  } catch (err) {
    if (!password && /password is wrong/.test((err as Error).message)) {
      throw new Error('This archive is password-protected. Enter its password to open it.');
    }
    throw err;
  }
  const files = readTree(mod, '/out');
  // A compressed tarball (.tar.gz, .tgz, .tar.xz…) unpacks to a tar first; open that too.
  if (files.length === 1 && ext !== 'tar' && isTar(files[0].data)) {
    return sevenZipExtract(files[0].data, 'inner.tar', password);
  }
  return files;
}

/** Lists names and sizes without extracting. */
export async function sevenZipList(data: Uint8Array, fileName: string, password?: string): Promise<{ path: string; size: number; encrypted: boolean }[]> {
  const output: string[] = [];
  const mod = await loadModule(output);
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? 'bin';
  const input = `/in/archive.${ext}`;
  writeFile(mod, input, data);
  run(mod, ['l', '-slt', input, `-p${password ?? ''}`, '-bd'], output);
  const entries: { path: string; size: number; encrypted: boolean }[] = [];
  let current: Record<string, string> = {};
  const flush = () => {
    const isFolder = current.Folder === '+' || /^D/.test(current.Attributes ?? '');
    if (current.Path && !isFolder && current.Path !== input) {
      entries.push({ path: current.Path, size: Number(current.Size ?? 0), encrypted: current.Encrypted === '+' });
    }
    current = {};
  };
  let started = false;
  for (const line of output) {
    if (line.startsWith('----------')) {
      started = true;
      continue;
    }
    if (!started) continue;
    if (!line.trim()) {
      flush();
      continue;
    }
    const eq = line.indexOf(' = ');
    if (eq > 0) current[line.slice(0, eq)] = line.slice(eq + 3);
  }
  flush();
  return entries;
}

export async function sevenZipCreate(files: ArchiveFile[], format: SevenZipWriteFormat, opts: CreateOptions = {}): Promise<Uint8Array> {
  if (!files.length) throw new Error('Add at least one file.');
  const level = Math.max(0, Math.min(9, Math.round(opts.level ?? 5)));
  const output: string[] = [];
  const mod = await loadModule(output);

  const single = ['gz', 'bz2', 'xz'].includes(format);
  const tarred = format.startsWith('tar.');
  if (single && files.length > 1) throw new Error(`.${format} holds a single file. Choose .tar.${format} to pack several files.`);
  if (opts.password && !['7z', 'zip'].includes(format)) throw new Error('Passwords are available for 7z and ZIP archives only.');

  mod.FS.mkdir('/src');
  const names = files.map((f) => {
    const path = safePath(f.path);
    writeFile(mod, `/src/${path}`, f.data);
    return path;
  });
  mod.FS.chdir('/src');

  const typeFlag: Record<string, string> = { '7z': '7z', zip: 'zip', tar: 'tar', gz: 'gzip', bz2: 'bzip2', xz: 'xz', wim: 'wim' };
  const common = ['-bd', '-y'];
  const top = [...new Set(names.map((n) => n.split('/')[0]))];

  if (tarred) {
    const inner = format.split('.')[1] as 'gz' | 'bz2' | 'xz';
    run(mod, ['a', '-ttar', '/work.tar', ...top, ...common], output);
    output.length = 0;
    run(mod, ['a', `-t${typeFlag[inner]}`, `-mx=${level}`, `/out.${format}`, '/work.tar', ...common], output);
    return mod.FS.readFile(`/out.${format}`) as Uint8Array;
  }

  // Single-file compressors take the file itself; containers take the top-level entries.
  const args = ['a', `-t${typeFlag[format]}`, `/out.${format}`, ...(single ? names : top), ...common];
  if (format !== 'tar' && format !== 'wim') args.push(`-mx=${level}`);
  if (opts.password) {
    args.push(`-p${opts.password}`);
    if (format === 'zip') args.push('-mem=AES256');
    if (format === '7z' && (opts.encryptNames ?? true)) args.push('-mhe=on');
  }
  run(mod, args, output);
  return mod.FS.readFile(`/out.${format}`) as Uint8Array;
}
