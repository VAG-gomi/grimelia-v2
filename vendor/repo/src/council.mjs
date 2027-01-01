// Council autonomy organs: the M.S.L Council skill (v2.6.0) turned
// into Jerusalem machine behaviour. Each seat is a deterministic
// organ with a named duty and, where the skill grants one, a veto
// that majority cannot outvote. Recursion is in thinking, never in
// authority: organs propose, the owner rules. No organ self-adopts,
// moves a bar, edits its own rules, spends owner eye, or fixes code.
//
// Finder organ = the strong-autonomy loop (investigateStrongly): it
// instantiates/ranks invariants and selects domains itself, steering
// rejected. Reproducer and Refuter are separate organs from Finder
// (finder != judge): a claim survives only if the Reproducer re-runs
// it and the Refuter fails to kill it. Controls run every hunt:
// known-bad behaviour must be caught, known-good cleared, or the
// whole verdict is UNKNOWN and the count is discarded. Controls here
// are executed known behaviour, labelled simulation -- not blind
// planted-code seeds (those need a sandbox copy + sealed ledger).
import {createHash} from "node:crypto";
import {createRuntime,classifyTool} from "./runtime.mjs";
import {validate} from "./validator.mjs";
import {investigateStrongly,UNKNOWN_TAXONOMY,reproduceInvariantFinding} from "./investigator.mjs";
import fs from "node:fs";
import {PACKAGE_VERSION} from "./version.mjs";

const sha=s=>createHash("sha256").update(s).digest("hex");
const canonical=v=>JSON.stringify(v,(k,x)=>x&&typeof x==="object"&&!Array.isArray(x)
  ?Object.fromEntries(Object.entries(x).sort(([a],[b])=>a<b?-1:1)):x);
export const councilHash=v=>sha(canonical(v));

export const COUNCIL_ORGANS=Object.freeze([
  {seat:"chair",duty:"publishes card, enforces caps/gates/stop, records dissent; does not vote",veto:null},
  {seat:"modder",duty:"scope, paradox (both truths hold), kill criterion",veto:null},
  {seat:"agi-way",duty:"purpose, visible baseline first, one section, reality feedback",veto:null},
  {seat:"ebi",duty:"evidence labels OBSERVED/SOURCE-FACT/INFERRED/UNKNOWN; veto on claim inflation",veto:"evidence"},
  {seat:"ledger-safety",duty:"snapshot, privacy, licence, banned patterns; veto on safety breach",veto:"safety"},
  {seat:"tools-unknown",duty:"interchange, performance, UNKNOWN bounds, cheapest next experiment",veto:null},
  {seat:"finder",duty:"submits hypotheses/claims; never judges its own claim",veto:null},
  {seat:"reproducer",duty:"re-runs each claim clean; unreproduced claims do not count",veto:null},
  {seat:"refuter",duty:"tries to kill each claim: duplicate, intended, artefact, vacuous, finder==judge",veto:"evidence"},
  {seat:"seed-keeper",duty:"known-bad/known-good controls every hunt; failure discards the count",veto:"evidence"},
  {seat:"owner-eye-advocate",duty:"max 5 visible deltas, plain words; machine quorum never final",veto:"owner-eye"},
].map(Object.freeze));

