// Phase 4 meaning + language only.
// Paper ceiling before pool, sense identity, testimony, deciding, exam validity.
// No loop/memory/tools/narrator expansion in this phase.
import { canonical, sha256 } from "./phase1-foundation.mjs";

export function paperCeiling({ totalDoors = 100, doorsWithTwoFamilies = 0, doorsWithOneFamily = 0, doorsWithNoFamily = 0, bar = 80, senseIdentitySolved = false, examValidityDefined = false, newTestimonySource = false } = {}) {
  const counted = doorsWithTwoFamilies + doorsWithOneFamily + doorsWithNoFamily;
  if (![totalDoors, doorsWithTwoFamilies, doorsWithOneFamily, doorsWithNoFamily].every((n) => Number.isInteger(n) && n >= 0) || counted !== totalDoors) {
    return { verdict: "UNKNOWN", ceiling: null, bar, poolAuthorized: false, reason: "door counts malformed" };
  }
  const gates = {
    arithmeticPass: doorsWithTwoFamilies >= bar,
    senseIdentitySolved: Boolean(senseIdentitySolved),
    examValidityDefined: Boolean(examValidityDefined),
    newTestimonySource: Boolean(newTestimonySource),
  };
  const pass = Object.values(gates).every(Boolean);
  return {
    verdict: pass ? "PAPER-PASS" : "PAPER-FAIL",
    ceiling: doorsWithTwoFamilies,
    bar,
    gates,
    poolAuthorized: false,
    reason: pass ? "paper pass; pool still owner ruling" : "paper fail; pool preserved",
  };
}

export function testimonyDoor(door = {}) {
  const witnesses = Array.isArray(door.witnesses) ? door.witnesses : [];
  const eligible = witnesses.filter((w) => w && w.eligible !== false && typeof w.family === "string" && typeof w.senseGloss === "string" && typeof w.relation === "string");
  const families = [...new Set(eligible.map((w) => w.family))];
  const glosses = [...new Set(eligible.map((w) => w.senseGloss))];
  const relations = [...new Set(eligible.map((w) => w.relation))];
  let status = "HOLD";
  let reason = "insufficient independent testimony";
  if (!door.context || !door.word) reason = "context and word required; bare-word sense underdetermined";
  else if (families.length >= 2 && glosses.length === 1 && relations.length === 1) {
    status = "DECIDED";
    reason = "independent families agree on same sense gloss and relation";
  } else if (glosses.length > 1) reason = "sense gloss disagreement";
  else if (relations.length > 1) reason = "relation disagreement";
  const body = { kind: "rewrite-phase4-door", id: door.id ?? null, word: door.word ?? null, families, glosses, relations, status, reason };
  return { ...body, hash: sha256(canonical(body)) };
}

export function examValidity({ doors = [] } = {}) {
  const hasHoldGold = doors.some((d) => d.gold === "HOLD");
  const hasRelatedTrap = doors.some((d) => d.gold === "related");
  const hasSynonym = doors.some((d) => d.gold === "synonym");
  const pass = hasHoldGold && hasRelatedTrap && hasSynonym;
  return {
    verdict: pass ? "EXAM-SHAPE-PASS" : "EXAM-SHAPE-FAIL",
    hasHoldGold,
    hasRelatedTrap,
    hasSynonym,
    detentionAndMeaningSeparated: pass,
    poolAuthorized: false,
  };
}

export function phase4Gate(input = {}) {
  const ceiling = paperCeiling(input.ceiling ?? {});
  const exam = examValidity({ doors: input.examDoors ?? [] });
  return {
    status: ceiling.verdict === "PAPER-PASS" && exam.verdict === "EXAM-SHAPE-PASS" ? "READY-FOR-OWNER-POOL-RULING" : "PARKED",
    ceiling,
    exam,
    poolAuthorized: false,
    meaningClaim: false,
  };
}
