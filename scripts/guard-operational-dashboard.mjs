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
permit(
  'import { CaptureModal } from "../components/CaptureModal";\n',
  'import { CaptureModal } from "../components/CaptureModal";\n' +
  'import { CarameloStages } from "../components/CarameloStages";\n'
);
permit(
  '        onPrint={() => handlePrintBarcode(b)}\n',
  '        onPrint={() => handlePrintBarcode(b)}\n' +
  '        onStageAdvanced={() => void reload()}\n' +
  '        expandStages={isOperational && scannedBatchId === b.id}\n' +
  '        isLaboratoryStageView={isLaboratory}\n'
);
permit(
  '  onCapture,\n  onPrint\n}: {',
  '  onCapture,\n  onPrint,\n  onStageAdvanced,\n  expandStages,\n  isLaboratoryStageView\n}: {'
);
permit(
  '  onPrint: () => void;\n}) {',
  '  onPrint: () => void;\n' +
  '  onStageAdvanced: () => void;\n' +
  '  expandStages: boolean;\n' +
  '  isLaboratoryStageView: boolean;\n}) {'
);
permit(
  '      </div>\n    </article>\n  );\n}\n\nfunction MetaItem',
  '      </div>\n' +
  '      {centralMode && batch.productName.trim().toLocaleLowerCase("pt-BR") === "caramelo" && (\n' +
  '        <CarameloStages batch={batch} canAdvance={canCapture && !isLaboratoryStageView} onCapture={onCapture} onAdvanced={onStageAdvanced} expandInitially={expandStages} />\n' +
  '      )}\n' +
  '    </article>\n  );\n}\n\nfunction MetaItem'
);

if (actual !== expected) {
  console.error("Guard operacional: alteração fora da integração autorizada das etapas do caramelo em Dashboard.tsx.");
  process.exitCode = 1;
} else {
  console.log("Guard operacional: Dashboard preservado; apenas integração das etapas do caramelo detectada.");
}
