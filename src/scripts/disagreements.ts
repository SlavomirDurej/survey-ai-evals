// Error analysis, step 1: classify every quote where the pipeline and the analysts disagree by the shape of the
// disagreement, then draw a seeded random sample of them for reading. Writes a private review file (JSON + XLSX)
// with everything a reader needs per quote and empty columns for the failure codes.
//
// Shapes (category level): extra = all human labels found plus more; missed = only some human labels, nothing
// else; partial = some right, some wrong; disjoint = no overlap; empty = no AI labels.
// Usage: npm run disagreements -- --run <name> --sample <dir> [--split dev] [--n 60] [--seed 1]
import path from 'node:path';
import { parseArgs } from 'node:util';
import { dataDir } from '../lib/config.ts';
import { readJson, writeJson, writeSheet } from '../lib/io.ts';
import { makeRng } from '../lib/rng.ts';
import type { Category, GoldItem, OutputRow } from '../lib/types.ts';

const { values: a } = parseArgs({ options: {
  run: { type: 'string' }, sample: { type: 'string' }, split: { type: 'string', default: 'dev' },
  n: { type: 'string', default: '60' }, seed: { type: 'string', default: '1' },
} });
if (!a.run || !a.sample) throw new Error('need --run <name> --sample <dir>');
const runDir = path.join(dataDir(), 'runs', a.run);
const sampleDir = path.isAbsolute(a.sample) ? a.sample : path.join(dataDir(), a.sample);
const cats = new Map(readJson<Category[]>(path.join(sampleDir, 'categories.json')).map(c => [c.number, c]));
const gold = new Map(readJson<GoldItem[]>(path.join(sampleDir, 'gold.json')).map(g => [g.id, g]));
const q = readJson<{ question_text: Record<string, string> | null; quotes: { id: number; real_questions: string[] }[] }>(path.join(sampleDir, 'questions.json'));
const realQ = new Map(q.quotes.map(x => [x.id, x.real_questions]));
const rows = readJson<{ rows: OutputRow[] }>(path.join(runDir, 'outputs.json')).rows
  .filter(r => gold.get(r.row_order)?.split === a.split).sort((x, y) => x.row_order - y.row_order);

const code = (n: number) => cats.get(n)!.sorting;
const label = (n: number) => `${code(n)} ${cats.get(n)!.name}`;
const ind = (ns: number[]) => new Set(ns.map(n => cats.get(n)!.sorting[0]));

const items = rows.map(r => {
  const g = gold.get(r.row_order)!;
  const conf = new Map<number, number>();
  for (const s of r.segments) for (const c of s.categories) conf.set(c.n, Math.max(conf.get(c.n) ?? 0, c.conf ?? 0));
  const pred = [...conf.keys()], hum = g.human_categories;
  const tp = pred.filter(n => hum.includes(n)), fp = pred.filter(n => !hum.includes(n)), fn = hum.filter(n => !pred.includes(n));
  const shape = !fp.length && !fn.length ? 'match' : !pred.length ? 'empty' : !tp.length ? 'disjoint'
    : !fn.length ? 'extra' : !fp.length ? 'missed' : 'partial';
  const pi = ind(pred), hi = ind(hum);
  const indicator = [...hi].every(x => pi.has(x)) && [...pi].every(x => hi.has(x)) ? 'same' : [...hi].some(x => pi.has(x)) ? 'overlap' : 'none';
  return { r, g, conf, pred, hum, tp, fp, fn, shape, indicator };
});

const count = (xs: string[]) => Object.fromEntries([...new Set(xs)].sort().map(k => [k, xs.filter(x => x === k).length]));
const dis = items.filter(i => i.shape !== 'match');
const overview = {
  run: a.run, split: a.split, quotes: items.length, disagreements: dis.length,
  shape: count(dis.map(i => i.shape)),
  indicator_agreement_among_disagreements: count(dis.map(i => i.indicator)),
  wrong_labels_fp: dis.reduce((s, i) => s + i.fp.length, 0), missed_labels_fn: dis.reduce((s, i) => s + i.fn.length, 0),
};

const pick = makeRng(Number(a.seed)).shuffle(dis).slice(0, Number(a.n)).sort((x, y) => x.g.id - y.g.id);
const qtext = (c: string) => (q.question_text?.[c] ?? c).trim();
const review = pick.map(i => ({
  id: i.g.id, language: i.g.language, shape: i.shape, indicator: i.indicator,
  question: (realQ.get(i.g.id) ?? []).map(qtext).join('; ') || '(unknown)',
  original: i.g.quote_original, ai_translation: i.r.translation ?? '', human_translation: i.g.human_translation ?? '',
  segments: i.r.segments.map(s => `[${s.order}] ${s.text} => ${s.categories.map(c => `${code(c.n)} ${(c.conf ?? 0).toFixed(2)}`).join(', ') || 'none'}`).join('\n'),
  ai: i.pred.map(n => `${label(n)} (${i.conf.get(n)!.toFixed(2)})`).join('\n'),
  human: i.hum.map(label).join('\n'),
  correct: i.tp.map(code).join(', '), wrong: i.fp.map(code).join(', '), missed: i.fn.map(code).join(', '),
  failure_codes: '', note: '', reviewer_agrees: '', reviewer_note: '',
}));

const out = path.join(runDir, 'error-analysis');
writeJson(path.join(out, 'overview.json'), overview);
writeJson(path.join(out, 'review.json'), review);
writeSheet(path.join(out, 'review.xlsx'), review, 'review');
console.log(JSON.stringify(overview, null, 1));
console.log(`sample of ${review.length} -> ${out}`);
console.log('sample shape', JSON.stringify(count(review.map(r => r.shape))), 'indicator', JSON.stringify(count(review.map(r => r.indicator))));
