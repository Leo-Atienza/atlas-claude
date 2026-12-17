# Study techniques the page is built around

The research-backed ranking (Dunlosky et al. 2013, *Psychological Science in the Public Interest*; summarized by
APS, The Learning Scientists, and UTSC) rates practice testing and spaced practice highest; interleaving,
elaborative interrogation, self-explanation, and concrete examples moderate; rereading, highlighting and
summarizing low. The page's structure is those findings turned into features, so the learner does not have to
remember to apply them:

| Technique | Where it lives on the page | What you write |
|---|---|---|
| Practice testing (retrieval) | Quiz sub-tab on every topic; flashcards ask for the answer before the flip | enough questions that retakes don't repeat; quiz-ready answers as cards |
| Spaced practice | the dated plan on Home touches each topic twice, a day apart; "Again" cards come back around | the plan with real dates and realistic durations |
| Interleaving | the Mock exam draws from every topic in the real paper's order; derived tabs mix topics | `META['mock']['shape']` from the real paper |
| Elaboration (ask why) | every answer shows a one-line `why`, right or wrong | a reason in every `why`, never a bare citation |
| Concrete examples + dual coding | worked numbers next to every rule; a grid, figure or widget beside the words | `pgrid`/`table` figures, `steps` frames, widgets |
| Teach it back (Feynman) | explain questions: write first, then compare, tick the points hit | model answers with 3 to 6 points to hit |

A seventh, errorful generation (guess before you look), is built into the engine: "Check" comes before "Show
answer" and the start screen says to answer first. It needs nothing from you and is not listed on Home.

Home's "How to study with this page" section states the six above (build.py's default text) with the sources,
and the "what to skip" line. Override `HOME['techniques']` only to adapt the wording to the course, not to drop one.

Default sources printed on the page:
- Dunlosky et al. 2013 via APS: https://www.psychologicalscience.org/news/releases/which-study-strategies-make-the-grade.html
- The Learning Scientists, six strategies: https://www.learningscientists.org/blog/2017/9/14-1
- UTSC, six most effective learning strategies: https://www.utsc.utoronto.ca/learningstrategies/6-most-effective-learning-strategies

If the learner asks for techniques "from the internet" again, a quick search for anything newer is fine, but these
three are stable and cite the primary review.

## The plan

Two evenings and a morning is the shape that fit a midterm with 3 days to go; scale it to the time left. Order
the first pass newest-material-first (least consolidated), put retakes of anything under 80% at the start of the
next day (sleep then test), schedule the mock exam when at least two-thirds of the topics have been quizzed once,
and keep exam morning to cram sheet, gotchas and unknown cards only. Each plan item is a checkbox with a stable
key so progress survives republishes.
