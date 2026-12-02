// Error analysis, step 2: tallies the hand-coded disagreement sample (codes.json next to review.json), then checks
// the strongest patterns mechanically across the whole split, so the claims do not rest only on the read sample.
// Also scores one deployable what-if suggested by the reading: drop an "(Overview)" category when the model also
// gave a specific category from the same indicator.
// Usage: npm run error-analysis -- --run <name> --sample <dir> [--split dev] [--promptfoo <results.json>] [--public <md>]
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { dataDir } from '../lib/config.ts';
import { readJson, writeJson, writeSheet } from '../lib/io.ts';
import type { Category, GoldItem, OutputRow } from '../lib/types.ts';
import { pairedBootstrap } from '../metrics/bootstrap.ts';
import { rounded, score, type Item } from '../metrics/multilabel.ts';
import { postProcess } from '../pipeline/categorise.ts';

const { values: a } = parseArgs({ options: {
  run: { type: 'string' }, sample: { type: 'string' }, split: { type: 'string', default: 'dev' },
  promptfoo: { type: 'string' }, public: { type: 'string' },
} });
if (!a.run || !a.sample) throw new Error('need --run <name> --sample <dir>');
const runDir = path.join(dataDir(), 'runs', a.run), eaDir = path.join(runDir, 'error-analysis');
const sampleDir = path.isAbsolute(a.sample) ? a.sample : path.join(dataDir(), a.sample);
const catList = readJson<Category[]>(path.join(sampleDir, 'categories.json'));
const cats = new Map(catList.map(c => [c.number, c]));
const isOverview = (n: number) => cats.get(n)!.sorting.endsWith('.1');
const indOf = (n: number) => cats.get(n)!.sorting[0];
const gold = new Map(readJson<GoldItem[]>(path.join(sampleDir, 'gold.json')).map(g => [g.id, g]));
const rows = readJson<{ rows: OutputRow[] }>(path.join(runDir, 'outputs.json')).rows.filter(r => gold.get(r.row_order)?.split === a.split);
const review = readJson<any[]>(path.join(eaDir, 'review.json'));
const coded = readJson<{ verdicts: Record<string, string>; codes: Record<string, string>; items: Record<string, { verdict: string; codes: string[]; note: string }> }>(path.join(eaDir, 'codes.json'));
const overview = readJson<any>(path.join(eaDir, 'overview.json'));

// --- 1. tallies from the read sample
const n = review.length;
const missing = review.filter(r => !coded.items[r.id]);
if (missing.length) throw new Error(`uncoded items: ${missing.map(r => r.id).join(', ')}`);
const tally = (keys: string[]) => Object.fromEntries(keys.map(k => [k, 0]));
const verdicts = tally(Object.keys(coded.verdicts)), codes = tally(Object.keys(coded.codes));
const codeByVerdict: Record<string, Record<string, number>> = {};
for (const r of review) {
  const c = coded.items[r.id];
  verdicts[c.verdict]++;
  for (const k of c.codes) { codes[k]++; (codeByVerdict[k] ??= tally(Object.keys(coded.verdicts)))[c.verdict]++; }
}
writeSheet(path.join(eaDir, 'review.xlsx'), review.map(r => ({ ...r, verdict: coded.items[r.id].verdict, failure_codes: coded.items[r.id].codes.join(', '), note: coded.items[r.id].note })), 'review');

