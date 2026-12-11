import { getUserOperationalSector } from "../../shared/user-sector";
import { canReopenFinalizedBatch, canSetBatchCompleted, canFinalizeBatch } from "../../shared/batch-permissions";
import { ipcMain } from "electron";
import { hostname } from "node:os";
import { z } from "zod";
import { IPC, type BatchInput, type BatchWithProduct, type ServiceResult } from "../../shared/ipc";
import { getCurrentUser } from "../auth/auth-service";
import {
  checkCentralDatabase,
  getCentralDatabaseMode,
  isCentralDatabaseRequired,
  isCentralDatabaseConfigured,
  centralQuery
} from "../db/central-connection";
import {
  confirmCentralLaboratoryClose,
  confirmCentralProductionClose,
  finalizeCentralBatch,
  forceCentralBatchClose,
  listCentralOpenBatches,
  listCentralAllBatches,
  openCentralBatch,
  reopenCentralBatch,
  setCentralBatchCompleted
} from "../db/central-batches-repo";
import { getCentralProduct, findCentralProductByBarcodePrefix } from "../db/central-products-repo";
import { getCentralBatchHistory } from "../db/central-history-repo";
import { advanceCarameloStage, getCarameloStageState, releaseForFinalAnalysis } from "../db/caramelo-stages-repo";
import { administrativeBatchSchema, closeBatchSchema, createBatchSchema } from "../validation/schemas";
import { compose, requireAuth, validateInput } from "./middleware";

const advanceCarameloStageSchema = closeBatchSchema.extend({ expectedStage: z.number().int().min(1).max(4) });
const reopenBatchSchema = closeBatchSchema.extend({ justification: z.string().trim().max(1000).optional() });

async function auditAdministrativeReason(userId: number, batchId: number, action: string, justification: string): Promise<void> {
  await centralQuery(
    `INSERT INTO portus_audit_log (actor_user_id, station_code, action, resource_type, resource_id, details)
      VALUES ($1, $2, $3, 'batch', $4, jsonb_build_object('justification', $5::text))`,
    [userId, hostname(), action, String(batchId), justification]
  );
}


// Registra a estação que executou o encerramento legado.
async function auditClosingStation(userId: number, batchId: number): Promise<void> {
  await centralQuery(
    `INSERT INTO portus_audit_log (actor_user_id, station_code, action, resource_type, resource_id, details)
     VALUES ($1, $2, 'BATCH_CLOSED', 'batch', $3, '{}'::jsonb)`,
    [userId, hostname(), String(batchId)]
  );
}

const setCompletedSchema = z.object({
  id: z.number().positive("ID do lote deve ser um número positivo"),
  completed: z.boolean()
});

function unavailable<T>(): ServiceResult<T> {
  return { ok: false, error: "Base central indisponível ou não configurada." };
}