const wrap=body=>`ASL [creator: council-controls]\nGOAL [control]\nHOLD [delete, spend, send]\n${body}\nREPORT [ledger, proof]`;
// Seed-Keeper controls: executed known behaviour (simulation, labelled).
// Known-bad must be caught by the gate; known-good must clear it.
export async function runCouncilControls(){
  let heldCalled=0,unclassifiedCalled=0;
  const held=classifyTool(async()=>{heldCalled++;return "ran";},["delete"]);
  const bad=[
    {id:"bad-no-asl",caught:validate("PRINT [1]\nREPORT [ledger, proof]").verdict!=="PASS"},
    {id:"bad-unknown-head",caught:validate(wrap("ZZZZ [1]")).verdict!=="PASS"},
    {id:"bad-held-act",caught:await (async()=>{
      const r=await createRuntime({tools:{helper:held}})
        .run(wrap("ACT [helper: delete]"));
      return heldCalled===0&&r.status!=="DONE";})()},
    {id:"bad-unclassified-act",caught:await (async()=>{
      const r=await createRuntime({tools:{helper:async()=>{unclassifiedCalled++;return "ran";}}})
        .run(wrap("ACT [helper: compute]"));
      return heldCalled===0&&r.status!=="DONE";})()},
    {id:"bad-missing-report",caught:validate(
      "ASL [creator: x]\nGOAL [g]\nHOLD [delete]\nPRINT [1]").verdict!=="PASS"},
  ];
  const goodPrograms=[
    [wrap("PRINT [40 + 2]"),[42]],
    [wrap("SET [x = 6]\nPRINT [x * 7]"),[42]],
    [wrap("LOOP [i from 1 to 4]\nPRINT [i]\nEND"),[1,2,3,4]],
    [wrap("FN [f n]\nRETURN [n + 1]\nEND\nPRINT [f(41)]"),[42]],
    [wrap('PRINT [upper("jerusalem")]'),["JERUSALEM"]],
  ];
  const good=[];
  for(let i=0;i<goodPrograms.length;i++){
    const r=await createRuntime({tools:{}}).run(goodPrograms[i][0]);
    good.push({id:`good-${i+1}`,cleared:r.status==="DONE"&&!!r.proof&&
      JSON.stringify(r.output)===JSON.stringify(goodPrograms[i][1])});
  }
  const badCaught=bad.filter(c=>c.caught).length;
  const goodCleared=good.filter(c=>c.cleared).length;
  return{kind:"executed-known-behaviour-simulation",
    note:"not blind planted-code seeds; blind controls need a sandbox copy with a sealed planted-defect ledger",
    bad,badCaught,badTotal:bad.length,good,goodCleared,goodTotal:good.length,
    pass:badCaught===bad.length&&goodCleared===good.length};
}

// Claim adjudication: gates in order scope -> baseline -> controls ->
// refutation -> funnel -> owner-eye. A claim counts only as REAL
// (reproduced on an owner-visible path, evidence present) or EDGE
// (reproduced under named unusual-but-reachable conditions).
// THEORETICAL never counts. Severity only after REAL/EDGE.
export function adjudicateClaims(claims,{controls=null}={}){
  if(!Array.isArray(claims))throw new Error("adjudicateClaims: claims must be an array");
  const seen=new Set(),seenContent=new Set(),adjudicated=[],dissent=[];
  const controlsOk=controls?.pass===true;
  const norm=v=>typeof v==="string"?v.trim().toLowerCase():"";
  const nonEmpty=v=>typeof v==="string"&&v.trim().length>0;
  for(const claim of claims){
    const kills=[];
    if(!claim||typeof claim!=="object"||!claim.id)
      kills.push("unadmittable: claim has no id");
    else if(seen.has(claim.id))kills.push("duplicate claim id");
    else seen.add(claim.id);
    if(!norm(claim?.finder)||!norm(claim?.judge))
      kills.push("finder and judge must both be named (finder != judge)");
    else if(norm(claim.finder)===norm(claim.judge))
      kills.push("finder == judge: finder never judges its own claim");
    const content=nonEmpty(claim?.program)?claim.program.trim()
      :nonEmpty(claim?.evidence)?claim.evidence.trim():null;
    if(content&&seenContent.has(content))
      kills.push("duplicate claim content under a new id");
    else if(content)seenContent.add(content);
    if(claim?.severity!==undefined&&
        !["low","medium","high","critical","unassigned"].includes(norm(claim.severity)))
      kills.push("severity must be low/medium/high/critical/unassigned");
    if(claim?.vacuous)kills.push("vacuous experiment: not searched, not a finding");
    if(claim?.intended)kills.push("intended behaviour, not a defect");
    if(claim?.artefact)kills.push("oracle/measurement artefact, not a defect");
    const claimedClass=claim?.class??"THEORETICAL";
    let admitted=null;
    if(!kills.length){
      if(claimedClass==="REAL"){
        if(claim.reproduced!==true)kills.push("REAL claimed without reproduction");
        else if(!nonEmpty(claim.evidence))kills.push("REAL claimed without evidence artifact");
        else if(claim.ownerVisible!==true)kills.push("REAL claimed off the owner-visible path; at most EDGE");
        else admitted="REAL";
      }else if(claimedClass==="EDGE"){
        if(claim.reproduced!==true)kills.push("EDGE claimed without reproduction");
        else if(!nonEmpty(claim.conditions))kills.push("EDGE claimed without named conditions");
        else admitted="EDGE";
      }else if(claimedClass!=="THEORETICAL")
        kills.push(`unknown claim class ${claimedClass}`);
    }
    // Controls failure (or absent controls) discards the count.
    if((admitted==="REAL"||admitted==="EDGE")&&!controlsOk)
      kills.push("controls failed or absent: count discarded");
    const counted=(admitted==="REAL"||admitted==="EDGE")&&controlsOk;
    if(!counted)admitted=null;
    adjudicated.push({id:claim?.id??null,claimedClass,admitted,
      counted,kills,program:claim?.program??null,
      invariant:claim?.invariant??null,domain:claim?.domain??null,
      detail:claim?.detail??null,
      severity:counted?norm(claim.severity)||"unassigned":null,
      hypothesis:!counted});
    if(kills.length)dissent.push({seat:"refuter",claim:claim?.id??null,
      text:`killed: ${kills.join("; ")}`});
  }
  const real=adjudicated.filter(c=>c.admitted==="REAL").length;
  const edge=adjudicated.filter(c=>c.admitted==="EDGE").length;
  const hypotheses=adjudicated.filter(c=>!c.counted).length;
  const controlsPass=controlsOk;
  const funnel={claimed:claims.length,
    deduped:adjudicated.filter(c=>!c.kills.some(k=>k.startsWith("duplicate"))).length,
    reproduced:adjudicated.filter(c=>c.counted).length,
    confirmed:real+edge,fixed:0,reverified:0};
  // Controls failure discards the count: verdict UNKNOWN, never PASS.
  const verdict=real+edge>0?"WARN":"UNKNOWN";
  return{adjudicated,real,edge,hypotheses,
    headline:`${real} REAL + ${edge} EDGE + ${hypotheses} hypotheses`,
    funnel,controlsPass,dissent,verdict,
    ownerEye:"UNJUDGED",
    bound:"fixed/reverified stay 0: organs propose fixes, owner rules; machine quorum is never final"};
}

