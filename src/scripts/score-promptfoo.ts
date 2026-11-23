// Scores a promptfoo results file (from evals/categorise) with the same metrics as end-to-end runs.
// For each prompt label and repeat: micro/macro F1 and more on category sets. Then:
//   - paired bootstrap between every prompt and the first one (same quotes, same repeat index)
//   - the same metrics for the end-to-end reference run on the same quotes (does the local copy reproduce it?)
//   - measured cost from promptfoo's token counts at the configured list prices
// Usage: npm run score-promptfoo -- --results <promptfoo.json> --sample <dir> --reference <run> [--model <id>] [--public <md>]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { dataDir } from '../lib/config.ts';
import { readJson, writeJson } from '../lib/io.ts';
import type { Category, GoldItem, OutputRow } from '../lib/types.ts';
import { pairedBootstrap } from '../metrics/bootstrap.ts';
import { rounded, score, type Item } from '../metrics/multilabel.ts';
import { postProcess } from '../pipeline/categorise.ts';

const { values: a } = parseArgs({ options: {
  results: { type: 'string' }, sample: { type: 'string' }, reference: { type: 'string' },
  model: { type: 'string', default: 'anthropic/claude-haiku-4.5' }, public: { type: 'string' },
} });
if (!a.results || !a.sample) throw new Error('need --results <file> --sample <dir>');
const sampleDir = path.isAbsolute(a.sample) ? a.sample : path.join(dataDir(), a.sample);
const cats = readJson<Category[]>(path.join(sampleDir, 'categories.json'));
const valid = new Set(cats.map(c => c.sorting)), numberOf = new Map(cats.map(c => [c.sorting, c.number]));
const universe = cats.map(c => c.number), letter = new Map(cats.map(c => [c.number, c.sorting[0]]));
const gold = new Map(readJson<GoldItem[]>(path.join(sampleDir, 'gold.json')).map(g => [g.id, g.human_categories]));
const prices = readJson<{ models: Record<string, [number, number]> }>(fileURLToPath(new URL('../../config/openrouter-prices.json', import.meta.url))).models;

// promptfoo saves results in completion order; restore config order so the first prompt is always the baseline
const res = (readJson<any>(a.results).results.results as any[]).sort((x, y) => x.promptIdx - y.promptIdx || x.testIdx - y.testIdx);
// group by prompt label; repeats of the same quote get index 0, 1, ...
const groups = new Map<string, Map<number, { id: number; pred: number[]; parsed: boolean; error: boolean }[]>>();
const tokens = new Map<string, { prompt: number; completion: number; calls: number }>();
for (const r of res) {
  const label = r.prompt?.label ?? 'prompt', id = Number(r.vars.id);
  const out = r.response?.output, pp = postProcess(out, valid);
  const g = groups.get(label) ?? new Map(); groups.set(label, g);
  const reps = g.get(id) ?? []; g.set(id, reps);
  reps.push({ id, pred: pp.categories.map(c => numberOf.get(c.code)!), parsed: pp.parsed, error: Boolean(r.error) || out == null });
  const t = tokens.get(label) ?? { prompt: 0, completion: 0, calls: 0 };
  t.prompt += r.response?.tokenUsage?.prompt ?? r.tokenUsage?.prompt ?? 0;
  t.completion += r.response?.tokenUsage?.completion ?? r.tokenUsage?.completion ?? 0;
  t.calls++; tokens.set(label, t);
}
const labels = [...groups.keys()];
const ids = [...groups.get(labels[0])!.keys()].sort((x, y) => x - y);
const nReps = Math.min(...labels.map(l => Math.min(...ids.map(id => groups.get(l)!.get(id)?.length ?? 0))));
const itemsFor = (label: string, rep: number): Item<number>[] => ids.map(id => ({ id, gold: gold.get(id)!, pred: groups.get(label)!.get(id)![rep].pred }));
const toInd = (it: Item<number>): Item<string> => ({ ...it, gold: [...new Set(it.gold.map(n => letter.get(n)!))], pred: [...new Set(it.pred.map(n => letter.get(n)!))] });
const summarise = (items: Item<number>[]) => {
  const s = score(items, universe), si = score(items.map(toInd));
  return { micro_p: s.micro.precision, micro_r: s.micro.recall, micro_f1: s.micro.f1, macro_f1: s.macro.f1, exact: s.exactMatch,
    jaccard: s.jaccard, labels_per_quote: s.meanPredSize, empty: s.emptyPred, indicator_micro_f1: si.micro.f1 };
};
const mf1 = (items: Item<number>[], idx: number[]) => score(idx.map(i => items[i])).micro.f1;

