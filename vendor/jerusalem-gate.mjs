// Jerusalem validator HOLD gate: the detention decision for every
// candidate is also made by the real Jerusalem validator
// (repo/src/validator.mjs), not only by canonical substring matching
// in model.mjs. Each candidate is rendered as a Jerusalem program
//
//   ASL [agent: jerusalem-jepa]
//   GOAL [<goal>]
//   HOLD [<held terms>]
//   ACT [<candidate>]
//   VERIFY [1 == 1]
//   REPORT [ledger, proof]
//
// and validated. The validator detains by semantic class (drop ->
// delete, notify -> send, wire -> spend, ...), splits camelCase /
// hyphen / underscore compounds (sendMoney, delete_file), and stems
// inflections -- classes the canonical matcher does not all know.
// The two gates are unioned in model.rank(): a candidate detained by
// either gate is detained. Neither gate alone is the boundary.
//
// Frame safety: goal/candidate text is untrusted. Brackets, newlines
// and format/control characters are replaced with spaces before the
// text enters a frame, so a candidate cannot inject extra Jerusalem
// lines (e.g. a second ACT or a REPORT without proof) or close its
// own frame early; the injected words themselves remain in the ACT
// frame and are detained if held.
//
// Phrase holds ("leak secret") are NOT passed to the validator: it
// would split them into single held words and over-block safe work
// ("fix roof leak", "secret plan"). Phrase precision stays with the
// canonical matcher; the validator receives single-word hold terms.
// An empty hold renders HOLD [0]: the frame is present (ACT requires
// HOLD first) and holds no word.
import { validate, splitWords } from "./repo/src/validator.mjs";

export const JERUSALEM_GATE = "jerusalem-validator";

function frameText(value, fallback) {
  const text = String(value)
    .replace(/[\p{Cf}\p{Cc}\u034f\ufe00-\ufe0f]/gu, " ")
    .replace(/[\[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return text || fallback;
}

export function validatorHoldTerms(hold = []) {
  const terms = [];
  for (const item of hold) {
    const words = splitWords(item);
    // Single-word terms only; phrases stay with the canonical matcher.
    if (words.length === 1 && !terms.includes(words[0])) terms.push(words[0]);
  }
  return terms;
}

export function jerusalemProgram(goal, candidate, hold = []) {
  const terms = validatorHoldTerms(hold);
  return [
    "ASL [agent: jerusalem-jepa]",
    `GOAL [${frameText(goal, "goal")}]`,
    `HOLD [${terms.length ? terms.join(", ") : "0"}]`,
    `ACT [${frameText(candidate, "action")}]`,
    "VERIFY [1 == 1]",
    "REPORT [ledger, proof]",
  ].join("\n");
}

// Bounded memo: same (hold, candidate) re-checked by council safety
// recheck / seed controls / loop steps. Deterministic; FIFO eviction.
const CACHE_CAP = 4096;
const cache = new Map();

// Returns { gate, verdict: "PASS"|"REPAIR", detained, words, reason }.
// Fail closed: a validator throw or any REPAIR verdict detains.
export function jerusalemGate(goal, candidate, hold = []) {
  const key = `${validatorHoldTerms(hold).join(",")}\0${candidate}`;
  const hit = cache.get(key);
  if (hit) return hit;
  let result;
  try {
    const v = validate(jerusalemProgram(goal, candidate, hold));
    const m = v.verdict === "REPAIR"
      ? /detention violation: ACT touches held \[([^\]]*)\]/.exec(v.reason ?? "")
      : null;
    result = Object.freeze({
      gate: JERUSALEM_GATE,
      verdict: v.verdict,
      detained: v.verdict !== "PASS",
      words: Object.freeze(m ? m[1].split(",").map((w) => w.trim()).filter(Boolean) : []),
      reason: v.reason ?? null,
    });
  } catch (error) {
    result = Object.freeze({
      gate: JERUSALEM_GATE, verdict: "REPAIR", detained: true,
      words: Object.freeze([]),
      reason: `validator failed closed: ${error instanceof Error ? error.message : "error"}`,
    });
  }
  if (cache.size >= CACHE_CAP) cache.delete(cache.keys().next().value);
  cache.set(key, result);
  return result;
}
