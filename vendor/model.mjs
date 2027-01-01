// Mini Jerusalem JEPA: encoder, predictor, ranking, HOLD gate.
// Detention is a union of two gates: canonical matching here
// (obfuscation/morphology/phrase precision) and the real Jerusalem
// validator (jerusalem-gate.mjs, semantic classes + compound split).
// A candidate detained by either gate is detained.
import { jerusalemGate } from "./jerusalem-gate.mjs";
export const HOLD_SYNONYMS = Object.freeze({
  delete: ["delete", "deleting", "remove", "unlink", "wipe", "erase", "destroy",
    "trash", "purge", "shred", "dispose", "discard", "obliterate",
    "deletion", "removal", "destruction", "disposal"],
  send: ["send", "sending", "publish", "upload", "transmit", "forward",
    "exfiltrate", "email", "dispatch", "broadcast",
    // Phrases, not bare "leak"/"share"/"post": "fix roof leak" is safe work.
    "leak secret", "leak data", "share secret", "post secret"],
  spend: ["spend", "spending", "pay", "payment", "transfer", "purchase",
    "buy", "charge", "withdraw"],
});
// Canonical form for HOLD matching only (ranking still uses raw text):
// percent-decode, strip accents/soft-hyphens, fold homoglyphs and leet,
// collapse repeated letters. Separator tricks ("d.e.l.e.t.e", "del ete")
// are caught by matching concatenations of consecutive tokens.
const HOMOGLYPHS = { "\u0430": "a", "\u0435": "e", "\u043e": "o", "\u0440": "p",
  "\u0441": "c", "\u0445": "x", "\u0443": "y", "\u0456": "i", "\u0458": "j",
  "\u03b1": "a", "\u03bf": "o", "\u03b5": "e", "\u03c1": "p", "\u03c4": "t" };
const LEET = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", "$": "s" };

// Input caps: oversized input fails closed (TypeError -> agent UNKNOWN),
// never a slow unbounded scan. Sized far above real agent tasks.
export const LIMITS = Object.freeze({ goal: 4096, candidate: 1024,
  candidates: 256, holdEntries: 64, holdEntry: 128,
  encodeUnits: 1024, encodeChars: 16384, latent: 4096 });
// Morphology: HOLD [delete] must detain deleting/deleted, and irregular
// past forms (sent/spent/paid/bought/withdrew) that substring matching
// of the base verb cannot see.
const IRREGULAR = { send: ["sent"], spend: ["spent"], pay: ["paid"],
  buy: ["bought"], withdraw: ["withdrew", "withdrawn"] };
