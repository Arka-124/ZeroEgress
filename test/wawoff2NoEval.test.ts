import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { WAWOFF2_BINDING, patchWawoff2Binding } from '../vite-plugins/wawoff2NoEval.ts';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SAMPLE_TTF = path.join(ROOT, 'node_modules', 'pdfjs-dist', 'standard_fonts', 'LiberationSans-Bold.ttf');

interface Wawoff2Module {
  onRuntimeInitialized?: () => void;
  compress?: (input: Uint8Array) => Uint8Array | false;
  decompress?: (input: Uint8Array) => Uint8Array | false;
}

/**
 * Runs a patched binding the way the browser bundle does: a page global (window), no Node
 * `process`, a CommonJS wrapper, and string code generation disabled exactly as a CSP
 * without 'unsafe-eval' disables it (eval and new Function throw EvalError).
 */
async function loadLikeTheBrowser(
  name: 'compress' | 'decompress'
): Promise<{ em: Wawoff2Module; bytes: (data: Uint8Array) => Uint8Array }> {
  const source = fs.readFileSync(path.join(ROOT, 'node_modules', 'wawoff2', 'build', `${name}_binding.js`), 'utf8');
  const sandbox: Record<string, unknown> = { console, fetch, atob, TextDecoder, setTimeout, clearTimeout };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox, { codeGeneration: { strings: false, wasm: true } });
  const wrapper = vm.runInContext(`(function (exports, module) {\n${patchWawoff2Binding(source)}\n})`, context) as (
    exports: object,
    module: { exports: object }
  ) => void;

  const cjsModule = { exports: {} };
  wrapper(cjsModule.exports, cjsModule);
  const em = cjsModule.exports as Wawoff2Module;

  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`wawoff2 ${name} runtime never initialised`)), 15000);
    em.onRuntimeInitialized = () => {
      clearTimeout(timer);
      resolve();
    };
  });
  // embind checks `instanceof Uint8Array`, so inputs must come from the sandbox's realm
  // (in the browser there is only one realm).
  const SandboxUint8Array = vm.runInContext('Uint8Array', context) as Uint8ArrayConstructor;
  return { em, bytes: (data) => new SandboxUint8Array(data) };
}

const magic = (bytes: Uint8Array) => Buffer.from(bytes.slice(0, 4)).toString('latin1');

test('wawoff2 WOFF2 engine under a no-eval CSP', async (t) => {
  await t.test('the sandbox blocks string code generation like the CSP does', () => {
    const context = vm.createContext({}, { codeGeneration: { strings: false, wasm: true } });
    assert.throws(() => vm.runInContext('new Function("return 1")()', context), /EvalError/);
  });

  await t.test('compresses a TrueType font to WOFF2 and back', async () => {
    const ttf = new Uint8Array(fs.readFileSync(SAMPLE_TTF));

    const compressor = await loadLikeTheBrowser('compress');
    assert.equal(typeof compressor.em.compress, 'function', 'binding must export Module in the browser');
    const woff2 = compressor.em.compress?.(compressor.bytes(ttf));
    assert.ok(woff2, 'compress returned false');
    assert.equal(magic(woff2), 'wOF2');
    assert.ok(woff2.length < ttf.length);

    const decompressor = await loadLikeTheBrowser('decompress');
    const roundTrip = decompressor.em.decompress?.(decompressor.bytes(woff2));
    assert.ok(roundTrip, 'decompress returned false');
    assert.deepEqual([...roundTrip.slice(0, 4)], [0, 1, 0, 0]);
  });

  await t.test('targets both bindings and fails loudly on unrecognised code', () => {
    assert.ok(WAWOFF2_BINDING.test('/app/node_modules/wawoff2/build/compress_binding.js'));
    assert.ok(WAWOFF2_BINDING.test('C:\\app\\node_modules\\wawoff2\\build\\decompress_binding.js'));
    assert.equal(WAWOFF2_BINDING.test('/app/node_modules/wawoff2/compress.js'), false);
    assert.throws(() => patchWawoff2Binding('var Module = {};'), /update vite-plugins/);
  });
});