const rows: any[] = [];
for (const label of labels) for (let rep = 0; rep < nReps; rep++) {
  const items = itemsFor(label, rep), reps = ids.map(id => groups.get(label)!.get(id)![rep]);
  const base = itemsFor(labels[0], rep);
  const bs = label === labels[0] ? null : pairedBootstrap(ids.length, idx => [mf1(base, idx), mf1(items, idx)], 2000, 1);
  rows.push({ prompt: label, repeat: rep + 1, n: ids.length, unparsed: reps.filter(r => !r.parsed).length, errors: reps.filter(r => r.error).length,
    ...summarise(items), vs_first: bs && { diff: bs.diff, ci95: [bs.lo, bs.hi], p_better: bs.pBetter } });
}
// run-to-run noise: the same prompt twice
const noise = nReps >= 2 ? labels.map(label => {
  const x = itemsFor(label, 0), y = itemsFor(label, 1);
  const bs = pairedBootstrap(ids.length, idx => [mf1(x, idx), mf1(y, idx)], 2000, 1);
  return { prompt: label, diff_repeat2_minus_1: bs.diff, ci95: [bs.lo, bs.hi] };
}) : [];
// the headline comparison: all repeats pooled, resampling quotes so repeats of one quote stay together
const poolMetrics: Record<string, (its: Item<number>[]) => number> = {
  micro_f1: its => score(its).micro.f1,
  indicator_micro_f1: its => score(its.map(toInd)).micro.f1,
  exact: its => score(its).exactMatch,
};
const pooled = nReps >= 2 ? labels.slice(1).map(label => {
  const sets = (l: string) => Array.from({ length: nReps }, (_, rep) => itemsFor(l, rep));
  const b = sets(labels[0]), v = sets(label);
  const pick = (s: Item<number>[][], idx: number[]) => idx.flatMap(i => s.map(items => items[i]));
  const metrics = Object.fromEntries(Object.entries(poolMetrics).map(([name, fn]) => {
    const bs = pairedBootstrap(ids.length, idx => [fn(pick(b, idx)), fn(pick(v, idx))], 2000, 1);
    return [name, { first: fn(b.flat()), variant: fn(v.flat()), diff: bs.diff, ci95: [bs.lo, bs.hi], p_better: bs.pBetter }];
  }));
  return { prompt: label, against: labels[0], repeats: nReps, metrics };
}) : [];
let reference: any = null;
if (a.reference) {
  const ref = new Map(readJson<{ rows: OutputRow[] }>(path.join(dataDir(), 'runs', a.reference, 'outputs.json')).rows
    .map(r => [r.row_order, [...new Set(r.segments.flatMap(s => s.categories.map(c => c.n)))]]));
  const items = ids.map(id => ({ id, gold: gold.get(id)!, pred: ref.get(id) ?? [] }));
  const local = itemsFor(labels[0], 0);
  const bs = pairedBootstrap(ids.length, idx => [mf1(items, idx), mf1(local, idx)], 2000, 1);
  reference = { run: a.reference, ...summarise(items), local_first_prompt_minus_reference: { diff: bs.diff, ci95: [bs.lo, bs.hi] } };
}
const price = prices[a.model!];
const cost = Object.fromEntries([...tokens].map(([l, t]) => [l, { ...t, usd: price ? (t.prompt * price[0] + t.completion * price[1]) / 1e6 : null }]));
const report = { results: path.basename(a.results), quotes: ids.length, repeats: nReps, rows, pooled, noise, reference, cost };
writeJson(a.results.replace(/\.json$/, '') + '.scores.json', rounded(report));

const f = (x: number) => x.toFixed(3), sg = (x: number) => (x >= 0 ? '+' : '') + x.toFixed(3);
const table = `| Prompt | Repeat | Unparsed | Labels/quote | Micro P | Micro R | Micro F1 | Macro F1 | Exact | Indicator F1 | F1 vs ${labels[0]} [95% CI] |
|---|---|---|---|---|---|---|---|---|---|---|
${rows.map(r => `| ${r.prompt} | ${r.repeat} | ${r.unparsed} | ${r.labels_per_quote.toFixed(2)} | ${f(r.micro_p)} | ${f(r.micro_r)} | ${f(r.micro_f1)} | ${f(r.macro_f1)} | ${f(r.exact)} | ${f(r.indicator_micro_f1)} | ${r.vs_first ? `${sg(r.vs_first.diff)} [${sg(r.vs_first.ci95[0])}, ${sg(r.vs_first.ci95[1])}]` : ''} |`).join('\n')}${reference ? `\n| end-to-end reference run | | | ${reference.labels_per_quote.toFixed(2)} | ${f(reference.micro_p)} | ${f(reference.micro_r)} | ${f(reference.micro_f1)} | ${f(reference.macro_f1)} | ${f(reference.exact)} | ${f(reference.indicator_micro_f1)} | |` : ''}`;
const extra = [
  ...pooled.flatMap(p => Object.entries(p.metrics).map(([name, m]) => `Pooled over ${p.repeats} repeats, ${p.prompt} against ${p.against}, ${name}: ${f(m.first)} to ${f(m.variant)}, ${sg(m.diff)} [${sg(m.ci95[0])}, ${sg(m.ci95[1])}]`)),
  ...noise.map(n => `Run-to-run noise, ${n.prompt} repeat 2 minus repeat 1: ${sg(n.diff_repeat2_minus_1)} [${sg(n.ci95[0])}, ${sg(n.ci95[1])}]`),
  reference ? `Local copy (${labels[0]}, repeat 1) minus end-to-end reference: ${sg(reference.local_first_prompt_minus_reference.diff)} [${sg(reference.local_first_prompt_minus_reference.ci95[0])}, ${sg(reference.local_first_prompt_minus_reference.ci95[1])}]` : '',
  `Cost at list prices: ${Object.entries(cost).map(([l, c]: any) => `${l} $${c.usd?.toFixed(2)} (${c.calls} calls)`).join(', ')}`,
].filter(Boolean);
console.log(table + '\n\n' + extra.join('\n'));
if (a.public) {
  fs.mkdirSync(path.dirname(a.public), { recursive: true });
  fs.writeFileSync(a.public, `# Categorise prompt experiment: ${labels.join(' vs ')}

Component-level run with promptfoo: the production categorise prompt and model called directly, on ${ids.length} dev
quotes that have a known survey question, ${nReps} repeat(s) per prompt. Input is the translation the pipeline produced
in the end-to-end run, so only the categoriser varies. Post-processing as in production. Aggregates only.
Intervals are paired bootstraps (2,000 resamples of quotes). The table column is micro F1; pooled lines name their metric.

${table}

${extra.map(x => `- ${x}`).join('\n')}
`);
  console.log('public ->', a.public);
}
