import {parentPort,workerData} from "node:worker_threads";
import {createRuntime} from "./runtime.mjs";
const r=await createRuntime({tools:{}}).run(workerData.program);
parentPort.postMessage({status:r.status,output:r.output,proof:r.proof,reason:r.reason||null});