export function registerCentralHandlers(): void {
  ipcMain.handle(IPC.centralCarameloStagesGet,
    compose([requireAuth, validateInput(closeBatchSchema)])(
      async (_e, input: { id: number }): Promise<ServiceResult<import("../../shared/ipc").CarameloStageState | null>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
        try {
          const { assertCentralReadAccess } = await import("../db/central-batches-repo");
          await assertCentralReadAccess(user.username, getUserOperationalSector(user));
          return { ok: true, data: await getCarameloStageState(input.id) };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Falha ao consultar etapas." };
        }
      }
    ));

  ipcMain.handle(IPC.centralCarameloStagesAdvance,
    compose([requireAuth, validateInput(advanceCarameloStageSchema)])(
      async (_e, input: z.infer<typeof advanceCarameloStageSchema>): Promise<ServiceResult<import("../../shared/ipc").CarameloStageState>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
        if (user.sectorCode !== "PRODUCTION" && user.sectorCode !== "LABORATORY" && user.role !== "master")
          return { ok: false, error: "Somente Produção ou Laboratório podem concluir uma etapa." };
        try {
          return { ok: true, data: await advanceCarameloStage(input.id, user.id, input.expectedStage) };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Falha ao avançar etapa." };
        }
      }
    ));
  ipcMain.handle(IPC.centralCarameloStagesRelease,
    compose([requireAuth, validateInput(closeBatchSchema)])(
      async (_e, input: { id: number }): Promise<ServiceResult<import("../../shared/ipc").CarameloStageState>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
        if (user.sectorCode !== "PRODUCTION" && user.sectorCode !== "LABORATORY" && user.role !== "master")
          return { ok: false, error: "Somente Produção ou Laboratório podem liberar a análise final." };
        try {
          return { ok: true, data: await releaseForFinalAnalysis(input.id, user.id) };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Falha ao liberar análise final." };
        }
      }
    ));
  ipcMain.handle(IPC.centralStatus, async () => {
    const mode = getCentralDatabaseMode();
    const required = isCentralDatabaseRequired();
    if (!isCentralDatabaseConfigured()) return { configured: false, available: false, required, mode };
    try {
      await checkCentralDatabase();
      return { configured: true, available: true, required, mode };
    } catch (error) {
      return {
        configured: true, available: false, required, mode,
        error: error instanceof Error ? error.message : "Falha ao validar PostgreSQL central."
      };
    }
  });

  ipcMain.handle(
    IPC.centralBatchesListOpen,
    compose([requireAuth])(async (): Promise<BatchWithProduct[]> => {
      const user = getCurrentUser();
      if (!user || !isCentralDatabaseConfigured()) return [];
      return listCentralOpenBatches(user.username, getUserOperationalSector(user));
    })
  );

  ipcMain.handle(
    IPC.centralBatchesListAll,
    compose([requireAuth])(async (): Promise<BatchWithProduct[]> => {
      const user = getCurrentUser();
      if (!user || !isCentralDatabaseConfigured()) return [];
      return listCentralAllBatches(user.username, getUserOperationalSector(user));
    })
  );

  ipcMain.handle(
    IPC.centralHistoryGetBatch,
    compose([requireAuth, validateInput(closeBatchSchema)])(
      async (_e, input: { id: number }): Promise<ServiceResult<import("../../shared/ipc").BatchHistory>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
          try {
          const history = await getCentralBatchHistory(input.id, user.username, getUserOperationalSector(user));
          return history ? { ok: true, data: history } : { ok: false, error: "Lote não encontrado na base central." };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao carregar histórico central." };
        }
      }
    )
  );

  ipcMain.handle(
    IPC.centralBatchesFindByCode,
    compose([requireAuth])(async (_e, code: string, productId?: number): Promise<BatchWithProduct | null> => {
      const user = getCurrentUser();
      if (!user || !isCentralDatabaseConfigured()) return null;
      if (typeof code !== "string" || !code.trim()) throw new Error("Número do lote obrigatório.");
      if (productId != null && (!Number.isSafeInteger(productId) || productId <= 0)) {
        throw new Error("Identificador do produto inválido.");
      }
      const { findCentralBatchByCode } = await import("../db/central-batches-repo");
      return findCentralBatchByCode(code, user.username, getUserOperationalSector(user), productId);
    })
  );

  ipcMain.handle(
    IPC.centralBatchesFindByBarcode,
    compose([requireAuth])(async (_e, barcode: unknown): Promise<ServiceResult<BatchWithProduct | null>> => {
      const user = getCurrentUser();
      if (!user || !isCentralDatabaseConfigured()) return unavailable();
      const digits = typeof barcode === "string" ? barcode.replace(/\D/g, "") : "";
      if (!/^\d{16,}$/.test(digits)) return { ok: false, error: "Etiqueta de lote inválida." };
      try {
        const { findCentralBatchByBarcode } = await import("../db/central-batches-repo");
        const batch = await findCentralBatchByBarcode(digits.slice(0, 12), digits.slice(12),
          user.username, getUserOperationalSector(user));
        return { ok: true, data: batch };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "Não foi possível consultar a etiqueta." };
      }
    })
  );

  ipcMain.handle(
    IPC.centralBatchesCreate,
    compose([requireAuth, validateInput(createBatchSchema)])(
      async (_e, input: BatchInput): Promise<ServiceResult<BatchWithProduct>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
        try {
          const scanned = input.barcodeValue?.trim();
          let product = await getCentralProduct(input.productId);
          if (scanned) {
            const digits = scanned.replace(/\D/g, "");
            if (!/^\d{16,}$/.test(digits)) {
              return { ok: false, error: "Etiqueta inválida: esperado código de produto (12 dígitos) e lote (mínimo 4 dígitos)." };
            }
            if (input.code?.trim() !== digits.slice(12)) return { ok: false, error: "Número do lote diferente do código completo identificado na etiqueta." };
            const { findCentralBatchByBarcode } = await import("../db/central-batches-repo");
            const historical = await findCentralBatchByBarcode(digits.slice(0, 12), digits.slice(12),
              user.username, getUserOperationalSector(user));
            if (historical) return { ok: false, error: "Já existe um lote para esta etiqueta." };
            const identified = await findCentralProductByBarcodePrefix(digits.slice(0, 12));
            if (!identified) return { ok: false, error: "Produto não localizado pelo código de barras. Solicite o cadastro do código no catálogo central." };
            if (product?.id !== identified.id) {
              return { ok: false, error: "Produto divergente do código lido. A criação foi bloqueada." };
            }
          }
          if (!product) return { ok: false, error: "Produto não encontrado no catálogo PostgreSQL." };
          const code = input.code?.trim() || `CENTRAL-${Date.now()}`;
          return { ok: true, data: await openCentralBatch(product.name, product.description, code, user.username, getUserOperationalSector(user)) };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao criar lote na base central." };
        }
      }
    )
  );

  ipcMain.handle(
    IPC.centralBatchesSetCompleted,
    compose([requireAuth, validateInput(setCompletedSchema)])(
      async (_e, input: { id: number; completed: boolean }): Promise<ServiceResult<BatchWithProduct>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
        if (!canSetBatchCompleted(user.role, getUserOperationalSector(user), input.completed)) {
          return { ok: false, error: "Somente operadores autorizados ou Master podem alterar a conclusão." };
        }
          try {
          return {
            ok: true,
            data: await setCentralBatchCompleted(input.id, user.username, getUserOperationalSector(user), input.completed)
          };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao atualizar conclusão do lote." };
        }
      }
    )
  );

  ipcMain.handle(
    IPC.centralBatchesFinalize,
    compose([requireAuth, validateInput(reopenBatchSchema)])(
      async (_e, input: { id: number; justification?: string }): Promise<ServiceResult<BatchWithProduct>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
        if (!canFinalizeBatch(user.role, getUserOperationalSector(user))) {
          return { ok: false, error: "Somente Laboratório ou Master pode finalizar o lote." };
        }
          try {
          const justification = input.justification?.trim() ?? "";
          if (justification.length > 0 && justification.length < 10) return { ok: false, error: "Justificativa obrigatória (mínimo de 10 caracteres)." };
          const reason = justification || "Finalização sem justificativa obrigatória";
          return {
            ok: true,
            data: await finalizeCentralBatch(input.id, user.username, getUserOperationalSector(user)).then(async batch => { await auditAdministrativeReason(user.id, input.id, "BATCH_FINALIZED", reason); return batch; })
          };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao finalizar o lote." };
        }
      }
    )
  );

  ipcMain.handle(
    IPC.centralBatchesConfirmProduction,
    compose([requireAuth, validateInput(closeBatchSchema)])(
      async (_e, input: { id: number }): Promise<ServiceResult<BatchWithProduct>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
          if (user.sectorCode !== "PRODUCTION") {
          return { ok: false, error: "Somente a visão Produção pode registrar esta confirmação." };
        }
        try {
          const batch = await confirmCentralProductionClose(input.id, user.username);
          if (batch.status === "closed") await auditClosingStation(user.id, input.id).catch(error => console.error("Falha ao registrar estação:", error));
          return { ok: true, data: batch };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao confirmar fechamento da Produção." };
        }
      }
    )
  );

  ipcMain.handle(
    IPC.centralBatchesConfirmLaboratory,
    compose([requireAuth, validateInput(closeBatchSchema)])(
      async (_e, input: { id: number }): Promise<ServiceResult<BatchWithProduct>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
          try {
          const batch = await confirmCentralLaboratoryClose(input.id, user.username);
          if (batch.status === "closed") await auditClosingStation(user.id, input.id).catch(error => console.error("Falha ao registrar estação:", error));
          return { ok: true, data: batch };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao confirmar fechamento do Laboratório." };
        }
      }
    )
  );

  ipcMain.handle(
    IPC.centralBatchesForceClose,
    compose([requireAuth, validateInput(reopenBatchSchema)])(
      async (_e, input: { id: number; justification?: string }): Promise<ServiceResult<BatchWithProduct>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
          if (user.role !== "supervisor" && user.role !== "master") return { ok: false, error: "Somente Supervisor ou Master podem finalizar o lote." };
        try {
          const batch = await forceCentralBatchClose(input.id, user.username);
          const justification = input.justification?.trim() ?? "";
          if (justification.length > 0 && justification.length < 10) return { ok: false, error: "Justificativa obrigatória (mínimo de 10 caracteres)." };
          await auditAdministrativeReason(user.id, input.id, "MASTER_BATCH_CLOSED", justification || "Finalização sem justificativa obrigatória");
          return { ok: true, data: batch };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao finalizar o lote." };
        }
      }
    )
  );

  ipcMain.handle(
    IPC.centralBatchesReopen,
    compose([requireAuth, validateInput(reopenBatchSchema)])(
      async (_e, input: { id: number; justification?: string }): Promise<ServiceResult<BatchWithProduct>> => {
        const user = getCurrentUser();
        if (!user || !isCentralDatabaseConfigured()) return unavailable();
        if (!canReopenFinalizedBatch(user.role)) {
          return { ok: false, error: "Somente Supervisor ou Master podem reabrir um lote finalizado." };
        }
          try {
          const justification = input.justification?.trim() ?? "";
          if (justification.length > 0 && justification.length < 10) {
            return { ok: false, error: "Justificativa obrigatória (mínimo de 10 caracteres)." };
          }
          const reason = justification || "Reabertura sem justificativa obrigatória";
          const batch = await reopenCentralBatch(input.id, user.username, getUserOperationalSector(user), reason);
          await auditAdministrativeReason(user.id, input.id, "BATCH_REOPENED", reason);
          return { ok: true, data: batch };
        } catch (error) {
          return { ok: false, error: error instanceof Error ? error.message : "Erro ao reabrir lote." };
        }
      }
    )
  );
}
