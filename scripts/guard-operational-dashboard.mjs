import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const base = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(base ?? "")) {
  throw new Error("Informe o SHA completo da base para o guard operacional.");
}
const path = "src/renderer/screens/Dashboard.tsx";
let expected = execFileSync("git", ["show", `${base}:${path}`], { encoding: "utf8" });
const actual = readFileSync(path, "utf8");
if (actual === expected) {
  console.log("Guard operacional: Dashboard sem alterações.");
  process.exit(0);
}

// A exceção é restrita à montagem do painel de etapas do caramelo. Qualquer
// outra alteração no Dashboard ainda reprova o guard do piloto de cor.
function permit(before, after) {
  if (expected.split(before).length !== 2) {
    throw new Error(`Âncora do Dashboard alterada: ${before.slice(0, 60)}`);
  }
  expected = expected.replace(before, after);
}
// Permit only the approved family expansion against the current operational baseline.
permit('visibleBatches[0].productName.trim().toLocaleLowerCase("pt-BR") === "caramelo"', 'isCarameloFamily(visibleBatches[0].productName)');
permit('batch.productName.trim().toLocaleLowerCase("pt-BR") === "caramelo"', 'isCarameloFamily(batch.productName)');
expected += '\nfunction isCarameloFamily(name:string):boolean { return /^(caramelo$|corpal(?:\\s|$)|naturcor(?:\\s|$))/i.test(name.trim()); }\n';

if (actual !== expected) {
  console.error("Guard operacional: alteração fora da integração autorizada das etapas do caramelo em Dashboard.tsx.");
  process.exitCode = 1;
} else {
  console.log("Guard operacional: Dashboard preservado; apenas integração das etapas do caramelo detectada.");
}
