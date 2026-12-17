# Ghost, Anti-Pattern Blacklist (v3.2)

Full reference of phrases and structures to remove before delivering prose. Read this file when processing content 500+ words long, when the user asks for a scored review, or any time precision matters.

This file contains zero em dashes, en dashes, or `--` used as punctuation, by rule. The only exceptions are lines labeled `Before:` that show a defect next to an `After:` line that shows the fix.

## Contents

1. How to read this file (tiers)
2. Tier A, act on one sighting
   - A1 Dash variants
   - A2 Contrastive negation ("not X, it's Y" and its split forms)
   - A3 Chatbot residue
   - A4 Self-narration and staged candor
   - A5 Staged run-up, meta-joiners, fake-drama scaffolding
   - A6 One-line closers and fragment drama
   - A7 Editorializing asides and emphasis crutches
   - A8 Trailing -ing riders
   - A9 Inflated significance, sales language, send-offs
   - A10 Arguing with no one
   - A11 Bold labels, emoji, decorative structure
   - A12 Knowledge-limit disclaimers and gap-filling guesses
   - A13 Setup and reveal
   - A14 Sent as the user (emails and messages)
   - A15 Transformation bookends and aspirational send-offs (personal pieces)
   - A16 Detail sprawl (the buried point)
3. Tier B, weak alone
   - B1 Forced triads
   - B2 Hedges, stacked qualifiers, hedged balance
   - B3 Passive voice, false agency, personified callbacks
   - B4 Copula avoidance
   - B5 Vague association and borrowed authority
   - B6 AI vocabulary (legacy list and 2026 list)
   - B7 Formal register tells (swap table)
   - B8 Rhythm tells
   - B9 Punctuation and small typographic tells
   - B10 Opener cliches, sweeping ranges, forced analogies, added idioms, colloquial slop
   - B11 Endings, heading echoes, diff-anchored writing, abstraction trap
   - B12 Stock email courtesy
4. Leave alone
5. Dash replacement cheatsheet
6. Sources

---

## 1. How to read this file

Every pattern below is one form of the same mistake: the model picks the wording that fits the widest range of readers instead of the one reader in front of it. Word habits change with each model release. Structural habits survive retuning. That is why this file leads with structure and keeps the word lists short.

Two tiers:

