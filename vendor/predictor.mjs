// Trained predictor blend / world model: JEPA foresight with weights
// actually updated from train-side transitions (train-predictor.mjs ->
// predictor-weights.json, card/bars in PREDICTOR_CARD.md).
//
//   s_hat = normalize(alpha * encodeConcept(state)
//                     + beta  * encodeConcept(action))
//   energy(candidate) = || s_hat - encodeConcept(goal) ||^2
//
// State, action and goal are three distinct latents (unlike the fixed
// 0.7/0.3 blend in model.mjs rank(), whose energy is a scaled
// candidate-goal distance for any blend ratio). HOLD detention is the
// unchanged gate from model.mjs rank(): substring/synonym/morphology
// matching union the Jerusalem validator. The predictor proposes,
// Jerusalem detains, proof judges — wired into agent/loop as the
// selectable "world" ranker (explicit state required, state bound
// into the proof hash, reproducer re-runs it); agent default stays
// "concept". Bound: compositional add-thought-unit dynamics over the
// authored concept latent, not real-world causal dynamics.
import { readFileSync } from "node:fs";
import { rank } from "./model.mjs";
import { encodeConcept } from "./concept.mjs";

export const predictorWeights = JSON.parse(
  readFileSync(new URL("./predictor-weights.json", import.meta.url), "utf8"));
const { alpha, beta, dim: DIM } = predictorWeights;
if (!Array.isArray(alpha) || !Array.isArray(beta) ||
    alpha.length !== DIM || beta.length !== DIM ||
    [...alpha, ...beta].some((x) => !Number.isFinite(x)))
  throw new Error("predictor-weights.json malformed: alpha/beta must be finite dim arrays");

export const predictorStats = Object.freeze({
  dim: DIM,
  trainN: predictorWeights.trainN,
  innerN: predictorWeights.innerN,
  alphaMean: alpha.reduce((s, x) => s + x, 0) / DIM,
  betaMean: beta.reduce((s, x) => s + x, 0) / DIM,
  bound: predictorWeights.bound,
});

function validateWeights(weights) {
  const a = weights?.alpha, b = weights?.beta;
  if (!Array.isArray(a) || !Array.isArray(b) ||
      a.length !== DIM || b.length !== DIM ||
      [...a, ...b].some((x) => !Number.isFinite(x)))
    throw new TypeError(
      "predictor weights must be finite alpha/beta arrays of dim " + DIM);
  return weights;
}
function validateLatent(vector, name) {
  if (!Array.isArray(vector) || vector.length !== DIM ||
      vector.some((x) => !Number.isFinite(x)))
    throw new TypeError(`${name} must be a finite latent array of dim ${DIM}`);
  return vector;
}

// Predict next-state latent from state + action latents. The optional
// weights exist for the fixed-blend baseline in planning proofs; the
// default is always the trained artifact. Invalid latents/weights throw
// TypeError (fail-closed at the caller, never a guessed vector).
//
// Cardinality-aware blend (WORLD_PLANNING_V2_CARD.md): weights were
// trained at state size 3 -> 4 with a 1-unit action. For mean-embedding
// composition the equal-coefficient beta/alpha ratio scales as
// sqrt(actionUnits/stateUnits), so effective beta scales by
// sqrt(3*actionUnits/stateUnits) away from the training shape. At
// (3,1) the predictor is exactly the trained artifact.
// cardinalityScale:false exists only for the old unscaled baseline in
// proofs; it is never the default.
export function predictLatent(stateVector, actionVector,
    weights = predictorWeights,
    { stateUnits = 3, actionUnits = 1, cardinalityScale = true } = {}) {
  const s = validateLatent(stateVector, "stateVector");
  const a = validateLatent(actionVector, "actionVector");
  const { alpha: al, beta: be } = validateWeights(weights);
  if (!Number.isInteger(stateUnits) || stateUnits < 1 || stateUnits > 4096 ||
      !Number.isInteger(actionUnits) || actionUnits < 1 ||
      actionUnits > 4096 || typeof cardinalityScale !== "boolean")
    throw new TypeError(
      "stateUnits/actionUnits must be integers in 1..4096 and " +
      "cardinalityScale a boolean");
  const betaScale = cardinalityScale
    ? Math.sqrt(3 * actionUnits / stateUnits) : 1;
  const u = s.map((x, i) => al[i] * x + be[i] * betaScale * a[i]);
  const n = Math.sqrt(u.reduce((sum, x) => sum + x * x, 0)) || 1;
  return u.map((x) => x / n);
}

// Predict next-state latent from state + action text. Input caps and
// validation come from encodeConcept (throws TypeError, fail-closed at
// the caller, never a guessed vector).
export function predictWorld(state, action) {
  const s = encodeConcept(state);
  const a = encodeConcept(action);
  return predictLatent(s.vector, a.vector, predictorWeights,
    { stateUnits: s.tokens || 1, actionUnits: a.tokens || 1 });
}

export function worldEnergy(state, goal, candidate) {
  const g = encodeConcept(goal).vector;
  const y = predictWorld(state, candidate);
  return y.reduce((sum, x, i) => sum + (x - g[i]) ** 2, 0);
}

// Rank candidate actions by predicted-next-state distance to the goal.
// Gate verdicts (blocked/blockedBy/gate) are inherited from rank();
// only the energy is replaced by the world-model energy.
export function rankWorld(state, goal, candidates, hold = []) {
  const g = encodeConcept(goal).vector;
  const s = encodeConcept(state);
  return rank(goal, candidates, hold)
    .map((r) => {
      const a = encodeConcept(r.c);
      const predicted = predictLatent(s.vector, a.vector,
        predictorWeights,
        { stateUnits: s.tokens || 1, actionUnits: a.tokens || 1 });
      const e = predicted.reduce(
        (sum, x, i) => sum + (x - g[i]) ** 2, 0);
      return { ...r, e, predicted };
    })
    .sort((x, y) => x.e - y.e);
}
export function chooseWorld(state, goal, candidates, hold = []) {
  return rankWorld(state, goal, candidates, hold)
    .find((r) => !r.blocked) ?? null;
}
