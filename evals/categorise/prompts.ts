// Prompt variants for the categorise step. Each returns chat messages for promptfoo.
// The base prompt text is the production one, loaded from DATA_DIR/prompts (private). Variants change one thing.
import path from 'node:path';
import { readJson } from '../../src/lib/io.ts';
import { dataDir } from '../../src/lib/config.ts';
import type { Category } from '../../src/lib/types.ts';
import { loadTemplates, renderSystem, renderTaxonomy, renderUser } from '../../src/pipeline/categorise.ts';

const templates = loadTemplates();
const sample = process.env.EVAL_SAMPLE ?? 'sample-2024-v1';
const taxonomy = renderTaxonomy(readJson<Category[]>(path.join(dataDir(), sample, 'categories.json')));
const system = renderSystem(templates, taxonomy);

type Ctx = { vars: Record<string, string> };

/** Production prompt, unchanged. */
export function baseline({ vars }: Ctx) {
  return [{ role: 'system', content: system }, { role: 'user', content: renderUser(templates, vars.text) }];
}

/**
 * Production prompt plus the survey question the respondent was answering (from the raw export, never from the
 * labelled sheet). The note tells the model to use it as context, not as the answer: analysts kept to the
 * question's indicator only about half the time.
 */
export function withQuestion({ vars }: Ctx) {
  const note = `\n\nContext: the respondent wrote this in answer to the survey question on "${vars.question}". ` +
    'Use the question only as context. Categorise what the quote actually says, which may cover other topics.';
  return [{ role: 'system', content: system }, { role: 'user', content: renderUser(templates, vars.text) + note }];
}