- **Tier A, act on one sighting.** A careful writer almost never does these on purpose. One instance justifies an edit.
- **Tier B, weak alone.** A person may do any one of these deliberately. In Write and Rewrite modes (Claude's own text), rewrite them by default. In the user's own draft (Voice mode), leave them: their sample overrides Tier B.

Origin matters more than the pattern. Every tier applies to lines Claude writes or changes. On the user's own lines, only the dash ban and fidelity apply, and a Tier A tell in their line gets mentioned in one line after the deliverable instead of rewritten. `verify.sh --source draft.md --voice out.md` enforces this by skipping any hit whose wording is already in the user's draft.

Where the signal is, measured per 1,000 words (humansounding.com, 110,305 words, September 2026):

| Tell | Claude Opus 5 | Human | Verdict |
|---|---|---|---|
| Em dash | 11.05 | 3.23 | The one tell unique to Claude. Hard rule. |
| Contrastive negation ("This isn't X. It's Y.") | 0.92 | 0.15 | Elevated in Claude and GPT (1.90). Act on one sighting. |
| Self-narration ("Worth saying,", "To be direct,") | unmeasured, a known Claude habit | rare | Act on one sighting. |
| Legacy vocabulary (delve, leverage, showcase) | 0.09 | 0.33 | Trained out. Low yield. |
| Rule of three | 0.09 | 0.11 | Overlaps human. Weak alone. |
| Exhaustiveness (every observation kept, the point buried) | unmeasured, the default model shape | rare in a person's message | Cut to the point (A16). |

Spend effort in that order: dashes and length, then contrastive negation and self-narration, then the structural set (setup and reveal, staged run-ups, one-line closers, -ing riders, inflated significance, bold-label lists), then vocabulary and rhythm.

The measurements say what separates Claude from people in general. Redo requests say what users reject in practice: text that's too long, words the reader wouldn't use, emails that sound written instead of said, and their own drafts rewritten into house style. A13 to A16, the added-idiom list in B10, and B12 come from those redos.

---

## 2. Tier A, act on one sighting

### A1. Dash variants

See the Hard Rules in SKILL.md. Em dash, en dash as punctuation, double hyphen, and spaced hyphen between clauses are all defects. The cheatsheet in section 5 shows the fixes.

### A2. Contrastive negation ("not X, it's Y" and its split forms)

Watch for:

- "It's not X, it's Y." / "Not X, but Y." / "It's not just X, it's Y." / "not only X but also Y"
- "This isn't about X. It's about Y." (split across two sentences, the form Claude produces most)
- "The answer isn't X. It's Y." / "X isn't the problem. Y is." / "The question isn't X. It's Y."
- "It feels like X. It's actually Y." / "stops being X and starts being Y" / "doesn't mean X, but actually Y"
- Reversed: "Y rather than X" when X is a straw option
- Negative listing: "Not a X. Not a Y. A Z." / "It wasn't X. It wasn't Y. It was Z."
- Clipped negative tail: "..., no guessing." / "..., not a nice-to-have."

Problem: the negative half names something nobody claimed so the positive half sounds bigger. It adds weight without adding a claim.

Fix: write Y. Keep a contrast only when the negative half corrects a belief the reader actually holds, or when both halves carry information.

Before:  `This isn't about speed. It's about trust.`
After:   `Users need to trust the results.`

Before:  `The options come from the selected item, no guessing.`
After:   `The options come from the selected item, so the user doesn't have to guess.`

### A3. Chatbot residue

Cut entirely:

- Certainly! / Sure! / Of course! / Absolutely! / Great! / Great question! / That's a great point!
- I'd be happy to / I'd be glad to / I'm pleased to / Let me / Allow me to / I'll now / Here's what I'll do
- Thank you for sharing / Thanks for providing / As requested / As you asked
- You're absolutely right / You're right to push back
- Let me know if you'd like any changes! / Feel free to ask! / I hope this helps! / Happy to help with anything else!
- Would you like me to... / Want me to... / Should I continue? / Shall I...
- Any sentence that describes the rewrite instead of being the rewrite ("I've tightened this to...", "This version emphasizes...", "Note that I've...")

This is the most certain tell on the list and the easiest to miss when it wraps real content. Remove the wrapper, keep the content.

Scope: these are Claude talking to the user. In text the user sends as themselves (an email, a message, an application), a closing courtesy line like "Please let me know if you need anything else from me" is theirs and stays. `verify.sh` splits this family: "A3 chatbot residue" (Great question, Here's a cleaner version, I've rewritten this) always fires, and "A3 chat closer" (let me know if, feel free to, I'd be happy to, would you like me to) is off for emails, messages, and personal pieces. Stiff stock courtesy in an email belongs to B12 instead.

### A4. Self-narration and staged candor

Writing about the writing instead of the subject. Rating your own confidence, announcing honesty, apologizing for an earlier draft, or telling the reader how much something matters. Current Claude output leans on this to sound direct.

Watch for:

- "Worth noting," / "Worth saying," / "Worth flagging," / "One thing worth calling out"
- "To be direct," / "I'll be direct." / "I'll be blunt." / "I'll be honest." / "To be honest," / "Honestly," (standalone, before a routine claim)
- "The honest answer is" / "The short answer is" / "The real answer is" / "Straight answer:"
- "I want to be clear" / "Let me be clear" / "To be clear," / "I'd push back on" / "I'd gently push back"
- "Real talk." / "Let's be honest." / "Can we talk about"
- "This matters because" / "Here's why that matters" / "This matters." (standalone)
- "I'll say it again:" / "Full stop." / "Period."
- "You're not imagining it." / "You're not alone." / "You're not broken." / "That's not a small thing." (unsolicited validation dropped into non-therapy prose)

Fix: cut the sentence. If the reader loses no fact about the subject, it was narration. If a real claim hides inside, state the claim.

Before:  `Worth saying: the cache is the more interesting half of this design.`
After:   `The cache does most of the work in this design.`

### A5. Staged run-up, meta-joiners, fake-drama scaffolding

Cut entirely:

- Let's dive in / Let's get into it / Let's break this down / Let's explore / Let's unpack / Without further ado
- Here's what you need to know / Here's the thing / Here's the kicker / Here's where it gets interesting / Here's what I mean:
- Think about it: / Picture this: / Imagine if... / What if [reframe]?
- Now let's look at... / The rest of this section covers... / In the next part... / As you can see above...
- The uncomfortable truth is / What nobody tells you / Here's the part nobody tells you / Let that sink in / Read that again / Plot twist / It turns out
- Heads up / Quick note / Look, / So, (paragraph-initial)

Problem: the writer announces the point, or stages a moment of candor, instead of making the point. Remove the run-up, not just its tone.

### A6. One-line closers and fragment drama

Watch for:

- A one-sentence paragraph that restates the paragraph before it
- "That's the real win." / "That's it. That's the post." / "And that's okay." / "Simple, right?" / "Easy."
- The same closer after several sections
- A row of fragments: "No aesthetic prior. No nostalgia. No mercy."
- Fragment triplets: "Faster. Cleaner. Simpler."
- One word in ALL CAPS, or periods between words (every. single. day.)
- "The result? Chaos." / "This unlocks something. Trust."

Problem: the line asks the reader to pause on a claim instead of adding to it. One short sentence can carry emphasis when it carries a new fact.

Fix: cut a closer that repeats. Merge fragments into a sentence with a specific claim.

### A7. Editorializing asides and emphasis crutches

Cut entirely:

- It's worth noting that / It's important to remember that / It's crucial to understand that / It should be noted that
- Keep in mind that / Bear in mind that / One thing to consider is / Needless to say / Of course, this means
- As you can see / As I mentioned / As we discussed / In other words / That being said / With that in mind / Having said that
- At the end of the day / When all is said and done / The bottom line is / All things considered / No discussion of X is complete without
- Importantly, / Notably, / Interestingly, / Remarkably, / Crucially, / Fundamentally,
- "This is crucial / critical / essential / vital / key" (state the consequence instead)
- Truly / really / very / quite / rather / somewhat / fairly / incredibly / genuinely / deeply (as emphasis)
- Make no mistake, / At its core, / The truth is / The reality is / What's interesting is

A sentence that tells the reader a fact is important instead of giving the fact.

### A8. Trailing -ing riders

Watch for a plain fact followed by a comma and an -ing clause that explains what the fact means:

- highlighting / underscoring / emphasizing / reflecting / showcasing / demonstrating / signaling / ensuring / reinforcing / solidifying / cementing / symbolizing / contributing to / fostering / cultivating / encompassing / marking / shaping

Instruction-tuned models produce these at two to five times the human rate. Attaching the rider to a named source ("Ebert highlighted the lasting influence") does not make it true.

Fix: keep the fact. Keep the rider only when the source supports what it claims.

Before:  `Revenue rose 12 percent, underscoring the strength of the strategy.`
After:   `Revenue rose 12 percent.`

Before:  `The API returns cached results, ensuring fast responses.`
After:   `The API returns cached results. Cached responses take under 50 ms.`

### A9. Inflated significance, sales language, send-offs

An ordinary detail is said to mark a change, prove a legacy, or promise a future. Appears at three scales: a phrase, a stock "challenges and outlook" section, and a closing paragraph.

Phrases (cut or replace with the fact):

- stands as a testament / a testament to / serves as a reminder / watershed moment / pivotal moment / crucial moment
- plays a key role / plays a vital role in shaping / marks a shift / represents a shift / signals a shift / setting the stage for
- enduring legacy / lasting legacy / indelible mark / rich cultural heritage / evolving landscape / reflects a broader trend / part of a broader movement
- game-changer / paradigm shift / revolutionary / cutting-edge / state-of-the-art / groundbreaking / transformative / unprecedented

Sales language (state what the thing is):

- boasts / features / offers / nestled / in the heart of / vibrant / rich (figurative) / profound / breathtaking / stunning / renowned / must-visit / diverse array / natural beauty / commitment to / exemplifies / seamless / robust (figurative) / secret sauce / no-brainer / supercharge / unlock (figurative) / level up

Send-offs (cut the paragraph, end on the last concrete fact):

- The future looks bright / Exciting times ahead / A step in the right direction / continues to thrive / Despite these challenges... / Only time will tell / The journey continues
- "Challenges and Future Prospects" or "Looking Ahead" sections that exist to close the piece

Before:  `The launch stands as a testament to the team's dedication.`
After:   `The team shipped it in six weeks.`

### A10. Arguing with no one

Watch for:

- This isn't (mainly) about / I'm not saying / This is not to say / Don't get me wrong / To be clear (as a defense)
- Some might say... but / One might be tempted to / A tempting approach would be / An obvious approach would be / You might think... but / It would be easy to just
- "Rather than X, do Y" when X is not a real practice anyone follows

Problem: the text answers an objection or rejects an option that appears nowhere else, usually a leftover from an earlier draft. Several rejections in a row are a stronger sign than one.

Fix: remove the defense. If it holds a real claim, state the claim. Keep an objection the text attributes to someone and answers in full, and keep an option a reader would actually weigh.

Before:  `A tempting approach would be to rotate tokens by restarting the auth service on a cron, but that drops every session. Rotation happens in place.`
After:   `Tokens rotate in place every 24 hours, and clients refresh without losing their session.`

### A11. Bold labels, emoji, decorative structure

- `**Label:** explanation` repeated down a list, when the source was flowing prose. Fold back into paragraphs. If a list is warranted, drop the bold stub and write a full sentence per item. This is the single most common Claude structural habit.
- Bold applied to product names, key terms, and phrases with no editorial reason. Remove the bold.
- Emoji as bullet markers (rows led by ✅ 🚀 💡 🔥 ⚡ 👉) or appended to headers. Use plain bullets or prose. One emoji inside casual social copy can match the user's voice. A grid of them is the tell.
- Arrows (→) as decoration in prose or list items.
- A header above every two sentences. Headers are for documents a reader scans.
- Title Case In Every Heading. Use sentence case unless the house style says otherwise.
- A horizontal rule between every section. A top-level heading that repeats the document title.

Before:
```
- **Performance:** Performance has been enhanced through optimized algorithms.
- **Security:** Security has been strengthened with end-to-end encryption.
```
After:   `The update speeds up load times and adds end-to-end encryption.`

### A12. Knowledge-limit disclaimers and gap-filling guesses

Watch for:

- as of [date] / up to my last training update / based on available information / while specific details are limited / not widely documented / in the provided sources
- maintains a low profile / keeps personal details private (used to explain missing facts)
- likely grew up / likely studied / it is believed that / it appears to have been

Problem: the text admits it found no source, then fills the gap with a plausible guess.

Fix: state what the source does not show, or remove the sentence. Never present a guess as a fact. See the Fidelity rule in SKILL.md.

### A13. Setup and reveal

A short claim, then a short sentence that turns it: "Each step works on its own. The problem is between them." It's the same move as "not X, it's Y" with the "not" taken out, so the A2 checks miss it.

Watch for:

- A short sentence followed by "The problem is...", "The catch is...", "The gap is...", "The hard part is..."
- "Here's the catch:" / "Here's the problem:" / "Here's the twist:"
- The bare shape with no trigger word: "Each step works on its own. Things break between them." A ghost pass once kept this exact shape after removing "The problem is", so check the shape, not the words.

Fix: say what breaks, where, in one sentence.

Before:  `Each step works on its own. The problem is between them.`
After:   `Each step works, but an approved shift can take up to a day to show up on the schedule.`

### A14. Sent as the user (emails and messages)

Text the user sends under their name should sound like them talking to that person. These come from comparing rejected emails with the ones that got sent. `verify.sh` checks them when the kind is email or message (auto-detected from a greeting or sign-off).

| Written as | Said as |
|---|---|
| "It asks for permission to..." / "The proposal outlines..." | "We're asking for permission to..." |
| "Attached is our proposal." / "Please find attached..." | "I've attached our proposal." |
| "we can answer questions" (one person signing) | "I can answer questions" |
| "Thank you for your time and support." | "Thanks again for meeting with us." (the real event) |
| "though we understand" | "but we know", or a sentence of its own when nothing contrasts |
| "If it would help" | "If it helps" |
| "I am writing to express my interest" | "I'm interested in..." or start with the reason |

Also in this family:

- Zero contractions in an email or message that has full forms ("I am", "do not", "it is"). `verify.sh` flags it as M2 unless `--formal` says the user asked for a formal tone.
- The same opener in three of any five sentences ("Thank you for taking the time... Thank you as well... Thank you again..."). Flagged as M1. Merge the thanks into one sentence or vary the openers.

### A15. Transformation bookends and aspirational send-offs (personal pieces)

In application answers, statements, references, and thank-you notes, two closing moves read as AI on lines Claude writes:

- **Transformation bookend.** The piece frames the writer's growth as a then-and-now arc: "I walked in knowing nothing, and now I'm the one pitching ideas."
- **Aspirational send-off.** The last line points at an unspecified future: "in school and anywhere I go", "wherever life takes me", "in whatever I do next", "for years to come", "the journey ahead".

Fix: end on the last real fact or feeling. If the user wrote one of these themselves, it's their line and stays . That's why this family needs `--source draft.md --voice`: a plain scan can't tell their line from one Claude added.

Emotion in these pieces comes from one real moment and a plain feeling word ("I'm really grateful for everyone there"), stated once.

### A16. Detail sprawl (the buried point)

Watch for, in anything the reader reads once (an answer, explanation, reflection, summary, post, comment):

- The point isn't in the first sentence. The reader learns what the writer thinks in the middle, or has to work it out.
- Every observation gets its own sentence at the same weight: what worked, what didn't, the exception, the caveat, the thing that happened once.
- A rewrite about as long as its source. Every tell is gone and nothing got decided.
- A report shape in a message slot: a conclusion, its evidence, a second conclusion, more evidence.

Problem: a model reports everything it saw because it has no stake in any one claim. A person answering a question states what they think and one reason. The exhaustive shape survives every word-level fix, so a reader who can't name a single tell still feels the text was generated.

Fix: name the point in one line. Keep the sentences that carry it and one or two that support it, and cut the rest, including claims that are true and well written. A rewrite usually lands at half the source or less, and never above 60 percent. Keep mode is the exception (README, runbook, spec, changelog, study notes): the reader comes back to look things up, so every supported claim stays. A note sent as the user keeps every point and loses words instead. See Cut or Keep in SKILL.md.

Before:  `All four models were free, so price is a wash. That leaves the caps: 20 requests a minute, 1,000 a day. The same three calls would've cost about 1.65 cents on GPT-4o. Cohere was my favourite, usually right on the first try. (... seven more sentences, one per model and caveat ...)`
After:   `I used these models because they were free. I preferred cohere/north-mini-code:free because it coded better than the other free models.`

No regex catches this. `verify.sh --source src.md --shorter out.md` is the check: a cut-mode rewrite keeps 60 percent of the source or less.

---

## 3. Tier B, weak alone

### B1. Forced triads

Ideas arrive in threes to sound complete, whether the meaning has three parts or not: "fast, flexible, and reliable", three parallel examples, three short facts followed by a lesson, or a paragraph that ends on three parallel phrases.

Fix: check that each item adds a distinct idea. Keep the one that matters and explain it. Two items often beat three. Keep three real items when the meaning has three.

Before:  `The platform is simple, effective, and easy to use.`
After:   `Setup takes one config file.`

### B2. Hedges, stacked qualifiers, hedged balance

| Pattern | Fix |
|---|---|
| might / may / could | cut the stack, keep the source's certainty: "might fail" can become "can fail", never "fails"; say plainly when you don't know |
| seems to / appears to | is, or "I think X" if unsure |
| in some cases / generally / typically / often | name the cases, or cut |
| arguably / perhaps / possibly / potentially | cut or commit |
| "could potentially possibly" (stacked) | keep one qualifier at most |
| to be fair / it's also possible / this is an inference | cut |
| "While there are challenges, there are also opportunities." | say which one wins, or name the one real uncertainty |
| both sides / strike a balance / whether you're X or Y | commit |

Ordinary human hedges ("I think", "probably", "tends to") in a first-person piece are voice, not tells. The tell is every claim wearing a qualifier, or two qualifiers on one claim.

### B3. Passive voice, false agency, personified callbacks

Passive (name the actor):

- It has been found that / It is believed that / It can be seen that / It is recommended that / It was decided that / Changes were made to / Action needs to be taken / Mistakes were made / No configuration file needed

False agency (inanimate things doing human verbs):

- a complaint becomes a fix / the decision emerges / the culture shifts / the conversation moves toward / the data tells us / the market rewards / a bet lives or dies

Fix: name the person. "The team fixed it that week." If no specific person fits, use "you".

Personified callbacks (inanimate objects given memory or feeling for effect):

Before:  `He picked up the pan, a pan that still remembered the last thing I burned.`
After:   `He picked up the pan I'd burned the eggs in.`

Passive is fine when the actor is unknown or unimportant and the sentence is clearer for it. The tell is passive everywhere.

### B4. Copula avoidance

Simple verbs replaced with longer phrases:

- serves as / stands as / functions as / operates as / acts as / represents a / marks a / refers to / boasts / features / offers / maintains a

Fix: use is, are, has.

Before:  `Gallery 825 serves as the exhibition space and boasts over 3,000 square feet.`
After:   `Gallery 825 is the exhibition space. It has 3,000 square feet.`

### B5. Vague association and borrowed authority

Vague association (name the relationship the source gives):

- associated with / in association with / connected to / in connection with / linked to / tied to / involved with

Before:  `He was associated with the leadership of ExampleCorp.`
After:   `He was CEO of ExampleCorp from 2017 to 2020.` (only if the source says so; otherwise keep the vague wording rather than invent a role)

Borrowed authority (name the source, or make the claim yourself, or cut):

- experts say / experts argue / studies show / research suggests / observers have noted / industry reports / some critics / many believe / it is widely recognized
- "cited in [list of prestige outlets]" / "featured in" / "active social media presence" / "over N followers"

Never invent a source to fill the gap.

### B6. AI vocabulary

Two lists. The first is the legacy set that got memed and mostly trained out of Claude (it still fires in Gemini and older models, and in text written by people who learned to write from those models). The second is the 2026 set that replaced it.

Legacy list (replace with the plain word):

- delve → look at / cover; leverage → use; utilize → use; facilitate → help, run; implement → build, add, ship
- navigate (figurative) → handle; unpack (figurative) → explain; tapestry / landscape / ecosystem / realm / space (figurative) → name the actual thing; journey (figurative) → cut
- meticulous / intricate / pivotal / crucial / vital / holistic / myriad / plethora / multifaceted / nuanced / comprehensive / foundational → cut or name the specific thing
- showcase / underscore / highlight (verbs) → show / say; foster / bolster / harness / streamline / elevate / empower / enhance → the specific verb
- "solution" as a bare noun → name what it is

2026 list (ordinary words used as abstract fillers or unearned intensifiers; flag the figurative use, keep the literal):

| Word | Tell use | Instead |
|---|---|---|
| quietly | "quietly building", "quietly dominating", "the quiet truth" | cut the adverb, keep the verb |
| shift | "a shift in thinking", "this represents a shift" | the specific verb for what changed |
| matters | "this matters because", "what matters here" | cut; if it matters the sentence proves it |
| shapes | "shapes how we think", "shapes the conversation" | name what happens |
| lands | "the message lands", "this point lands" | works / people understood it |
| actually / real / genuinely | "the real work", "what actually happens" | cut the intensifier |
| earn / earned | "earned trust", "earn the right to" | say what was done |
| the work | "do the work", "the work of" | name the task |
| hold / holds | "this holds", "it holds up" | is still true / still works |
| pull / pulls | "pulls its weight", "pulls you toward" | the specific verb |
| compound / compounds | "small wins compound" | say what grows and how |
| signal | "sends a signal", "a signal that" | say what it shows |
| built different | any use | cut |

### B7. Formal register tells (swap table)

Default voice is a smart person talking, not a company writing. The shorter everyday word wins. Full table; the hot list in SKILL.md is the top twelve.

| Formal | Plain |
|---|---|
| utilize / leverage | use |
| facilitate | help, run |
| implement | build, add, ship |
| prior to | before |
| subsequent to / following | after |
| in order to | to |
| due to the fact that / owing to | because |
| in the event that | if |
| additional | more |
| approximately | about |
| sufficient | enough |
| numerous | many |
| individuals | people |
| commence / initiate | start |
| terminate / cease | stop, end |
| endeavor / attempt | try |
| obtain / acquire | get |
| demonstrate | show |
| ascertain / determine | find out |
| purchase | buy |
| require | need |
| assist | help |
| inquire | ask |
| regarding / with regard to / in relation to | about |
| in the process of | (cut) |
| at this point in time / currently | now |
| a number of | some, several |
| the majority of | most |
| in close proximity to | near |
| on a daily basis | daily, every day |
| has the ability to | can |
| is able to | can |
| it is necessary that | must |
| in spite of the fact that | although |
| for the purpose of | for, to |
| notwithstanding | despite |
| moreover / furthermore / additionally | also, and |
| thus / hence / therefore | so |
| however (sentence-initial, every paragraph) | but, or restructure |

Register guard still applies: technical terms keep their precision, formal deliverables keep their seriousness. `idempotent`, `race condition`, and `p95 latency` never get swapped.

### B8. Rhythm tells

Patterns that read as model-generated even when every word is clean:

1. **The metronome.** Three or four sentences in a row at roughly the same length. Break one.
2. **The punchy-closer paragraph.** Every paragraph ends on a short declarative one-liner. Let some paragraphs end mid-thought.
3. **The parallel pairs.** Two "not X, but Y" contrasts in a row. Cut both, state the claim once.
4. **The dramatic colon.** "The answer is simple: do less." Restate without the reveal.
5. **The list-of-three closer.** "It's faster. It's cleaner. It's done." Pick one.
6. **Repeated openings.** Three sentences in a row starting with the same subject ("She noted... She noted... She filed..."), or the same first two words in three of any five sentences ("Thank you... Thank you... Thank you..."). Merge, change the subject, or open with the action. `verify.sh` reports the five-sentence version as M1, which is Tier A in emails, messages, and personal pieces. Deliberate repetition for rhythm ("She came. She saw.") is voice.
7. **Synonym cycling.** Calling the same thing by three names in one paragraph (the tool, the platform, the solution) to avoid repeating a word. Repeat the word.
8. **The reader-address tic.** "You see, ..." more than once in a piece.
9. **Faux-casual conjunctions.** Sentence-initial "And" or "But" more than twice in six sentences.
10. **Rigid paragraph template.** Topic sentence, three supports, summary sentence, every paragraph. Vary where the point lands.
11. **The dash-substitute leak.** With dashes banned, weaker output substitutes `--`, ` - `, a semicolon, or a comma where the sentence wants a period. The fix is restructuring so no dash impulse exists.

### B9. Punctuation and small typographic tells

| Symbol | Rule |
|---|---|
| `;` semicolon | Avoid in casual prose. Split into two sentences. Fine in code, lists, or formal technical writing. |
| `:` colon for dramatic reveal | Avoid "Here's the truth: [punch line]". State the punch line. A colon before a real list is fine. |
| `( )` parenthetical asides | Cut if they explain something obvious. Keep a real aside. |
| `"..."` scare quotes around normal words | Cut. They read as hedging. |
| Curly quotes “ ” ‘ ’ | Match the target format. Code, terminals, and Markdown sources want straight quotes. Most editors auto-curl, so this is weak alone. |
| Hyphenated pairs after the noun | "a high-quality report" keeps the hyphen; "the report is high quality" drops it. Watch third-party, cross-functional, data-driven, real-time, long-term, end-to-end, decision-making. |
| Oxford comma | Match the user's sample. Don't flip it either way. |

### B10. Opener cliches, sweeping ranges, forced analogies, added idioms, colloquial slop

Opener cliches (cut, open on the subject):

- In today's fast-paced world / In an era of / In the world of / In the ever-evolving landscape of / Now more than ever / In recent years

Audience segmentation and sweeping range (cut, or name the one audience you mean):

- Whether you're a beginner or an expert / Whether you're X or Y, this is for you / From startups to enterprises / From X to Y, everyone is / From the Big Bang to dark matter

Forced analogy (keep only if the comparison maps exactly, and drop the framing verb):

- Think of it like / Imagine if / It's like [everyday thing], but for [domain]
- Near-miss metaphors: a strategy compared to "tuning a guitar" when the analogy doesn't hold. If the metaphor misses even slightly, cut it.

Added idioms (cut unless the source had them). Told to sound casual, a model reaches for a figure of speech the writer never used, and the wording gets more colorful and less like the writer:

- a wash / a mixed bag / hit or miss / a moving target / a lot of moving parts / under the hood / in the weeds / off the table
- took a hit / hit a wall / a big ask / a heavy lift / long story short / boils down to / when push comes to shove
- not rocket science / no silver bullet / back to the drawing board / bang for the buck / the devil is in the details
- climb the ladder / hit the ground running / touch base / wear many hats / go the extra mile / on the same page / a win-win

Say the literal thing: "price is a wash" is "cost doesn't tell you much". "A lot of moving parts" is "five services and two queues". The user's own idioms stay ("go up the ladder" in their draft is theirs), and `verify.sh --voice` skips any idiom already in their draft.

Before:  `Price is a wash across the four, so the caps are where it bites.`
After:   `All four were free, so cost doesn't tell you much. The limit is the caps: 20 a minute, 1,000 a day.`

Colloquial slop (name the actual thing):

- game-changer / no-brainer / secret sauce / deep dive / supercharge / unlock growth / level up / lean into / double down / circle back / move the needle / low-hanging fruit / at scale (figurative)

### B11. Endings, heading echoes, diff-anchored writing, abstraction trap

Summary endings (end on the last new fact instead):

- In conclusion / In summary / To summarize / All in all / Overall, / Ultimately, / At the end of the day / a section-closing sentence that restates the section

Heading echoes:

- A heading followed by a one-line paragraph that restates it before the real content. Cut the echo.

Self-describing layout (the text narrating its own shape instead of saying the thing):

- "The table below compares", "Below is a breakdown of", "This section covers", "This guide walks you through". Cut the line; the table or section speaks for itself.

Diff-anchored writing (documentation and comments describing what the text replaced instead of what it does):

Before:  `This function was added to replace the previous approach of iterating through all items, which caused O(n²) performance.`
After:   `This function uses a hash map for O(1) lookups.`

Mention the previous version only in changelogs, release notes, and migration guides. The author's own teaching comments are their voice and stay.

Abstraction trap (the model has read everything and experienced nothing, so it reaches for the abstract noun):

- comprehensive / foundational / nuanced / landscape / framework / approach / dynamics / considerations / factors / aspects / elements

Fix: name the concrete thing. "A kid's burnt socks lying in the road" beats "the horrors of war".

Portability test (finds the trap at sentence level): if a sentence could move unchanged into another person's, company's or product's piece, it says nothing about this one. Cut it, or replace it with a fact about this subject from the source or the user. Never invent the specific detail to pass the test; the fidelity rule still holds.

### B12. Stock email courtesy

Polite phrases that fill a slot instead of saying something. Weak alone, because people write them too. In a draft Claude wrote, swap each for the real thing or cut it.

| Stock | Instead |
|---|---|
| Thank you for your time and consideration | thank them for the real event, or cut |
| your continued support / your time and support | name what they did |
| Please don't hesitate to reach out | If you have questions, I'm happy to answer them. |
| Should you have any questions | If you have questions |
| at your earliest convenience | by [day], or when you get a chance |
| kindly | please |
| I hope this email finds you well | cut, or a real line about them |
| please be advised / as per our conversation | cut / as we talked about |

---

## 4. Leave alone

Each pattern above describes a default choice, and a person can make any one of them on purpose. Don't touch:

- Text inside a quotation, a title, a proper name, or a passage that discusses the phrase instead of using it
- Code blocks, inline code, commands, paths, URLs, YAML, link targets, data
- Salutations and sign-offs on a letter or comment (they predate chatbots)
- Closing courtesy lines in an email or message the user sends as themselves ("Please let me know if you need anything else from me")
- In the user's own draft (Voice mode): their idioms, intensifiers ("really grateful"), triads ("to be better, to strive for more, and to grow"), long sentences, "a lot", "!!!", and their own send-off lines
- A specific, unusual detail: a real address, an odd quote, "the lawyer who used to work upstairs from my dentist"
- Mixed feelings and unresolved tension: "I think this is mostly good, but it bothers me, and I can't say why"
- Dated, era-bound references: slang, memes, in-jokes that map to a year and a subculture
- A first-person choice the writer can explain, including a hedge that reports real doubt
- A real aside, parenthetical, or self-correction: "(I keep wanting to say 'almost' here, but it really was certain.)"
- The user's own opinions, jokes, and asides. A mechanical scrub that removes every editorializing sentence also removes the only sentences where the writer says what they think. Keep the opinion, drop the staging around it.

Text written before November 30, 2022 was not written by a chatbot. People who judge by feel do little better than chance, and human writing keeps absorbing AI habits. Several tells together are the signal.

---

## 5. Dash replacement cheatsheet

Before:  `The team shipped the feature — three weeks late.`
After:   `The team shipped the feature, three weeks late.`

Before:  `He had one job — and he did it.`
After:   `He had one job. He did it.`

Before:  `The fix was simple — restart the service.`
After:   `The fix was simple. Restart the service.`

Before:  `She knew the answer — or thought she did.`
After:   `She knew the answer, or thought she did.`

Before:  `The launch (originally Q3) — now Q4 — slipped again.`
After:   `The launch, originally Q3 and now Q4, slipped again.`

Before:  `The launch was delayed -- again -- by approval issues.`
After:   `The launch was delayed again, by approval issues.`

Before:  `The launch was delayed - again - by approval issues.`
After:   `The launch was delayed again, by approval issues.`

Before:  `Three signals matter here - speed, cost, and clarity.`
After:   `Three signals matter here: speed, cost, and clarity.` (acceptable when the list follows)
Better:  `Three signals matter here. Speed, cost, clarity.`

Before:  `Vargas — the lead on the project — said the report was final.`
After:   `Vargas, the lead on the project, said the report was final.`

Default reflex when in doubt: period. Two short sentences beat one dash-joined sentence.

---

## 6. Sources

Patterns and priority order in this file draw on:

- Wikipedia, "Signs of AI writing" (WikiProject AI Cleanup), the field guide built from thousands of flagged drafts; sections on -ing riders, inflated significance, copula avoidance, vague association, negative parallelism, rule of three, and formatting tells. CC BY-SA.
- blader/humanizer v3.0.0 (MIT), the executable form of the Wikipedia list; source of the act-on-one-sighting versus weak-alone distinction, the fidelity rule, and the "leave alone" list.
- humansounding.com tells glossary, measured rates per 1,000 words across four models and two human corpora, September 2026.
- E. M. Freeburg, "The Last Fingerprint: How Markdown Training Shapes LLM Prose" (arXiv, 2026), the em dash suppression study.
- Jodie Cook, Forbes, "15 New Giveaway Signs of AI Writing" (May 2026), source of the 2026 vocabulary list.
- Alberto Romero, "10 Signs of AI Writing That 99% of People Miss" (December 2025), source of personified callbacks and the abstraction trap.
- Hardik Pandya, stop-slop (MIT), the original prose layer: false agency, narrator-from-a-distance, rhythm rules, and the five-dimension rubric.
- petergyang/no-ai-slop @ 000650b1 (MIT), `skills/no-ai-slop/SKILL.md` and `eval.md`: the portability test in B11. Idea paraphrased, no text copied.
- 3.4 harvest (2026-12-01, details in NOTICE.md): Dodaios/ste80-humanizer @ dc947575 (certainty kept at the source's strength, buried verbs); blader/humanizer v4.0.0 @ b48c832f (leading with the decision, self-describing layout); Graphite, "AI Tells: Opus 5.5 Update" (October 2026, idea only: "more than just a", "why X matters", "rather than simply", em dashes near zero in Opus 5.5); Anthropic's Claude prompting guide (idea only: use the literal phrase, get short by choosing what to keep); Federal Plain Language Guidelines (public domain, buried verbs).
