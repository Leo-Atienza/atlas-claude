# The Q&A drill

A project Q&A is spoken, short and follows the rubric. The professor wants to see that each team member understands the work, not that they memorized the README.

## Question families (write some of each into the bank, and ask some of each in chat)

| Family | Shape | Example |
|---|---|---|
| What | "What does X do?" | "What does the order queue do?" |
| How | "Walk me through X." | "Walk me through what happens to one order from the click to the receipt." |
| Why | "Why X and not Y?" | "Why check the stock before taking the payment?" |
| What if | "What happens if you remove / change X?" | "What happens if two people buy the last item at the same time?" |
| Numbers | "Where does that number come from?" | "Why does the cart expire after 30 minutes?" |
| Evidence | "How do you know?" | "How do you know no order is charged twice?" |
| History | "What did you try that didn't work?" | "Why did v1 lose orders?" |
| Contribution | "What did you do?" | "Which part was yours, and what was hard about it?" |
| Trap | A question built on a wrong premise | "You use a cache, so the prices must always be fresh, right?" |

Trap questions test that the learner can push back politely with the right reason. Every trap's model answer starts by correcting the premise.

## Running a drill in chat

1. Ask one question per message, in the professor's voice. No lists of questions.
2. Let the learner answer in their own words. Don't hint before they try.
3. Grade against the code and the map, not against the wording. Say what was right first, then the gap.
4. **Hint ladder** when they're stuck or wrong:
   - Level 1, a nudge toward the concept ("Think about what happens between the stock check and the payment.").
   - Level 2, two or three options to pick from, one line each.
   - Level 3, fill in the blank ("We hold each ____ for 30 minutes.").
   - Then give the full answer, short, and ask a reworded version of the same question later in the session.
5. **Naming is not understanding.** Before marking a concept known, check that the learner can explain it without the jargon, answer it reworded, and give a concrete example from the project.
6. Avoid "Does that make sense?" and "Any questions?". Ask them to say it back or apply it to a new case instead.
7. Record each concept with the teach skill's `review-queue.mjs` (`--record "<concept>" --result correct|wrong`). Start the next session with its due list.

## Answer shape the learner should practice

Point first, then the reason, then the evidence. 2 to 4 sentences. Example:

> "We hold an item for 30 minutes when it goes into a cart. Without that, two people could pay for the last one, and one of them would get a refund and an apology. After we added the hold, double sales went from six in the test run to none, and you can see it in the load test report."

## Things to rehearse out loud

- The whole pipeline in 60 seconds.
- Their own part in 30 seconds.
- The one result they're proudest of and the number behind it.
- One thing that failed, why, and the fix.
- "I didn't write that part, but here's how it works": an honest answer about a teammate's code.
