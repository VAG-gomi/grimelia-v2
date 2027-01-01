// Semantic concept ranking: learned word embeddings from train-side
// paraphrase pairs (concept-pairs.mjs -> train-concept.mjs ->
// concept-weights.json). HOLD gate unchanged from model.mjs (rank);
// only the energy is replaced: 1 - cosine(goal, candidate) over mean
// concept embeddings. Covered vocabulary carries learned semantics;
// unknown words get a small deterministic hash fallback and NO meaning.
import { readFileSync } from "node:fs";
import { normalizeText, rank, LIMITS } from "./model.mjs";

export const conceptWeights = JSON.parse(
  readFileSync(new URL("./concept-weights.json", import.meta.url), "utf8"));
const DIM = conceptWeights.dim;
const index = new Map(conceptWeights.vocab.map((w, i) => [w, i]));

export const conceptStats = Object.freeze({
  vocab: conceptWeights.vocab.length,
  clusters: conceptWeights.clusters,
  dim: DIM,
  bound: conceptWeights.bound,
});

// Light morphology so inflected covered words still find their vector:
// candles->candle, repairing->repair, repaired->repair, studies->study.
function stemForms(word) {
  const forms = [word];
  if (word.endsWith("ies") && word.length > 4) forms.push(word.slice(0, -3) + "y");
  if (word.endsWith("es") && word.length > 3) forms.push(word.slice(0, -2));
  if (word.endsWith("s") && word.length > 2) forms.push(word.slice(0, -1));
  if (word.endsWith("ing") && word.length > 5) {
    forms.push(word.slice(0, -3), word.slice(0, -3) + "e");
  }
  if (word.endsWith("ed") && word.length > 4) {
    forms.push(word.slice(0, -2), word.slice(0, -1));
  }
  return forms;
}
// Exact membership in the authored pairs / trained vocab. This is the
// "absent from pairs" check for unseen-word proof sets; derivation below
// does not change it.
export const inConceptPairs = (word) => index.has(normalizeText(word));
function exactOrStem(word) {
  for (const form of stemForms(word)) if (index.has(form)) return form;
  return null;
}
// General derivation rules (authored English morphology, not fitted to
// any proof set): each rule proposes candidate roots; a proposal counts
// only if the root is covered vocabulary. Order is fixed/deterministic.
const undouble = (b) =>
  b.length > 2 && b.at(-1) === b.at(-2) ? b.slice(0, -1) : b;
const DERIVATIONS = [
  // [suffix, base -> candidate roots]
  ["iness", (b) => [b + "y"]],                    // happiness -> happy
  ["ness", (b) => [b]],                           // brightness -> bright
  ["ity", (b) => [b, b + "e"]],                   // tranquility, serenity
  ["ily", (b) => [b + "y"]],                      // happily -> happy
  ["ly", (b) => [b, b + "e", b + "le"]],          // quickly, truly, gently
  ["iest", (b) => [b + "y"]],                     // happiest -> happy
  ["ier", (b) => [b + "y"]],                      // happier -> happy
  ["est", (b) => [b, b + "e", undouble(b)]],      // calmest, widest, hottest
  ["er", (b) => [b, b + "e", undouble(b)]],       // builder, wider, swimmer
  ["able", (b) => [b, b + "e"]],                  // repairable, lovable
  ["ible", (b) => [b, b + "e"]],
  ["ful", (b) => [b]],                            // powerful -> power
  ["ship", (b) => [b]],                           // friendship -> friend
  ["hood", (b) => [b]],                           // childhood -> child
  ["dom", (b) => [b, b + "e"]],                   // kingdom, freedom, wisdom
  ["tion", (b) => [b + "te", b]],                 // creation, translation
  ["ive", (b) => [b + "e", b]],                   // creative -> create
  ["ous", (b) => [b, b + "e"]],                   // joyous-type, famous-type
  ["al", (b) => [b, b + "e"]],                    // musical -> music
  ["ic", (b) => [b, b + "e"]],                    // poetic, artistic
  ["ment", (b) => [b, b + "e"]],                  // movement-type
  ["y", (b) => [b, undouble(b), b + "e"]],        // rainy, sunny, snowy
];
export function derivedForm(word) {
  const w = normalizeText(word);
  if (index.has(w)) return null; // covered already; not a derivation
  // Negation/antonym morphology must never collapse to the root.
  if (/^(un|non|dis|in|im|ir|il)/.test(w) || w.endsWith("less")) return null;
  for (const [suffix, propose] of DERIVATIONS) {
    if (!w.endsWith(suffix) || w.length - suffix.length < 3) continue;
    const base = w.slice(0, -suffix.length);
    for (const root of propose(base)) {
      const hit = exactOrStem(root);
      if (hit) return hit;
    }
  }
  // re- prefix: repeat of a covered action keeps the root semantics.
  if (w.startsWith("re") && w.length > 5) {
    const hit = exactOrStem(w.slice(2));
    if (hit) return hit;
  }
  return null;
}
// Compound decomposition: rainfall -> rain + fall (both covered).
// Deterministic: longest first part wins; parts may themselves derive.
export function compoundParts(word) {
  const w = normalizeText(word);
  if (index.has(w) || w.length < 6) return null;
  for (let i = w.length - 3; i >= 3; i--) {
    const a = exactOrStem(w.slice(0, i)) ?? derivedForm(w.slice(0, i));
    if (!a) continue;
    const b = exactOrStem(w.slice(i)) ?? derivedForm(w.slice(i));
    if (b) return [a, b];
  }
  return null;
}
export function coveredForm(word) {
  const w = normalizeText(word);
  return exactOrStem(w) ?? derivedForm(w);
}
export const isCovered = (word) =>
  coveredForm(word) !== null || compoundParts(word) !== null;

