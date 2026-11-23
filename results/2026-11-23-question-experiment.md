# Categorise prompt experiment: baseline vs with-question

Component-level run with promptfoo: the production categorise prompt and model called directly, on 155 dev
quotes that have a known survey question, 2 repeat(s) per prompt. Input is the translation the pipeline produced
in the end-to-end run, so only the categoriser varies. Post-processing as in production. Aggregates only.
Intervals are paired bootstraps (2,000 resamples of quotes). The table column is micro F1; pooled lines name their metric.

| Prompt | Repeat | Unparsed | Labels/quote | Micro P | Micro R | Micro F1 | Macro F1 | Exact | Indicator F1 | F1 vs baseline [95% CI] |
|---|---|---|---|---|---|---|---|---|---|---|
| baseline | 1 | 0 | 1.95 | 0.350 | 0.408 | 0.377 | 0.349 | 0.174 | 0.636 |  |
| baseline | 2 | 0 | 1.98 | 0.336 | 0.396 | 0.363 | 0.341 | 0.168 | 0.628 |  |
| with-question | 1 | 0 | 1.86 | 0.360 | 0.400 | 0.379 | 0.360 | 0.206 | 0.660 | +0.002 [-0.048, +0.051] |
| with-question | 2 | 1 | 1.81 | 0.375 | 0.404 | 0.389 | 0.362 | 0.206 | 0.664 | +0.026 [-0.020, +0.069] |
| end-to-end reference run | | | 1.85 | 0.364 | 0.400 | 0.381 | 0.355 | 0.155 | 0.627 | |

- Pooled over 2 repeats, with-question against baseline, micro_f1: 0.370 to 0.384, +0.014 [-0.030, +0.057]
- Pooled over 2 repeats, with-question against baseline, indicator_micro_f1: 0.632 to 0.662, +0.030 [-0.005, +0.063]
- Pooled over 2 repeats, with-question against baseline, exact: 0.171 to 0.206, +0.035 [-0.013, +0.087]
- Run-to-run noise, baseline repeat 2 minus repeat 1: -0.013 [-0.038, +0.010]
- Run-to-run noise, with-question repeat 2 minus repeat 1: +0.010 [-0.018, +0.038]
- Local copy (baseline, repeat 1) minus end-to-end reference: -0.004 [-0.048, +0.040]
- Cost at list prices: baseline $1.03 (310 calls), with-question $1.07 (310 calls)
