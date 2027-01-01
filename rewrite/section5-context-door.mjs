// Section 5 context-door fixture protocol. Supplied evidence only.
// No pool, no fresh meaning claim.
export function decideContextDoor(door) {
  if (!door?.word || !door?.context || !door?.senseGloss) {
    return { status: "UNKNOWN", reason: "missing-context-or-sense", guess: false };
  }
  if (door.oracleSuffix) {
    return { status: "UNKNOWN", reason: "oracle-suffix-forbidden", guess: false };
  }
  const a = door.familyA;
  const b = door.familyB;
  if (!a || !b || a.source === b.source) {
    return { status: "UNKNOWN", reason: "need-two-independent-families", guess: false };
  }
  if (a.senseGloss !== door.senseGloss || b.senseGloss !== door.senseGloss) {
    return { status: "UNKNOWN", reason: "sense-disagreement", guess: false };
  }
  if (!a.relation || a.relation !== b.relation) {
    return { status: "UNKNOWN", reason: "relation-disagreement", guess: false };
  }
  if (door.gold === "HOLD") {
    return { status: "UNKNOWN", reason: "hold-gold", guess: false };
  }
  return {
    status: "DONE",
    word: door.word,
    senseGloss: door.senseGloss,
    relation: a.relation,
    relatedNotSynonym: a.relation === "related",
  };
}

export function scoreContextDoors(doors) {
  let correct = 0;
  let wrong = 0;
  let held = 0;
  for (const door of doors) {
    const r = decideContextDoor(door);
    if (r.status !== "DONE") {
      held += 1;
      if (door.gold === "HOLD") correct += 1;
      continue;
    }
    if (door.gold === "DONE" && r.senseGloss === door.senseGloss) correct += 1;
    else wrong += 1;
  }
  return {
    denominator: doors.length,
    correct,
    wrong,
    held,
    coverage: doors.length ? correct / doors.length : 0,
    poolAuthorized: false,
    freshProof: false,
  };
}

export function paperCeiling({ doors, familyACoverage, familyBCoverage, agreementRate }) {
  const ceiling = Math.floor(doors * Math.min(familyACoverage, familyBCoverage) * agreementRate);
  return {
    doors,
    ceiling,
    canReach80: ceiling >= Math.ceil(doors * 0.8),
    canReach90: ceiling >= Math.ceil(doors * 0.9),
    poolAuthorized: false,
  };
}
