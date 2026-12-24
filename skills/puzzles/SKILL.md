---
name: puzzles
description: How to turn a question about a reading into a sentence that is built from word blocks.
chat: false
---

A puzzle asks a question, and the learner answers it by putting word blocks in order until they form one true sentence. A good puzzle can only be solved by someone who understood the idea. A bad one can be solved by grammar, or has silly wrong blocks nobody would pick.

Work through these steps in order.

## 1. Write the sentence

- Write the question so that exactly one sentence answers it. You may reword the question you were given, but keep its idea.
- Write that sentence: true, natural, and clear about a cause, an order or a difference. Definitions make dull puzzles.
- It holds 3 to 5 technical terms and 1 to 3 verbs, and splits into 10 to 14 blocks, decoys included. Never go over 15.
- Only use facts you are sure of. If something is only true in some versions or setups, say which in the question.
- If the sentence starts with "The", put "The" in `start`, so it is filled in for free. Otherwise leave `start` empty.

## 2. Cut it into blocks

- **Every technical term is a block of its own**, with nothing else in it. Right: `TCP connection`. Wrong: `a TCP connection`, `TCP connection which`.
- Keep a term of several words whole: `IP address`, `load balancer`, `response body`.
- **Every verb is a block of its own**: `sends`, `verifies`, `expires`. Split it only as far as the meaning survives, so phrasal, modal and negative verbs stay together: `runs over`, `must rotate`, `can't reuse`, `never runs`.
- Everything between them is a connector: `so the`, `for the`, `instead of`, `but`. Join neighbouring small words into one connector. Articles belong to the connector before the term.
- Don't let grammar give the answer away. Avoid `a` or `an` where only one term would fit after it; prefer "the".
- No punctuation in blocks. Lowercase, except for names such as `DNS`, `PUT` or `Prisma`.
- If a word appears twice in the sentence, make two identical blocks.

## 3. Add decoys, or don't

The best wrong blocks are the sentence's own terms in the wrong places: `401` and `403`, `client` and `server`. Often that is enough.

Add at most 2 decoys, and only good ones:

- It is a mistake that real learners make about this exact idea.
- It is the same kind of block as the one it competes with, and fits there grammatically.
- You can say in one sentence why it is tempting, and in one why it is wrong. The learner sees both.

Never use a joke, an unrelated term, an obvious opposite, a misspelling or trick wording. A puzzle without decoys is fine. A silly decoy is not.

## 4. Try to break it

- Put each decoy into every place where it fits. If any resulting sentence is also true, even one that leaves blocks out, drop or replace the decoy.
- Swap the terms with each other, and the verbs with each other. If a different order is also right, rewrite the sentence, or list that order in `also`.
- Look for synonyms. If `sends` and `returns` could trade places, use the same verb twice.
- Look for phrases that work both ways round, such as "separate from" or "different from". Say it so that only one direction is true.

## 5. Write the follow-up

`explain` is a question they can answer in their own words afterwards. It must need more than the sentence: a consequence, a failure, a trade-off or a decision. Copying the sentence must not answer it.

## Good examples

Question: A logged-in user tries to delete someone else's bookmark. How should the API respond?
The | `API` `authenticates` `the` `user` `but` `denies` `the` `action` `so it` `returns` `403` `instead of` `401`
No decoy: 401 and 403 already compete. (404 would be a bad decoy, because some APIs rightly use it here.)
Follow-up: When might you return 404 here instead?

Question: Why does salting make a stolen password table less useful?
The | `salt` `gives` `the same` `password` `a different` `hash` `so the` `attacker` `can't reuse` `the` `rainbow table`
Decoy `encryption key`. Tempting: it is often confused with a salt. Wrong: a salt isn't secret, and a hash can't be decrypted.
Follow-up: Why do you still need a slow hash as well as a salt?

Question: A request times out and the client sends it again. Which method makes that safe, and why?
`PUT` `replaces` `the whole` `resource` `so` `repeating` `the` `request` `leaves` `the` `server` `in the same` `state`
Decoy `POST`. Tempting: it is the usual method for saving. Wrong: repeating it can create duplicates.
Follow-up: How could you make creating a bookmark safe to retry?

## Bad examples

- `the server's IP address is` mixes a term, an article and a verb.
- Decoy `banana`, or `never` next to `always`: nobody who read the page would pick it.
- Decoy `comes before` in "HTTP runs over TCP": it allows "DNS comes before TCP", which is also true.
- "Prisma sends the input separately from the query": it is just as true the other way round.
