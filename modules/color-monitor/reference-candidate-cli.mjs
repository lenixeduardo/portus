import {readFile} from "node:fs/promises";
import {buildReferenceCandidate} from "./reference-candidate.mjs";
const {lots,policy}=JSON.parse(await readFile(process.argv[2],"utf8"));
console.log(JSON.stringify(buildReferenceCandidate(lots,policy),null,2));
