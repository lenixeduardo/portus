import {simulate} from "./simulation.mjs";
import {validateProfile} from "./engine.mjs";
try{
 let raw="";for await(const chunk of process.stdin){raw+=chunk;if(raw.length>65536)throw Error("Input too large");}
 const req=JSON.parse(raw);
 const result=req.action==="simulate"?simulate(req.input):req.action==="validateProfile"?validateProfile({...req.input,approved:true}):null;
 if(!result)throw Error("Invalid action");
 process.stdout.write(JSON.stringify(result));
}catch{process.stderr.write("Simulation or profile validation failed");process.exitCode=1;}
