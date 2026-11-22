// promptfoo assertion: applies the production post-processing to the model's answer and scores the category set
// against the human labels. Per-quote F1 is what promptfoo shows; the real aggregates (micro/macro F1, paired
// bootstrap between prompts) come from `npm run score-promptfoo` on the saved results.
import path from 'node:path';
import { dataDir } from '../../src/lib/config.ts';
import { readJson } from '../../src/lib/io.ts';
import type { Category } from '../../src/lib/types.ts';
import { itemCounts, prf } from '../../src/metrics/multilabel.ts';
import { postProcess } from '../../src/pipeline/categorise.ts';

const cats = readJson<Category[]>(path.join(dataDir(), process.env.EVAL_SAMPLE ?? 'sample-2024-v1', 'categories.json'));
const valid = new Set(cats.map(c => c.sorting));
const numberOf = new Map(cats.map(c => [c.sorting, c.number]));

export function categorySetF1(output: unknown, context: { vars: Record<string, string> }) {
  const r = postProcess(output, valid);
  if (!r.parsed) return { pass: false, score: 0, reason: 'answer could not be parsed as JSON with a segments array' };
  const pred = r.categories.map(c => numberOf.get(c.code)!);
  const gold: number[] = JSON.parse(context.vars.gold);
  const c = itemCounts(gold, pred), s = prf(c);
  return {
    pass: true,
    score: s.f1,
    reason: `predicted [${r.categories.map(x => x.code).join(', ')}] gold [${gold.join(', ')}] tp ${c.tp} fp ${c.fp} fn ${c.fn}`,
    namedScores: { precision: s.precision, recall: s.recall, f1: s.f1 },
  };
}
