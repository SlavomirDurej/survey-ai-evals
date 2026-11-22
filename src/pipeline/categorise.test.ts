import assert from 'node:assert/strict';
import { test } from 'node:test';
import { postProcess, renderTaxonomy } from './categorise.ts';

const valid = new Set(['A.1', 'A.2', 'B.1']);

test('post-processing keeps valid confident codes, max 3 per segment, one segment per code', () => {
  const raw = JSON.stringify({ segments: [
    { text: 'x', categories: [{ category_number: 'A.1', confidence: 0.7 }, { category_number: 'Z.9', confidence: 0.99 }, { category_number: 'B.1', confidence: 0.5 }] },
    { text: 'y', categories: [{ category_number: 'A.1', confidence: 0.9 }, { category_number: 'A.2', confidence: 0.8 }] },
  ] });
  const r = postProcess(raw, valid);
  assert.equal(r.parsed, true);
  assert.deepEqual(r.categories, [{ code: 'A.1', confidence: 0.9, segment: 2 }, { code: 'A.2', confidence: 0.8, segment: 2 }]);
});

test('post-processing caps each segment at 3 before de-duplicating', () => {
  const cats = ['A.1', 'A.2', 'B.1', 'C.1'].map((c, i) => ({ category_number: c, confidence: 0.9 - i * 0.05 }));
  const r = postProcess({ segments: [{ text: 'x', categories: cats }] }, new Set(['A.1', 'A.2', 'B.1', 'C.1']));
  assert.deepEqual(r.categories.map(c => c.code), ['A.1', 'A.2', 'B.1']);
});

test('answers wrapped in prose are still parsed; garbage is not', () => {
  assert.equal(postProcess('Here you go:\n{"segments": []}\nThanks', valid).parsed, true);
  assert.equal(postProcess('no json here', valid).parsed, false);
});

test('taxonomy rendering matches the production format', () => {
  const t = renderTaxonomy([
    { number: 3, sorting: 'B.1', name: 'Info', indicator: 'Patient information', indicator_order: 2 },
    { number: 2, sorting: 'A.2', name: 'Second', indicator: 'Patient centricity', indicator_order: 1 },
    { number: 1, sorting: 'A.1', name: 'First', indicator: 'Patient centricity', indicator_order: 1 },
  ]);
  assert.equal(t, 'A. PATIENT CENTRICITY\n   A.1 First\n   A.2 Second\n\nB. PATIENT INFORMATION\n   B.1 Info');
});