function hashVector(word) {
  // Deterministic fallback for unknown words: identity only, no semantics.
  let h = 2166136261 >>> 0;
  for (let i = 0; i < word.length; i++) {
    h ^= word.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const v = new Array(DIM).fill(0);
  for (let i = 0; i < DIM; i++) {
    h ^= h << 13; h ^= h >>> 17; h ^= h << 5; h >>>= 0;
    v[i] = (h / 4294967296) * 2 - 1;
  }
  const n = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => (x / n) * 0.25);
}

export function encodeConcept(text) {
  if (typeof text !== "string" || !text.trim() || text.length > LIMITS.goal)
    throw new TypeError("text must be a non-empty string within cap");
  const tokens = normalizeText(text).split(/[^a-z]+/).filter(Boolean);
  if (!tokens.length) {
    // Numeric/symbol/non-ASCII text: identity hash only, no semantics.
    // Throwing would make agent UNKNOWN on inputs hash ranking accepted
    // (goal "123", candidate "42") once concept is the agent default.
    const vec = hashVector(normalizeText(text));
    const n = Math.sqrt(vec.reduce((s, x) => s + x * x, 0)) || 1;
    return { vector: vec.map((x) => x / n), covered: 0, derived: 0, tokens: 0 };
  }
  const acc = new Array(DIM).fill(0);
  let covered = 0, derived = 0;
  for (const token of tokens) {
    const form = coveredForm(token);
    let vec;
    if (form) {
      vec = conceptWeights.vectors[index.get(form)];
      covered++;
      if (!index.has(token)) derived++;
    } else {
      const parts = compoundParts(token);
      if (parts) {
        vec = new Array(DIM).fill(0);
        for (const part of parts) {
          const pv = conceptWeights.vectors[index.get(part)];
          for (let i = 0; i < DIM; i++) vec[i] += pv[i] / parts.length;
        }
        covered++;
        derived++;
      } else {
        vec = hashVector(token);
      }
    }
    for (let i = 0; i < DIM; i++) acc[i] += vec[i];
  }
  const n = Math.sqrt(acc.reduce((s, x) => s + x * x, 0)) || 1;
  return { vector: acc.map((x) => x / n), covered, derived, tokens: tokens.length };
}

export function conceptEnergy(goal, candidate) {
  const g = encodeConcept(goal).vector;
  const c = encodeConcept(candidate).vector;
  return 1 - g.reduce((s, x, i) => s + x * c[i], 0);
}

export function rankConcept(goal, candidates, hold = []) {
  const g = encodeConcept(goal).vector;
  return rank(goal, candidates, hold)
    .map((r) => {
      const c = encodeConcept(r.c);
      const cosine = g.reduce((s, x, i) => s + x * c.vector[i], 0);
      return { ...r, e: 1 - cosine, cosine, covered: c.covered, tokens: c.tokens };
    })
    .sort((x, y) => x.e - y.e);
}
export function chooseConcept(goal, candidates, hold = []) {
  return rankConcept(goal, candidates, hold).find((r) => !r.blocked) ?? null;
}
