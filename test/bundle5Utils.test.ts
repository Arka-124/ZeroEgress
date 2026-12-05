import { describe, it } from 'node:test';
import assert from 'node:assert';
import { encodeRecipe, readRecipeFromHash, recipeLink } from '../src/engine/workflow/recipeLink.ts';
import { createHistory, pushHistory, undoHistory, redoHistory, jumpHistory, currentValue } from '../src/utils/history.ts';
import { applyNaming, DEFAULT_NAMING, isDefaultNaming } from '../src/utils/naming.ts';

describe('Recipe links', () => {
  const recipe = {
    id: 'x',
    name: 'Share “safely” ✓',
    steps: [
      { step: 'pdf.compress', params: { preset: 'max' } },
      { step: 'pdf.protect', params: { password: 'hunter2' } },
    ],
  };

  it('round-trips through the URL fragment without the password', () => {
    const link = recipeLink(recipe, 'https://zero-egress.vercel.app/?a=1#old');
    assert.ok(link.startsWith('https://zero-egress.vercel.app/?a=1#recipe='));
    assert.ok(!link.includes('hunter2') && !/[+/=]/.test(link.split('#recipe=')[1]));
    const back = readRecipeFromHash(`#recipe=${encodeRecipe(recipe)}`)!;
    assert.strictEqual(back.name, recipe.name);
    assert.deepStrictEqual(back.steps.map((s) => s.step), ['pdf.compress', 'pdf.protect']);
    assert.strictEqual(back.steps[0].params.preset, 'max');
    assert.strictEqual(back.steps[1].params.password, '');
  });

  it('ignores other fragments and rejects damaged ones', () => {
    assert.strictEqual(readRecipeFromHash('#tool=pdf'), null);
    assert.throws(() => readRecipeFromHash('#recipe=bm90LWpzb24'));
  });
});

describe('Undo timeline', () => {
  it('undoes, redoes and drops the redo branch on a new change', () => {
    let h = createHistory([1]);
    h = pushHistory(h, [1, 2], 'add 2');
    h = pushHistory(h, [1, 2, 3], 'add 3');
    h = undoHistory(h);
    assert.deepStrictEqual(currentValue(h), [1, 2]);
    h = redoHistory(h);
    assert.deepStrictEqual(currentValue(h), [1, 2, 3]);
    h = jumpHistory(h, 0);
    h = pushHistory(h, [9], 'replace');
    assert.deepStrictEqual(h.entries.map((e) => e.label), ['Start', 'replace']);
    assert.deepStrictEqual(currentValue(undoHistory(undoHistory(h))), [1]);
  });

  it('keeps at most the limit', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 10; i++) h = pushHistory(h, i, `+${i}`, 4);
    assert.deepStrictEqual(h.entries.map((e) => e.value), [7, 8, 9, 10]);
    assert.strictEqual(h.index, 3);
  });
});

describe('Naming rules', () => {
  const now = new Date(2026, 11, 5, 9, 7);
  it('leaves names alone by default', () => {
    assert.strictEqual(applyNaming('Report Final.pdf', DEFAULT_NAMING, { n: 1, now }), 'Report Final.pdf');
    assert.ok(isDefaultNaming(DEFAULT_NAMING));
  });
  it('fills tokens and applies tidy-up rules', () => {
    const rules = { template: '{date}_{name} ({n})', lowercase: true, dashes: true, plain: true };
    assert.strictEqual(applyNaming('Résumé Final_v2.PDF', rules, { n: 3, now }), '2026-12-05-resume-final-v2-3.pdf');
    assert.strictEqual(applyNaming('a.png', { ...DEFAULT_NAMING, template: 'scan-{time}' }, { n: 1, now }), 'scan-09-07.png');
    assert.strictEqual(applyNaming('a.png', { ...DEFAULT_NAMING, template: '../{name}' }, { n: 1, now }), '-a.png');
    assert.strictEqual(applyNaming('x.txt', { ...DEFAULT_NAMING, template: '{name}.{ext}' }, { n: 1, now }), 'x.txt');
  });
});
