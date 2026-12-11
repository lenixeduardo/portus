import { describe, expect, it } from "vitest";
import type { BatchHistory } from "../../shared/ipc";
import { buildBatchPrintHtml } from "../db/traceability-report";

describe("relatório do caramelo por etapa", () => {
  it("separa resultados repetidos e preserva leituras antigas sem atribuição inventada", () => {
    const history: BatchHistory = {
      batch: { id: 1, productId: 1, code: "000123", status: "open", openedAt: "2026-12-09T09:00:00Z",
        productName: "Caramelo", operatorName: "ana", readingsCount: 4 },
      carameloStages: { current: 2, completions: [{ stage: 1, operator: "ana", at: "2026-12-09T09:35:00Z" }] },
      sessions: [{ id: 1, startedAt: "2026-12-09T09:00:00Z", timeoutSeconds: 30, status: "completed",
        operatorLogin: "ana", sectorCode: "PRODUCTION", readings: [
          { id: 1, equipmentId: 1, equipmentName: "pH", slotIndex: -1, valueRaw: "2,30", capturedAt: "2026-12-09T09:10:00Z", carameloStageNumber: 1 },
          { id: 2, equipmentId: 2, equipmentName: "Cor", slotIndex: -1, valueRaw: "0,210", capturedAt: "2026-12-09T10:00:00Z", carameloStageNumber: 2 },
          { id: 3, equipmentId: 2, equipmentName: "Cor", slotIndex: -1, valueRaw: "0,320", capturedAt: "2026-12-09T10:50:00Z", carameloStageNumber: 2 },
          { id: 4, equipmentId: 1, equipmentName: "pH", slotIndex: -1, valueRaw: "2,00", capturedAt: "2026-12-08T09:00:00Z" }
        ] }]
    };
    const html = buildBatchPrintHtml(history);
    expect(html.indexOf("01 · INVERSÃO")).toBeLessThan(html.indexOf("02 · CARAMELIZAÇÃO"));
    expect(html.indexOf("0,210")).toBeLessThan(html.indexOf("0,320"));
    expect(html.indexOf("02 · CARAMELIZAÇÃO")).toBeLessThan(html.indexOf("0,210"));
    expect(html).toContain("LEITURAS ANTERIORES SEM ETAPA ATRIBUÍDA");
    expect(html).toContain("Conclusão: ana");
  });
  it("separa análises feitas após a liberação das leituras antigas", () => {
    const history: BatchHistory = {
      batch: { id: 2, productId: 1, code: "000124", status: "open", openedAt: "2026-12-09T09:00:00Z",
        productName: "Caramelo", operatorName: "ana", readingsCount: 2 },
      carameloStages: { current: 1, finalAnalysisRelease: true, releasedAt: "2026-12-09T10:00:00Z", completions: [] },
      sessions: [{ id: 2, startedAt: "2026-12-09T09:00:00Z", timeoutSeconds: 30, status: "completed",
        operatorLogin: "ana", sectorCode: "PRODUCTION", readings: [
          { id: 5, equipmentId: 1, equipmentName: "pH", slotIndex: -1, valueRaw: "antigo", capturedAt: "2026-12-09T09:30:00Z" },
          { id: 6, equipmentId: 1, equipmentName: "pH", slotIndex: -1, valueRaw: "liberado", capturedAt: "2026-12-09T10:30:00Z" }
        ] }]
    };
    const html = buildBatchPrintHtml(history);
    expect(html.indexOf("ANÁLISE DE LIBERAÇÃO")).toBeLessThan(html.indexOf("liberado"));
    expect(html.indexOf("LEITURAS ANTERIORES SEM ETAPA ATRIBUÍDA")).toBeLessThan(html.indexOf("antigo"));
    expect(html.indexOf("liberado")).toBeLessThan(html.indexOf("LEITURAS ANTERIORES SEM ETAPA ATRIBUÍDA"));
  });
});