// --- 2. pattern checks over the whole split
const predOf = (r: OutputRow) => [...new Set(r.segments.flatMap(s => s.categories.map(c => c.n)))];
const words = (s: string | null) => (s ?? '').trim().split(/\s+/).filter(Boolean).length;
const all = rows.map(r => ({ id: r.row_order, pred: predOf(r), gold: gold.get(r.row_order)!.human_categories, w: words(r.translation), text: r.translation ?? '' }));
const share = (xs: number[]) => xs.length ? xs.filter(isOverview).length / xs.length : 0;
// an Overview label sitting next to a specific label of the same indicator
const redundant = (xs: number[]) => xs.filter(x => isOverview(x) && xs.some(y => y !== x && !isOverview(y) && indOf(y) === indOf(x)));
const aiLabels = all.flatMap(i => i.pred), huLabels = all.flatMap(i => i.gold);
const fp = all.flatMap(i => i.pred.filter(x => !i.gold.includes(x)));
const overviewCheck = {
  ai_label_share_overview: share(aiLabels), human_label_share_overview: share(huLabels),
  share_of_wrong_ai_labels_that_are_overview: share(fp),
  quotes_with_redundant_overview_ai: all.filter(i => redundant(i.pred).length).length,
  quotes_with_redundant_overview_human: all.filter(i => redundant(i.gold).length).length,
};
const c5 = catList.find(c => c.sorting === 'C.5')!.number;
const shortageRe = /shortage|out of stock|unavailab|supply|stock-?out/i;
const shortage = all.filter(i => shortageRe.test(i.text));
const shortageCheck = {
  quotes_mentioning_shortage_or_supply: shortage.length,
  of_which_human_c5: shortage.filter(i => i.gold.includes(c5)).length,
  of_which_ai_c5: shortage.filter(i => i.pred.includes(c5)).length,
  human_c5_quotes_in_split: all.filter(i => i.gold.includes(c5)).length,
  ai_c5_quotes_in_split: all.filter(i => i.pred.includes(c5)).length,
};
const med = (xs: number[]) => { const s = [...xs].sort((p, q) => p - q); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const empty = all.filter(i => !i.pred.length);
const emptyCheck = { quotes_with_no_ai_labels: empty.length, median_words_empty: med(empty.map(i => i.w)), median_words_others: med(all.filter(i => i.pred.length).map(i => i.w)) };
const bands: [string, number, number][] = [['1-5 words', 1, 5], ['6-20', 6, 20], ['21-60', 21, 60], ['61+', 61, Infinity]];
const mean = (xs: number[]) => xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0;
const lengthCheck = bands.map(([band, lo, hi]) => {
  const xs = all.filter(i => i.w >= lo && i.w <= hi);
  return { band, quotes: xs.length, human_labels_per_quote: mean(xs.map(i => i.gold.length)), ai_labels_per_quote: mean(xs.map(i => i.pred.length)),
    micro_f1: score(xs.map(i => ({ id: i.id, gold: i.gold, pred: i.pred }))).micro.f1 };
});

// --- 3. what-if: drop redundant Overview labels (deployable: uses only the model's own output)
const base: Item<number>[] = all.map(i => ({ id: i.id, gold: i.gold, pred: i.pred }));
const dropped: Item<number>[] = all.map(i => { const r = new Set(redundant(i.pred)); return { id: i.id, gold: i.gold, pred: i.pred.filter(x => !r.has(x)) }; });
const mf1 = (items: Item<number>[], idx: number[]) => score(idx.map(k => items[k])).micro.f1;
const bs = pairedBootstrap(base.length, idx => [mf1(base, idx), mf1(dropped, idx)], 2000, 1);
const sb = score(base), sd = score(dropped);
const whatIf = { rule: 'drop an Overview label when the model also gave a specific label of the same indicator',
  labels_removed: base.reduce((s, x, k) => s + x.pred.length - dropped[k].pred.length, 0),
  baseline: { p: sb.micro.precision, r: sb.micro.recall, f1: sb.micro.f1 }, after: { p: sd.micro.precision, r: sd.micro.recall, f1: sd.micro.f1 },
  diff_f1: bs.diff, ci95: [bs.lo, bs.hi] };

// --- 4. optional: did the question help short answers more? (from the promptfoo question experiment)
let questionByLength: any = null;
if (a.promptfoo) {
  const valid = new Set(catList.map(c => c.sorting)), numberOf = new Map(catList.map(c => [c.sorting, c.number]));
  const res = readJson<any>(a.promptfoo).results.results as any[];
  const wById = new Map(all.map(i => [i.id, i.w]));
  const by = (label: string, lo: number, hi: number) => res.filter(x => x.prompt?.label === label && (wById.get(Number(x.vars.id)) ?? 0) >= lo && (wById.get(Number(x.vars.id)) ?? 0) <= hi)
    .map(x => ({ id: Number(x.vars.id), gold: gold.get(Number(x.vars.id))!.human_categories, pred: postProcess(x.response?.output, valid).categories.map(c => numberOf.get(c.code)!) }));
  questionByLength = [['1-5 words', 1, 5], ['6+ words', 6, Infinity]].map(([band, lo, hi]) => {
    const b = by('baseline', lo as number, hi as number), q = by('with-question', lo as number, hi as number);
    return { band, quotes: new Set(b.map(x => x.id)).size, calls_per_prompt: b.length, baseline_f1: score(b).micro.f1, with_question_f1: score(q).micro.f1 };
  });
}

const report = { run: a.run, split: a.split, overview, read_sample: n, verdicts, codes, code_by_verdict: codeByVerdict,
  checks: { overview: overviewCheck, shortage: shortageCheck, empty: emptyCheck, by_length: lengthCheck, question_by_length: questionByLength }, what_if: whatIf };
writeJson(path.join(eaDir, 'tally.json'), rounded(report));
console.log(JSON.stringify(rounded(report), null, 1));

if (a.public) {
  const pct = (x: number, d = n) => `${Math.round((100 * x) / d)}%`, f = (x: number) => x.toFixed(3), sg = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(3);
  const vRows = Object.entries(verdicts).map(([k, v]) => `| ${k.replace(/_/g, ' ')} | ${v} | ${pct(v)} | ${coded.verdicts[k]} |`).join('\n');
  const cRows = Object.entries(codes).sort((p, q) => q[1] - p[1]).map(([k, v]) => `| ${k} | ${v} | ${pct(v)} | ${coded.codes[k]} |`).join('\n');
  const lRows = lengthCheck.map(l => `| ${l.band} | ${l.quotes} | ${l.human_labels_per_quote.toFixed(2)} | ${l.ai_labels_per_quote.toFixed(2)} | ${f(l.micro_f1)} |`).join('\n');
  fs.mkdirSync(path.dirname(a.public), { recursive: true });
  fs.writeFileSync(a.public, `# Error analysis: ${a.run}, ${a.split} split

${overview.disagreements} of ${overview.quotes} ${a.split} quotes have an AI category set different from the analysts'. Shapes: ${Object.entries(overview.shape).map(([k, v]) => `${k} ${v}`).join(', ')}.
A seeded random sample of ${n} of them was read and coded (first pass by an LLM, see Note 6). Aggregates only.

## Verdicts on the read sample

| Verdict | Quotes | Share | Meaning |
|---|---|---|---|
${vRows}

## Failure codes (a quote can have more than one)

| Code | Quotes | Share | Meaning |
|---|---|---|---|
${cRows}

## Checks across all ${all.length} ${a.split} quotes

- Overview categories: ${pct(overviewCheck.ai_label_share_overview, 1)} of AI labels against ${pct(overviewCheck.human_label_share_overview, 1)} of human labels. ${pct(overviewCheck.share_of_wrong_ai_labels_that_are_overview, 1)} of wrong AI labels are Overview categories. An Overview next to a specific category of the same indicator: ${overviewCheck.quotes_with_redundant_overview_ai} quotes for the AI, ${overviewCheck.quotes_with_redundant_overview_human} for the analysts.
- Shortages: ${shortageCheck.quotes_mentioning_shortage_or_supply} quotes mention a shortage or supply; analysts gave C.5 to ${shortageCheck.of_which_human_c5} of them, the AI to ${shortageCheck.of_which_ai_c5}.
- No AI labels: ${emptyCheck.quotes_with_no_ai_labels} quotes, median length ${emptyCheck.median_words_empty} words against ${emptyCheck.median_words_others} for the rest.

| Answer length | Quotes | Human labels/quote | AI labels/quote | Micro F1 |
|---|---|---|---|---|
${lRows}
${questionByLength ? `
Question experiment (Note 5) split by length, both repeats pooled:

| Answer length | Quotes | Production prompt F1 | With question F1 |
|---|---|---|---|
${questionByLength.map((q: any) => `| ${q.band} | ${q.quotes} | ${f(q.baseline_f1)} | ${f(q.with_question_f1)} |`).join('\n')}
` : ''}
## What-if: ${whatIf.rule}

${whatIf.labels_removed} labels removed. Micro P ${f(whatIf.baseline.p)} to ${f(whatIf.after.p)}, R ${f(whatIf.baseline.r)} to ${f(whatIf.after.r)}, F1 ${f(whatIf.baseline.f1)} to ${f(whatIf.after.f1)}: ${sg(whatIf.diff_f1)} [${sg(whatIf.ci95[0])}, ${sg(whatIf.ci95[1])}] (paired bootstrap, 2,000 resamples). Found and tested on the same split, so it needs confirming on fresh data.
`);
  console.log('public ->', a.public);
}
