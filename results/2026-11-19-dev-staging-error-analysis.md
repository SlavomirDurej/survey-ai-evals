# Error analysis: 2026-11-19-dev-staging, dev split

188 of 230 dev quotes have an AI category set different from the analysts'. Shapes: disjoint 79, empty 15, extra 34, missed 13, partial 47.
A seeded random sample of 60 of them was read and coded (first pass by an LLM, see Note 6). Aggregates only.

## Verdicts on the read sample

| Verdict | Quotes | Share | Meaning |
|---|---|---|---|
| model wrong | 23 | 38% | the analysts' labels fit the text better; the model should change |
| gold problem | 8 | 13% | the model's labels fit the text better, or the human label is not supported by the text |
| both defensible | 23 | 38% | both label sets are reasonable readings of the text and taxonomy |
| needs question | 6 | 10% | the answer is too short or vague to label without the survey question, which the model did not see |

## Failure codes (a quote can have more than one)

| Code | Quotes | Share | Meaning |
|---|---|---|---|
| OVERVIEW_LEVEL | 18 | 30% | one side used the indicator's '(Overview)' category where the other used a specific one, or the model added the Overview next to a specific one |
| SIBLING | 17 | 28% | a different specific category, usually in the same indicator, for the same idea |
| OVERLABEL | 8 | 13% | model added labels for minor or restated points |
| UNDERLABEL | 8 | 13% | model missed a point the analysts labelled and the text supports |
| NEEDS_QUESTION | 7 | 12% | short answer whose meaning comes from the question |
| GOLD_INCOMPLETE | 5 | 8% | long multi-point answer where the analysts gave one or two labels and the model's extra labels are supported |
| KEYWORD | 3 | 5% | label triggered by a surface word (registry, real-world, adverse, CSR) rather than the point being made |
| SHORTAGE_CONVENTION | 3 | 5% | analysts file medicine shortages under C.5; the model files them under access or services |
| GOLD_UNSUPPORTED | 3 | 5% | human label hard to justify from the text alone |
| ABSTAIN | 2 | 3% | model returned no categories |
| TRANSLATION | 1 | 2% | a translation error led to a wrong label |

## Checks across all 230 dev quotes

- Overview categories: 24% of AI labels against 27% of human labels. 26% of wrong AI labels are Overview categories. An Overview next to a specific category of the same indicator: 26 quotes for the AI, 9 for the analysts.
- Shortages: 7 quotes mention a shortage or supply; analysts gave C.5 to 5 of them, the AI to 0.
- No AI labels: 15 quotes, median length 6 words against 18 for the rest.

| Answer length | Quotes | Human labels/quote | AI labels/quote | Micro F1 |
|---|---|---|---|---|
| 1-5 words | 18 | 1.11 | 0.78 | 0.353 |
| 6-20 | 116 | 1.35 | 1.34 | 0.423 |
| 21-60 | 75 | 2.08 | 2.49 | 0.414 |
| 61+ | 21 | 2.52 | 5.67 | 0.360 |

Question experiment (Note 5) split by length, both repeats pooled:

| Answer length | Quotes | Production prompt F1 | With question F1 |
|---|---|---|---|
| 1-5 words | 14 | 0.286 | 0.462 |
| 6+ words | 141 | 0.374 | 0.380 |

## What-if: drop an Overview label when the model also gave a specific label of the same indicator

31 labels removed. Micro P 0.366 to 0.381, R 0.451 to 0.438, F1 0.404 to 0.407: +0.003 [-0.007, +0.013] (paired bootstrap, 2,000 resamples). Found and tested on the same split, so it needs confirming on fresh data.
