// Generates promptfoo test cases from private data: one per dev quote that has a known real survey question.
// Input text is the translation the pipeline itself produced in a reference run, so only the categoriser varies.
// Env: EVAL_SAMPLE (default sample-2024-v1), EVAL_RUN (reference run, default 2026-11-19-dev-staging),
//      EVAL_SPLIT (default dev), EVAL_LIMIT (optional, first N cases, for smoke tests).
import path from 'node:path';
import { dataDir } from '../../src/lib/config.ts';
import { readJson } from '../../src/lib/io.ts';
import type { GoldItem, OutputRow } from '../../src/lib/types.ts';

interface QuestionFile { question_text: Record<string, string> | null; quotes: { id: number; real_questions: string[] }[] }

export function generateTests() {
  const sample = process.env.EVAL_SAMPLE ?? 'sample-2024-v1';
  const run = process.env.EVAL_RUN ?? '2026-11-19-dev-staging';
  const split = process.env.EVAL_SPLIT ?? 'dev';
  const gold = readJson<GoldItem[]>(path.join(dataDir(), sample, 'gold.json'));
  const q = readJson<QuestionFile>(path.join(dataDir(), sample, 'questions.json'));
  const questions = new Map(q.quotes.map(x => [x.id, x.real_questions]));
  const translations = new Map(readJson<{ rows: OutputRow[] }>(path.join(dataDir(), 'runs', run, 'outputs.json')).rows.map(r => [r.row_order, r.translation]));
  const text = (code: string) => (q.question_text?.[code] ?? code).trim();

  const cases = gold
    .filter(g => g.split === split && (questions.get(g.id)?.length ?? 0) > 0 && translations.get(g.id))
    .sort((a, b) => a.id - b.id)
    .map(g => ({
      description: `quote ${g.id}`,
      vars: {
        id: String(g.id),
        text: translations.get(g.id)!,
        question: questions.get(g.id)!.map(text).join('; '),
        gold: JSON.stringify(g.human_categories),
      },
    }));
  const limit = Number(process.env.EVAL_LIMIT || 0);
  return limit ? cases.slice(0, limit) : cases;
}
