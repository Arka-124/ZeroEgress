import { describe, it } from 'node:test';
import assert from 'node:assert';
import { groupRequests, mimeForName } from '../src/engine/launchFiles.ts';

describe('Files opened from the right-click menu', () => {
  it('joins one right-click on several files into one batch per action', () => {
    const one = (action: string, path: string) => ({ action, files: [{ path }] });
    const grouped = groupRequests([one('open', 'C:\\a.pdf'), one('open', 'C:\\b.pdf'), one('open', 'C:\\a.pdf'), one('convert', 'C:\\c.png')]);
    assert.deepStrictEqual(
      grouped.map((g) => [g.action, g.files.map((f) => f.path)]),
      [
        ['open', ['C:\\a.pdf', 'C:\\b.pdf']],
        ['convert', ['C:\\c.png']],
      ]
    );
  });

  it('gives opened files the type a browser would', () => {
    assert.strictEqual(mimeForName('Report.PDF'), 'application/pdf');
    assert.strictEqual(mimeForName('photo.jpeg'), 'image/jpeg');
    assert.strictEqual(mimeForName('notes'), '');
    assert.strictEqual(mimeForName('archive.unknownext'), '');
  });
});
