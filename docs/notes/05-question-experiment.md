# Note 5: Showing the model the survey question did not clearly help

Note 4 recovered the question each respondent actually answered. The obvious next idea was to give it to the
categoriser. Ten of the survey's questions each ask about one indicator, and the model never sees them today, so
this looked like the cheapest improvement available. It was also the first experiment in this repo that calls the
prompt directly with promptfoo instead of running the whole pipeline.

## Setup

- **Change tested:** one added line in the user message naming the question, telling the model to use it as
  context only and to categorise what the quote actually says. Analysts follow the question for only about half
  their labels (Note 4), so forcing the model towards it would be wrong.
- **Quotes:** the 155 dev quotes with a known real question. Note 4's figure of 142 counted only quotes on the ten
  indicator questions. English quotes are not covered, because the raw export has no English answers.
- **Held fixed:** the same model (Claude Haiku 4.5), temperature, taxonomy text and post-processing as production.
  The input is the translation the pipeline produced in the baseline run, so only the categoriser varies.
- **Repeats:** each prompt ran twice on every quote, 620 calls in all, for $2.11. Production runs at temperature 1,
  so the same prompt gives different answers each time, and I needed to know how large that difference is.

## Result

Both repeats pooled, with quotes resampled 2,000 times for the intervals:

| Metric | Production prompt | With the question | Difference [95% interval] |
|---|---|---|---|
| **Category micro F1 (headline)** | 0.370 | 0.384 | +0.014 [-0.030, +0.057] |
| Indicator micro F1 | 0.632 | 0.662 | +0.030 [-0.005, +0.063] |
| Exact set match | 0.171 | 0.206 | +0.035 [-0.013, +0.087] |

Every interval includes zero. The honest reading is that the change may help a little, may do nothing, and this
sample cannot tell which. All three differences lean the same way, but they are measured on the same answers, so
they are not three independent pieces of evidence.

**Decision: keep the production prompt.** A result this size is not a reason to change a live system.

## Why the repeats mattered

Running the *same* prompt a second time moved micro F1 by -0.013 for the production prompt and +0.010 for the
variant. The gain I was trying to measure, +0.014, is about the same size as that noise.

With a single pass per prompt, the conclusion would have depended on which pass I happened to run:

| Comparison | Micro F1 difference |
|---|---|
| Pass 1 of each prompt | +0.002 |
| Pass 2 of each prompt | +0.026 |

The second looks like a real gain and the first looks like nothing. Both come from the same two prompts.

Repeats only reduce the model's randomness. The wider uncertainty comes from having 155 quotes. The interval is
about 0.044 either side, and since it shrinks with the square root of the sample, confirming an effect of 0.014
would take roughly ten times as many quotes. That is a rough estimate, and it is more data than the dev split has.

## Checks on the harness

- **It reproduces the pipeline.** The production prompt called directly scored 0.377 on these quotes, against 0.381
  for the full pipeline run: a difference of -0.004 [-0.048, +0.040]. So results from the cheap harness can be read
  as results about the pipeline.
- **A scorer bug, caught before the full run.** promptfoo saves results in the order calls finish, not config
  order, and my scorer took the first prompt it saw as the baseline. A 3-quote smoke test showed the variant in the
  baseline's place. The scorer now restores config order.
- **One malformed answer in 620.** The model added extra text after its JSON. Production has an auto-fix step for
  this and the harness does not, so the quote scored as having no labels. Dropping that quote from both prompts
  changes the headline from +0.014 to +0.012 [-0.033, +0.054], so it does not affect the conclusion.

## Lessons

- Run a small smoke test before a paid run, and read its output. Mine cost two cents and found a bug that would
  have reversed the sign of every comparison.
- At temperature 1, measure the noise before believing a difference. Two repeats are enough to see it.
- A null result is still a result. This idea looked obvious, and testing it cost $2 and avoided a production change
  that had no evidence behind it.
- "Not significant" does not mean "no effect". This experiment cannot rule out a small gain, and the note should
  not claim that it did.

## What next

Guessing at prompt changes is a weak way to spend effort when the gaps are this small. The better next step is
error analysis: read a sample of the quotes where the model and the analysts disagree, and sort the disagreements
into types (model wrong, analyst inconsistent, both defensible). That shows what a prompt change could fix, and how
high the score could realistically go given that the human labels are themselves not perfectly consistent.
