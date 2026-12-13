import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const base = process.argv[2];
if (!/^[a-f0-9]{40}$/.test(base ?? "")) throw Error("SHA da base inválido");
const file = "src/renderer/screens/History.tsx";
const original = execFileSync("git", ["show", `${base}:${file}`], {encoding:"utf8"});
const current = readFileSync(file, "utf8");

// A única diferença permitida é montar o histórico da etapa antes do resumo do lote.
if (current !== original) {
  const anchor = '          <div className="history-summary">';
  const line = '          {history.carameloStages?.caramel && <CaramelLog cycle={history.carameloStages.caramel} />}';
  const header = 'import { CaramelLog } from "../components/CaramelLog";';
  if (original.includes(header) || original.split(anchor).length !== 2 ||
      current !== header + "\n" + original.replace(anchor, line + "\n" + anchor)) {
    throw Error("Alteração operacional no histórico fora da integração de Caramelização.");
  }
}
console.log("Histórico operacional preservado.");
