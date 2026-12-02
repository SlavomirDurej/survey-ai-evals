# Note 6: Reading the disagreements, the model is clearly wrong in fewer than half

Notes 2 and 5 both ended the same way: a reasonable idea, a small effect, an interval that includes zero. Guessing
at fixes was not working, so I stopped guessing and read the errors. This is the step most eval guides put first,
and I should have done it earlier.

## Method

188 of the 230 dev quotes have an AI category set that differs from the analysts'. By shape:

| Shape | Quotes | Meaning |
|---|---|---|
| Disjoint | 79 | no category in common |
| Partial | 47 | some right, some wrong |
| Extra | 34 | every human category found, plus more |
| Empty | 15 | the model returned no categories |
| Missed | 13 | only some human categories, nothing else |

I drew a seeded random sample of 60 and read each one in full: the original, both translations, the model's
segments with their categories and confidence, the human labels and the real survey question where known. For
each I wrote a short note on what went wrong, without a fixed list of codes. Then I grouped the notes into 11
failure codes and gave each quote one of four verdicts. The tooling is `npm run disagreements` (sample) and
`npm run error-analysis` (tally and checks); the review sheet stays private.

**A caveat on who did the reading.** The first pass was done by an LLM (Claude), from the same model family as
the categoriser. That could bias it towards the model's readings, which matters most for the "gold problem"
verdict. A human spot-check of the codes is the next step, and until then the verdict shares are provisional.

## Verdicts

| Verdict | Quotes | Share |
|---|---|---|
| Model wrong: the analysts' labels fit the text better | 23 | 38% |
| Both defensible: two reasonable readings of the text and taxonomy | 23 | 38% |
| Gold problem: the model fits better, or the human label is not supported by the text | 8 | 13% |
| Needs the question: too short to label without the survey question | 6 | 10% |

The model is clearly wrong in fewer than half of the disagreements. The headline F1 of 0.40 counts all of them as
model errors, so it understates the model. By how much is unknown until a second person labels the same quotes.

## What goes wrong

**1. Overlapping categories, the biggest group.** 31 of the 60 quotes involve either a different category in the
same area (17) or one side choosing the indicator's "(Overview)" category where the other chose a specific one
(18). In 18 of those 31, both readings are defensible. Two kinds of overlap: a point about informing patient groups
fits both the information indicator (B) and the patient-group indicator (G); a point about involving patients in
development fits both the R&D overview (I.1) and the more specific early-involvement category (I.2). The model sees only the 50 category names, with no
definitions or examples, so it has nothing to separate close neighbours.

**2. Answer length drives the label count.** Across all 230 dev quotes:

| Answer length | Quotes | Human labels per quote | AI labels per quote | Micro F1 |
|---|---|---|---|---|
| 1 to 5 words | 18 | 1.11 | 0.78 | 0.353 |
| 6 to 20 | 116 | 1.35 | 1.34 | 0.423 |
| 21 to 60 | 75 | 2.08 | 2.49 | 0.414 |
| 61 or more | 21 | 2.52 | 5.67 | 0.360 |

On long answers the model labels every point it finds, while the analysts give two or three labels to the main
points. On five long answers in the sample the analysts gave one or two labels to a clearly multi-point answer, so
some of the model's "extra" labels there are real omissions in the gold. On very short answers the model often
returns nothing: the 15 empty quotes have a median of 6 words, against 18 for the rest.

**3. A house rule the model does not know.** Seven dev quotes mention a medicine shortage or supply problem. The
analysts filed five of them under C.5, a safety category that covers supply alerts. The model filed none of them
there; it chose access or services instead. This is a convention, consistent across analysts, and one line in the
prompt could teach it. It affects few quotes, but it is the kind of error a client notices.

**4. Short answers need the question.** Six quotes in the sample were two to six words that only make sense next
to the question, typically naming a goal without saying what it applies to. This links back to Note 5. Splitting that
experiment by length: on the 14 quotes of five words or fewer, the question raised F1 by +0.176
[-0.094, +0.462]; on the other 141, by +0.006 [-0.038, +0.051]. That fits the reading, but with 14 quotes and a
split chosen after the fact it is a hypothesis, not a result.

**5. Smaller groups.** Three labels triggered by a surface word (a "real-world" practice becoming a real-world
evidence label, for example). One translation error: a word meaning "registered" became "registry", which
triggered the real-world evidence category. Translation is not a meaningful source of category errors in this sample.

## A fix that looked obvious and was not

The model adds an Overview category next to a specific one from the same indicator in 26 dev quotes; the analysts
do it in 9. Dropping that redundant Overview looked like a free gain. It removed 31 labels and raised precision
from 0.366 to 0.381, but recall fell from 0.451 to 0.438, because the analysts sometimes keep both. Net micro F1:
+0.003 [-0.007, +0.013]. Not worth deploying. A pattern can be common in the reading and still not be a lever.

## Lessons

- Read the errors before trying fixes. One afternoon of reading explained more than two experiments.
- Count the disagreements that are not errors. With a taxonomy this overlapping, a share of "wrong" answers are
  defensible, and the metric cannot see that.
- Check every pattern from the reading across the whole split, and test a fix before believing it.
- Say who did the coding. LLM-assisted coding is fast, but it needs a human check before its verdicts carry weight.

## What next

1. **Human spot-check of the codes.** Someone who knows the survey marks agree or disagree on a sample of the 60.
2. **Measure human agreement.** A second analyst labels about 50 dev quotes without seeing the first labels. Their
   agreement with the gold is the realistic ceiling for the model, and the number this project is missing.
3. **One prompt experiment aimed at the biggest group:** short category definitions, plus the shortage rule. It
   should reduce the sibling and Overview confusion and give the model a reason to keep to the main points.