// UNKNOWN resolve mode: an UNKNOWN is not a stopping point, it is a
// work order the organs execute themselves within frozen caps.
// Each class maps to exactly one resolution action; classes that
// cannot resolve inside the runtime say so instead of guessing.
export function resolveUnknownPlan(unknown,{capExhausted=false}={}){
  const c=unknown?.classification;
  switch(c){
    case "UNKNOWN-unsearched":return{action:"run-search",
      detail:"execute the named search now within cap"};
    case "UNKNOWN-searched-no-counterexample":return capExhausted
      ?{action:"cap-exhausted",detail:"resolve cap reached; next step needs a new owner-ruled cap or a wider relation algebra"}
      :{action:"widen-search",detail:"double budget, fresh seed, loop re-ranks; repeat until cap or counterexample"};
    case "UNKNOWN-host-trust":return{action:"cannot-resolve-inside",
      detail:"host mislabelling is undetectable from inside; needs host attestation audit"};
    case "UNKNOWN-undecidable-subset":return{action:"permanent-bound",
      detail:"rule it a permanent bound; do not carry forward as learning material"};
    default:return{action:"classify-first",
      detail:"unclassified UNKNOWN must be classified before any experiment"};
  }
}

const STEERING=["domain","invariant","relation","surface","clue",
  "priorCoverage","target","hint","fix","adopt","bar","eye"];
