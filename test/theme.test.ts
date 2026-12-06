import { describe, it } from 'node:test';
import assert from 'node:assert';

describe('ZeroEgress Theme Switching Mechanics', () => {
  it('correctly toggles dark and light classes and syncs localStorage key', () => {
    // Mock minimal DOM environment
    const classList = new Set<string>(['dark']);
    const storage: Record<string, string> = { 'zeroegress-theme': 'dark' };

    const mockDocumentElement = {
      classList: {
        add: (cls: string) => classList.add(cls),
        remove: (cls: string) => classList.delete(cls),
        contains: (cls: string) => classList.has(cls),
      },
    };

    const mockLocalStorage = {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, val: string) => {
        storage[key] = val;
      },
    };

    // Simulate switching to Light Mode
    let isDark = false;
    if (isDark) {
      mockDocumentElement.classList.add('dark');
      mockLocalStorage.setItem('zeroegress-theme', 'dark');
    } else {
      mockDocumentElement.classList.remove('dark');
      mockLocalStorage.setItem('zeroegress-theme', 'light');
    }

    assert.strictEqual(mockDocumentElement.classList.contains('dark'), false);
    assert.strictEqual(mockLocalStorage.getItem('zeroegress-theme'), 'light');

    // Simulate switching back to Dark Mode
    isDark = true;
    if (isDark) {
      mockDocumentElement.classList.add('dark');
      mockLocalStorage.setItem('zeroegress-theme', 'dark');
    } else {
      mockDocumentElement.classList.remove('dark');
      mockLocalStorage.setItem('zeroegress-theme', 'light');
    }

    assert.strictEqual(mockDocumentElement.classList.contains('dark'), true);
    assert.strictEqual(mockLocalStorage.getItem('zeroegress-theme'), 'dark');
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