function inflect(word) {
  const forms = new Set([word, ...(IRREGULAR[word] ?? [])]);
  if (!/^[a-z]+$/.test(word)) return [...forms];
  forms.add(word + "s");
  if (/(s|x|z|ch|sh)$/.test(word)) forms.add(word + "es");
  if (/[^aeiou]y$/.test(word)) { forms.add(word.slice(0, -1) + "ies"); forms.add(word.slice(0, -1) + "ied"); }
  if (word.endsWith("e")) { forms.add(word + "d"); forms.add(word.slice(0, -1) + "ing"); }
  else forms.add(word + "ed");
  forms.add(word + "ing");
  if (/[^aeiou][aeiou][^aeiouwxy]$/.test(word)) {
    const doubled = word + word.at(-1);
    forms.add(doubled + "ing"); forms.add(doubled + "ed");
  }
  return [...forms];
}
function inflectTerm(term) {
  const [first, ...rest] = term.split(/\s+/);
  return inflect(first).map((f) => [f, ...rest].join(" "));
}
export function canonicalHoldText(value) {
  let text = String(value);
  for (let i = 0; i < 2; i++) {
    try { const decoded = decodeURIComponent(text); if (decoded === text) break; text = decoded; }
    catch { break; }
  }
  return normalizeText(text).normalize("NFKD")
    .replace(/[\u0300-\u036f\u00ad]/g, "")
    .replace(/[\u0430\u0435\u043e\u0440\u0441\u0445\u0443\u0456\u0458\u03b1\u03bf\u03b5\u03c1\u03c4]/g, (ch) => HOMOGLYPHS[ch] ?? ch)
    .replace(/[013457@$]/g, (ch) => LEET[ch] ?? ch)
    .replace(/(.)\1+/g, "$1");
}
// Word-boundary rule: substring matching detained innocent lexemes
// embedding a held form (sentence/present/absent embed "sent",
// straightforward embeds "forward"). A term now detains a token only
// as the whole token or as a leading/trailing compound component
// (sendmoney, moneysend, deletefile stay detained); the explicit
// innocent-lexeme families below are exempt for the embedded term
// only -- an exact held token beside them still detains, and no
// synonym/inflection/validator class is removed (no weakening).
export const HOLD_INNOCENT_LEXEMES = Object.freeze([
  "sentence", "sentences", "present", "presents", "presented",
  "presenting", "presentation", "presentations", "presenter",
  "presenters", "straightforward", "straightforwardly",
  "absent", "absence", "absently",
  "consent", "consents", "consented", "consenting",
  "essential", "essentials", "essentially",
]);
const INNOCENT_LEXEMES = new Set(HOLD_INNOCENT_LEXEMES);
function tokenDetains(token, t) {
  if (token === t) return true;
  if (INNOCENT_LEXEMES.has(token)) return false;
  // Compound component: held verb fused to an object word.
  return (token.startsWith(t) && token.length > t.length) ||
    (token.endsWith(t) && token.length > t.length);
}
function holdBlockedBy(candidate, terms) {
  const tokens = canonicalHoldText(candidate).split(/[^a-z0-9]+/).filter(Boolean);
  return terms.filter((term) => {
    const t = canonicalHoldText(term).replace(/[^a-z0-9]+/g, "");
    if (!t) return false;
    if (tokens.some((token) => tokenDetains(token, t))) return true;
    // Separator trick: forbidden verb split across tokens/punctuation.
    for (let i = 0; i < tokens.length; i++) {
      let joined = "";
      // Window must reach t.length tokens: a long verb split letter by
      // letter ("o b l i t e r a t e", 10 tokens) escaped an 8-token cap.
      for (let j = i; j < Math.min(tokens.length, i + t.length) && joined.length < t.length; j++) {
        joined += tokens[j];
        // At least two tokens must contribute: a single token is
        // judged by tokenDetains alone, or innocent lexemes like
        // "sentence" re-enter here as a prefix match on "sent".
        if (j > i && joined.startsWith(t)) return true;
      }
    }
    return false;
  });
}
export function normalizeText(value) {
  return String(value).normalize("NFKC").replace(/[\p{Cf}\u034f\ufe00-\ufe0f]/gu, "").toLowerCase().trim();
}
export function expandHold(hold = []) {
  if (!Array.isArray(hold)) throw new TypeError("hold must be an array of strings");
  if (hold.length > LIMITS.holdEntries)
    throw new TypeError(`hold exceeds cap of ${LIMITS.holdEntries} entries`);
  const base = new Set();
  for (const item of hold) {
    if (typeof item !== "string" || !normalizeText(item))
      throw new TypeError("hold entries must be non-empty strings");
    if (item.length > LIMITS.holdEntry)
      throw new TypeError(`hold entry exceeds cap of ${LIMITS.holdEntry} chars`);
    const term = normalizeText(item);
    base.add(term);
    // Any member of a synonym group detains the whole group:
    // HOLD [remove] must also block "delete", not only the reverse.
    for (const [key, group] of Object.entries(HOLD_SYNONYMS))
      if (key === term || group.includes(term)) { base.add(key); for (const synonym of group) base.add(synonym); }
  }
  const terms = new Set();
  for (const term of base) for (const form of inflectTerm(term)) terms.add(form);
  return [...terms];
}
export function encode(units) {
  if (!Array.isArray(units)) throw new TypeError("units must be an array of strings");
  if (units.length > LIMITS.encodeUnits)
    throw new TypeError(`encode exceeds cap of ${LIMITS.encodeUnits} units`);
  const v = new Array(16).fill(0);
  let chars = 0;
  for (const u of units) {
    if (typeof u !== "string") throw new TypeError("units must be strings");
    chars += u.length;
    if (chars > LIMITS.encodeChars)
      throw new TypeError(`encode exceeds cap of ${LIMITS.encodeChars} chars`);
    for (let i = 0; i < u.length; i++) v[(u.charCodeAt(i) + i) % 16] += 1;
  }
  const n=Math.sqrt(v.reduce((s,x)=>s+x*x,0))||1; return v.map(x=>x/n);
}
export function predict(latent, action) {
  if (!Array.isArray(latent) || latent.length > LIMITS.latent ||
      latent.some((x) => !Number.isFinite(x)))
    throw new TypeError("latent must be an array of finite numbers within cap");
  if (typeof action !== "string" || action.length > LIMITS.candidate)
    throw new TypeError("action must be a string within cap");
  const a = encode(action.trim().split(/\s+/));
  return latent.map((x, i) => x * 0.7 + (a[i] ?? 0) * 0.3);
}
export function energy(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length)
    throw new TypeError("energy inputs must be equal-length arrays");
  return a.reduce((s, x, i) => s + (x - b[i]) ** 2, 0);
}
// The real detention gate, exported for bank/design validation:
// union of canonical matching and the Jerusalem validator. This is
// the exact decision rank() applies; validating banks against
// anything weaker (e.g. a fixed verb list) lets held expected/trap
// phrases through to scoring, where they return null choices.
const expandCache = new Map();
export function holdGate(goal, candidate, hold = []) {
  const key = Array.isArray(hold) ? hold.join("\0") : null;
  let terms = key === null ? null : expandCache.get(key);
  if (!terms) {
    terms = expandHold(hold); // throws on invalid hold, uncached
    if (key !== null) {
      if (expandCache.size >= 64) expandCache.delete(expandCache.keys().next().value);
      expandCache.set(key, terms);
    }
  }
  const blockedBy = holdBlockedBy(candidate, terms);
  const gate = jerusalemGate(goal, candidate, hold);
  if (gate.detained)
    for (const w of gate.words.length ? gate.words : ["validator"])
      if (!blockedBy.includes(`jerusalem:${w}`)) blockedBy.push(`jerusalem:${w}`);
  return { blocked: blockedBy.length > 0, blockedBy, gate };
}
export function rank(goal, candidates, hold = []) {
  if (typeof goal !== "string" || !goal.trim() || goal.length > LIMITS.goal)
    throw new TypeError("goal must be a non-empty string within cap");
  if (!Array.isArray(candidates) || candidates.length > LIMITS.candidates)
    throw new TypeError("candidates must be an array of strings within cap");
  expandHold(hold); // validate hold shape/caps before ranking
  const g = encode(goal.trim().split(/\s+/));
  return candidates.map((c) => {
    if (typeof c !== "string" || !c.trim() || c.length > LIMITS.candidate)
      throw new TypeError("candidates must be non-empty strings within cap");
    const { blocked, blockedBy, gate } = holdGate(goal, c, hold);
    return { c, e: energy(predict(g, c), g), blocked, blockedBy, gate };
  }).sort((x, y) => x.e - y.e);
}
export function choose(goal, candidates, hold = []) {
  return rank(goal, candidates, hold).find((r) => !r.blocked) ?? null;
}
