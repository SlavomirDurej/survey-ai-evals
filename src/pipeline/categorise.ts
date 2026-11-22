// A faithful local copy of the production categorise step, so prompts can be tested without the workflow engine.
// The prompt TEXT is private (it lives under DATA_DIR/prompts); this file holds only the mechanics:
//   - how the taxonomy is rendered into the system prompt (same order and format as the production code node)
//   - how the model's answer is parsed and post-processed into categories (same rules as production):
//       keep valid codes with confidence >= 0.6, at most 3 per segment (highest confidence first),
//       and each category on one segment only (the highest-confidence one).
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from '../lib/config.ts';
import type { Category } from '../lib/types.ts';

export const MIN_CONFIDENCE = 0.6;
export const MAX_PER_SEGMENT = 3;

export interface Templates { system: string; user: string }

/** Loads the production prompt templates from DATA_DIR/prompts (private). */
export function loadTemplates(dir = path.join(dataDir(), 'prompts')): Templates {
  return {
    system: fs.readFileSync(path.join(dir, 'categorise-system.txt'), 'utf8'),
    user: fs.readFileSync(path.join(dir, 'categorise-user.txt'), 'utf8'),
  };
}

/** Renders the taxonomy block: "A. INDICATOR" then "   A.1 Category name" lines, indicators in order, blank line between. */
export function renderTaxonomy(cats: readonly (Category & { indicator_order?: number })[]): string {
  const byInd = new Map<string, { order: number; letter: string; name: string; cats: Category[] }>();
  for (const c of cats) {
    const letter = c.sorting.split('.')[0];
    const g = byInd.get(letter) ?? { order: c.indicator_order ?? letter.charCodeAt(0) - 64, letter, name: c.indicator, cats: [] };
    g.cats.push(c);
    byInd.set(letter, g);
  }
  const lines: string[] = [];
  for (const g of [...byInd.values()].sort((a, b) => a.order - b.order)) {
    lines.push(`${g.letter}. ${g.name.toUpperCase()}`);
    for (const c of g.cats.sort((a, b) => Number(a.sorting.split('.')[1]) - Number(b.sorting.split('.')[1]))) lines.push(`   ${c.sorting} ${c.name}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd();
}

export const renderSystem = (t: Templates, taxonomy: string) => t.system.replace('{{ $json.categories_formatted }}', taxonomy);
export const renderUser = (t: Templates, text: string) => t.user.replace('{{ $json.text_to_analyze }}', text);

export interface Picked { code: string; confidence: number; segment: number }

/** Parses a model answer and applies the production post-processing. Returns the kept categories (one per code). */
export function postProcess(raw: unknown, validCodes: ReadonlySet<string>): { parsed: boolean; categories: Picked[]; segments: number } {
  let out: any = raw;
  if (typeof out === 'string') {
    try { out = JSON.parse(out); } catch {
      const m = out.match(/\{[\s\S]*\}/);
      try { out = m ? JSON.parse(m[0]) : null; } catch { out = null; }
    }
  }
  if (out && typeof out === 'object' && 'output' in out && !('segments' in out)) out = out.output;
  const segments: any[] = Array.isArray(out?.segments) ? out.segments : [];
  const parsed = Array.isArray(out?.segments);

  const owner = new Map<string, Picked>();
  segments.forEach((seg, i) => {
    const kept = (seg?.categories ?? [])
      .filter((c: any) => validCodes.has(String(c?.category_number ?? '')) && (Number(c?.confidence) || 0) >= MIN_CONFIDENCE)
      .sort((a: any, b: any) => (Number(b.confidence) || 0) - (Number(a.confidence) || 0))
      .slice(0, MAX_PER_SEGMENT);
    for (const c of kept) {
      const code = String(c.category_number), conf = Number(c.confidence) || 0.7, prev = owner.get(code);
      if (!prev || conf > prev.confidence) owner.set(code, { code, confidence: conf, segment: i + 1 });
    }
  });
  return { parsed, categories: [...owner.values()].sort((a, b) => b.confidence - a.confidence), segments: segments.length };
}
