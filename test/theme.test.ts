import { describe, it } from 'node:test';
import assert from 'node:assert';

describe('ZeroEgress Theme Switching Mechanics', () => {
  // public/theme-init.js runs before the app paints, so it decides the first frame's theme.
  const runThemeInit = async (stored: Record<string, string>) => {
    const fs = await import('node:fs/promises');
    const vm = await import('node:vm');
    const code = await fs.readFile(new URL('../public/theme-init.js', import.meta.url), 'utf-8');
    const classes = new Set<string>(['dark']);
    let themeColor = '';
    const document = {
      documentElement: {
        classList: { toggle: (c: string, on: boolean) => (on ? classes.add(c) : classes.delete(c)) },
      },
      querySelector: () => ({ setAttribute: (_: string, v: string) => (themeColor = v) }),
    };
    const localStorage = { getItem: (k: string) => stored[k] ?? null };
    vm.runInNewContext(code, { document, localStorage });
    return { dark: classes.has('dark'), themeColor };
  };

  it('opens in day mode by default, as the Portal does', async () => {
    assert.deepStrictEqual(await runThemeInit({}), { dark: false, themeColor: '#efe9dc' });
  });

  it('ignores the pre-5.0 key, which was saved on every start rather than chosen', async () => {
    assert.strictEqual((await runThemeInit({ 'zeroegress-theme': 'dark' })).dark, false);
  });

  it('keeps night shift once the user has chosen it', async () => {
    assert.deepStrictEqual(await runThemeInit({ 'zeroegress-theme-choice': 'dark' }), { dark: true, themeColor: '#0d0b14' });
  });

  it('verifies light and dark hex color variables defined in index.css', async () => {
    const fs = await import('node:fs/promises');
    const cssPath = new URL('../src/index.css', import.meta.url);
    const cssContent = await fs.readFile(cssPath, 'utf-8');

    // Assert that light-mode :root defines clean paper and ink palette (the Portal look)
    assert.ok(cssContent.includes(':root {'));
    assert.ok(cssContent.includes('--color-zinc-950: #efe9dc;'));
    assert.ok(cssContent.includes('--color-zinc-900: #fbfaf6;'));
    assert.ok(cssContent.includes('--color-zinc-800: #e2d9c6;'));
    assert.ok(cssContent.includes('--color-zinc-100: #111111;'));

    // Assert that dark-mode html.dark defines the night-shift palette
    assert.ok(cssContent.includes('html.dark {'));
    assert.ok(cssContent.includes('--color-zinc-950: #0d0b14;'));
    assert.ok(cssContent.includes('--color-zinc-900: #16131f;'));
    assert.ok(cssContent.includes('--color-zinc-800: #241f33;'));
    assert.ok(cssContent.includes('--color-zinc-100: #e9e4ff;'));
  });
});