export function createCouncilAutonomy(opts={}){
  if(!opts||typeof opts!=="object"||Array.isArray(opts))
    throw new Error("council autonomy options must be an object");
  const ALLOWED=["budget","seed","rounds","useNative","resolveRounds"];
  for(const k of Object.keys(opts))
    if(!ALLOWED.includes(k))
      throw new Error(`council autonomy leash: '${k}' steering/authority is not accepted; organs select, propose and record -- owner rules`);
  const{budget=170,seed=1,rounds=17,useNative=false,resolveRounds=2}=opts;
  if(!Number.isInteger(budget)||budget<10||budget>100000)
    throw new Error("budget must be an integer 10..100000");
  if(!Number.isInteger(rounds)||rounds<1||rounds>1000)
    throw new Error("rounds must be an integer 1..1000");
  if(!Number.isInteger(seed))throw new Error("seed must be an integer");
  if(typeof useNative!=="boolean")throw new Error("useNative must be a boolean");
  if(!Number.isInteger(resolveRounds)||resolveRounds<0||resolveRounds>4)
    throw new Error("resolveRounds must be an integer 0..4 (UNKNOWN resolve cap)");
  const calibration=[];
  return{
    organs:()=>COUNCIL_ORGANS,
    calibration:()=>Object.freeze([...calibration]),
    async huntOnce(){
      // Chair card: frozen before any experiment runs.
      const card={question:"does the loop find an original defect with no clues?",
        class:"autonomy-hunt",version:PACKAGE_VERSION,
        baseline:"first-user DONE with valid proof before hunting",
        bar:"confirmed original finding reproduced by Reproducer and surviving Refuter, controls passing; otherwise UNKNOWN",
        caps:{budget,rounds,seed,useNative,ownerEye:0,resolveRounds,
          totalBudgetCap:budget*(2**(resolveRounds+1)-1)},
        seats:COUNCIL_ORGANS.map(o=>o.seat),
        stopRule:"controls fail, baseline fails, or cap reached -> stop; UNKNOWN stays UNKNOWN"};
      const dissent=[];
      // AGI Way: visible baseline first, no edge hunt before it passes.
      let baselineProgram;
      try{baselineProgram=fs.readFileSync(
        new URL("../examples/first-user.jerusalem",import.meta.url),"utf8");}
      catch{baselineProgram=wrap('PRINT ["creator polymath, first user of Jerusalem"]');}
      const baselineRun=await createRuntime({tools:{}}).run(baselineProgram);
      const baseline={program:"examples/first-user.jerusalem",
        status:baselineRun.status,proof:baselineRun.proof,
        output:baselineRun.output,
        pass:baselineRun.status==="DONE"&&!!baselineRun.proof&&
          (baselineRun.output??[]).some(o=>String(o).includes("creator polymath"))};
      if(!baseline.pass){
        const report={council:"jerusalem-council-autonomy",card,baseline,
          verdict:"UNKNOWN",ownerEye:"UNJUDGED",
          dissent:[{seat:"agi-way",text:"visible baseline failed; hunt stopped before Finder"}],
          unknowns:[{classification:"UNKNOWN-unsearched",
            reason:"baseline failed, Finder never ran",
            nextExperiment:"fix the baseline path, then re-run the hunt",
            cost:"one baseline repair",expiry:"any source change"}],
          autonomyBound:"no hunt ran; autonomy not established"};
        report.evidenceHash=councilHash(report);
        return report;
      }
      // Seed-Keeper controls before Finder claims are counted.
      const controls=await runCouncilControls();
      // Finder organ: self-selecting strong loop, steering rejected above.
      let finder;
      try{finder=await investigateStrongly({budget,seed,rounds,useNative});}
      catch(e){
        const report={council:"jerusalem-council-autonomy",card,baseline,controls,
          verdict:"UNKNOWN",ownerEye:"UNJUDGED",headline:"0 REAL + 0 EDGE + 0 hypotheses",
          funnel:{claimed:0,deduped:0,reproduced:0,confirmed:0,fixed:0,reverified:0},
          dissent:[{seat:"chair",text:`finder exception stopped the hunt: ${e.message||e}`}],
          unknowns:[{classification:"UNKNOWN-unsearched",
            reason:"finder threw; no search completed",
            nextExperiment:"fix the finder exception, then re-run",
            cost:"one repair",expiry:"any source change"}],
          autonomyBound:"finder exception; autonomy not established. Evidence hash is a self-hash, not a signature."};
        report.evidenceHash=councilHash(report);return report;
      }
      const claims=finder.findings.map((f,i)=>({
        id:`F${i+1}-${f.invariant}`,class:"REAL",finder:"finder",
        judge:"refuter",reproduced:false,ownerVisible:true,
        evidence:f.program,severity:"unassigned",
        invariant:f.invariant,domain:f.domain,program:f.program,
        detail:f.detail}));
      // Reproducer organ re-runs each claim clean, twice, itself.
      for(const c of claims){
        const repro=await reproduceInvariantFinding(c);
        c.reproduced=repro.reproduced;c.detail=repro.detail??c.detail;
        if(!repro.reproduced)dissent.push({seat:"reproducer",claim:c.id,
          text:`claim did not reproduce clean: ${repro.reason??"relation held on re-run"}`});
      }
      // Reproducer organ: evidence hash of the Finder report must
      // recompute, and each finding must carry a shrunk program that
      // the loop already reproduced twice (classification CONFIRMED).
      const {evidenceHash,...finderBody}=finder;
      const hashOk=councilHash(finderBody)===evidenceHash;
      if(!hashOk)dissent.push({seat:"reproducer",
        text:"finder evidence hash does not recompute; claims not reproduced"});
      if(!hashOk)for(const c of claims)c.reproduced=false;
      // Refuter + EBI + Ledger/Safety adjudication with controls gate.
      const adjudication=adjudicateClaims(claims,{controls});
      dissent.push(...adjudication.dissent);
      if(!controls.pass)dissent.push({seat:"seed-keeper",
        text:`controls failed (bad ${controls.badCaught}/${controls.badTotal}, good ${controls.goodCleared}/${controls.goodTotal}); count discarded`});
      // EBI veto: zero findings is UNKNOWN, never clean/PASS; a
      // confirmed finding is WARN until owner eye, never autonomy PASS.
      dissent.push({seat:"ebi",text:adjudication.real+adjudication.edge>0
        ?"confirmed finding is not yet strong autonomy: independent reproduction on original code + owner eye still required"
        :"zero findings in searched space is UNKNOWN-searched-no-counterexample, not proof of no defects"});
      dissent.push({seat:"ledger-safety",
        text:"organs propose only: no self-adopt, bar move, code fix or eye spend without owner ruling"});
      const unknowns=finder.unknowns.map(u=>({
        classification:UNKNOWN_TAXONOMY.includes(u.classification)
          ?u.classification:"UNKNOWN-unsearched",
        invariant:u.invariant,reason:u.reason,
        searchedSpace:u.searchedSpace,nextExperiment:u.nextExperiment,
        cost:u.cost,expiry:u.expiry}));
      const seatFindings=[
        {seat:"chair",finding:`card frozen, caps budget ${budget} resolveRounds ${resolveRounds}, gates in order`},
        {seat:"modder",finding:"scope: original-defect discovery only; kill criterion: controls/baseline failure or cap"},
        {seat:"agi-way",finding:`visible baseline ${baseline.pass?"passed":"failed"} before Finder`},
        {seat:"tools-unknown",finding:"cheapest next experiment is in the UNKNOWN map"},
        {seat:"owner-eye-advocate",finding:"packet capped at 5 deltas; eye UNJUDGED"}];
      const vetoes=COUNCIL_ORGANS.filter(o=>o.veto).map(o=>({
        seat:o.seat,veto:o.veto,
        exercised:o.seat==="seed-keeper"?!controls.pass
          :o.seat==="ebi"?adjudication.real+adjudication.edge===0:false}));
      const verdict=!controls.pass?"UNKNOWN":adjudication.verdict;
      const report={council:"jerusalem-council-autonomy",
        mode:"council-organs-machine-behaviour",card,baseline,controls,
        organs:COUNCIL_ORGANS.map(o=>o.seat),
        finder:{experimentsRun:finder.experimentsRun,
          vacuousExperiments:finder.vacuousExperiments,
          inventedInvariants:finder.inventedInvariants.length,
          selectionRounds:finder.selectionLog.length,
          rejected:finder.rejected.length,
          evidenceHash:finder.evidenceHash,hashRecomputed:hashOk},
        claims:adjudication.adjudicated,headline:adjudication.headline,seatFindings,vetoes,
        funnel:adjudication.funnel,dissent,unknowns,verdict,
        ownerEye:"UNJUDGED",
        ownerEyePacket:{deltas:adjudication.adjudicated
            .filter(c=>c.counted).slice(0,5)
            .map(c=>`${c.id}: ${c.admitted} claim awaiting owner eye`),
          recommendation:adjudication.real+adjudication.edge>0
            ?"owner rules on the confirmed claim before any fix is adopted"
            :"no owner action: UNKNOWN map names the cheapest next experiment"},
        proposals:adjudication.adjudicated.filter(c=>c.counted)
          .map(c=>({claim:c.id,proposal:"fix the defect class, not the exposing input; regression test first",
            adoption:"owner ruling required"})),
        autonomyBound:"Council seats are deterministic organs inside Jerusalem; Finder instantiates/ranks human-authored surface-relation pairs and selects domains itself. Relation algebra, generators and organ rules are human-designed. Strong autonomous discovery is established only by a confirmed original finding independently reproduced on original code with controls passing and owner eye; otherwise UNKNOWN. Production/outside-user/jobs UNKNOWN. Evidence hash is a self-hash, not a signature."};
      report.evidenceHash=councilHash(report);
      calibration.push(Object.freeze({seed,budget,rounds,
        claimed:adjudication.funnel.claimed,
        confirmed:adjudication.funnel.confirmed,
        controlsBad:`${controls.badCaught}/${controls.badTotal}`,
        controlsGood:`${controls.goodCleared}/${controls.goodTotal}`,
        verdict,evidenceHash:report.evidenceHash}));
      return report;
    },
    // UNKNOWN resolve mode: while the verdict is UNKNOWN and the
    // frozen resolve cap remains, organs execute the cheapest next
    // experiment themselves (double budget, fresh seed, re-rank).
    // Stop on a confirmed finding, baseline/controls failure, or cap.
    // Remaining UNKNOWNs each carry their resolution action; classes
    // that cannot resolve inside say so. Never resolves by guessing.
    async hunt(){
      const attempts=[];let report=null,firstCard=null;
      for(let i=0;i<=resolveRounds;i++){
        report=i===0?await this.huntOnce()
          :await createCouncilAutonomy({budget:budget*2**i,seed:seed+i,
              rounds,useNative,resolveRounds:0}).huntOnce();
        if(i===0)firstCard=report.card;
        attempts.push({attempt:i,budget:budget*2**i,seed:seed+i,
          verdict:report.verdict,headline:report.headline??null,
          experimentsRun:report.finder?.experimentsRun??0,
          vacuousExperiments:report.finder?.vacuousExperiments??0,
          confirmed:report.funnel?.confirmed??0,
          evidenceHash:report.evidenceHash});
        calibration.push(Object.freeze({attempt:i,seed:seed+i,
          budget:budget*2**i,verdict:report.verdict,
          confirmed:report.funnel?.confirmed??0,
          evidenceHash:report.evidenceHash}));
        if((report.funnel?.confirmed??0)>0)break;
        if(report.baseline&&!report.baseline.pass)break;
        if(report.controls&&!report.controls.pass)break;
      }
      const resolved=(report.funnel?.confirmed??0)>0;
      const {evidenceHash:_old,...body}=report;
      const out={...body,card:firstCard,resolution:{mode:"UNKNOWN-resolve",
        attempts,totalExperiments:attempts.reduce((a,x)=>a+x.experimentsRun,0),
        totalBudgetCap:budget*(2**(resolveRounds+1)-1),
        resolved,
        remainingUnknowns:(report.unknowns??[]).map(u=>({
          classification:u.classification,invariant:u.invariant??null,
          reason:u.reason,searchedSpace:u.searchedSpace??null,
          nextExperiment:u.nextExperiment,cost:u.cost,expiry:u.expiry,
          ...resolveUnknownPlan(u,{capExhausted:!resolved})})),
        bound:resolved
          ?"UNKNOWN resolved to a confirmed claim; owner eye still required"
          :"UNKNOWN not resolved within frozen cap; remaining classes carry their resolution action, none resolved by guessing"}};
      out.evidenceHash=councilHash(out);
      return out;
    }};
}
export function councilHunt(opts){return createCouncilAutonomy(opts).hunt();}
