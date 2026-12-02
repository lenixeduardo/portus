import { BrowserWindow } from "electron";
import { SerialPort } from "serialport";
import { listCentralEquipments } from "../db/central-equipments-repo";
import type { StationIdentity } from "../db/settings-repo";
import { getCentralCaptureTimeoutSeconds, getCentralStationIdentity } from "../db/central-station-settings-repo";
import { insertCaptureErrorLog } from "../db/capture-error-logs-repo";
import { delimiterChars, parseReading } from "./parse";
import { isCentralDatabaseConfigured } from "../db/central-connection";
import { createCentralCaptureSession, finishCentralCaptureSession, getCentralBatchById, insertCentralReading, isSectorCaptureClosed, validateCentralEquipmentMapping } from "../db/central-capture-repo";
import { startModbusPolling } from "./modbus-poller";
import type {
  CaptureEndedEvent,
  CaptureStartResult,
  CaptureStateSnapshot,
  CaptureTickEvent,
  SlotInitState,
  SlotStatus,
  SlotUpdateEvent
} from "../../shared/ipc";
import { IPC } from "../../shared/ipc";
import type { ServiceResult } from "../../shared/ipc";
import type { Equipment } from "../../shared/types";
import { isSafeOperationalRegex } from "../validation/schemas";
import { getCurrentUser, logout } from "../auth/auth-service";
import { logAudit } from "../db/audit-repo";

// Janela de debounce para atualizações visuais por slot (ms).
// Todas as leituras são gravadas no banco imediatamente; apenas a última
// dentro da janela é enviada à UI para evitar flickering.
const UI_DEBOUNCE_MS = 500;

// Limite de buffer por porta (100KB) para evitar acúmulo excessivo em caso de desconexão
const BUFFER_LIMIT_BYTES = 100 * 1024;

// Tempo máximo de espera pela abertura de cada porta antes de marcá-la como erro
// e seguir com a sessão (evita travar a captura caso o driver não responda).
const OPEN_TIMEOUT_MS = 5000;

interface ActiveSlot {
  equipment: Equipment;
  port: SerialPort;
  status: SlotStatus;
  delimiter: string;
  regex: RegExp | null;
  regexInvalid: boolean;
  // Acumula bytes recebidos até encontrar o delimitador de linha.
  buffer: string;
  discardingOverflow?: boolean;
  closing?: boolean;
  // Registra quantas tentativas de abertura foram feitas (para logging)
  openAttempts: number;
  // Registra se este slot usou fallback para porta reserva
  usedFallback: boolean;
  // Registra a porta original que falhou (se usedFallback=true)
  originalPortPath?: string;
  // Conta linhas completas recebidas nesta sessão (para skipFirstReading)
  linesReceived: number;
  // Para slots Modbus: função que interrompe o polling ativo.
  modbusStop?: () => void;
  sharedModbus?: boolean;
  readingAccepted?: boolean;
  pendingViscometerTemperature?: string;
  pendingViscometerSpindle?: string;
}

// Conecta um slot Modbus aos mesmos mecanismos de persistência/UI/log usados pelo
// modo passivo: cada resposta vira uma leitura em `readings`; erros vão para o log de
// captura e acendem o LED vermelho do slot sem interromper o polling.
function startModbusForSlot(slot: ActiveSlot): void {
  const eq = slot.equipment;
  slot.modbusStop = startModbusPolling(slot.port, eq, {
    onReading: ({ valueRaw, valueParsed }) => {
      const sid = sessionId;
      const bid = batchId;
      if (sid === null || bid === null || (eq.singleReadingPerCapture && slot.readingAccepted)) return;

      slot.linesReceived++;
      if ((eq.skipFirstReading || skipFirstReadingForSession) && slot.linesReceived === 1) {
        return;
      }

      slot.readingAccepted = true;
      persistReading({
        batchId: bid,
        equipmentId: eq.id,
        equipmentName: eq.name,
        valueRaw,
        valueParsed,
        captureSessionId: sid,
        parseFailureReason: null,
        parseRegexUsed: null
      });

      slot.status = "receiving";

      if (eq.stopAfterFirstReading) {
        closeSlotAfterFirstReading(eq.slotIndex);
        return;
      }

      scheduleUiBroadcast(eq.slotIndex, {
        slotIndex: eq.slotIndex,
        status: "receiving",
        valueRaw,
        valueParsed: valueParsed ?? undefined,
        timestamp: new Date().toISOString()
      });
    },
    onError: (code, message) => {
      logCaptureError({ slot, severity: "warn", code, message });
      console.warn(`[modbus] ${message}`);
    },
    onStatus: (status) => {
      if (status !== "error") return;
      const s = slots.get(eq.slotIndex);
      if (s && s.status !== "error") {
        s.status = "error";
        broadcast(IPC.captureSlotUpdate, {
          slotIndex: eq.slotIndex,
          status: "error"
        } satisfies SlotUpdateEvent);
      }
    }
  });
}

let sessionId: number | null = null;
let batchId: number | null = null;
let slots: Map<number, ActiveSlot> = new Map();
let timer: NodeJS.Timeout | null = null;
let remaining = 0;
let total = 0;
let skipFirstReadingForSession = false;
let centralCapture = false;
let centralUsername: string | null = null;
let centralSectorCode: "PRODUCTION" | "LABORATORY" = "PRODUCTION";
const pendingCentralWrites = new Set<Promise<void>>();
let centralReadErrors: string[] = [];
interface CaptureCleanupResult { failedReads: number; sessionCloseError: string | null }
let cleanupInFlight: Promise<CaptureCleanupResult> | null = null;

// Timers de debounce de UI por slotIndex
const uiDebounceTimers: Map<number, NodeJS.Timeout> = new Map();

// Slots cuja reconexão já foi tentada nesta sessão (evita loop infinito)
const reconnectAttempted: Set<number> = new Set();

// Slots sendo fechados intencionalmente (cleanup) — suprime trigger de reconexão
const intentionallyClosing: Set<number> = new Set();


function persistReading(input: {
  batchId: number;
  equipmentId: number;
  equipmentName: string;
  valueRaw: string;
  valueParsed: string | null;
  captureSessionId: number;
  parseFailureReason?: string | null;
  parseRegexUsed?: string | null;
}): void {
  if (centralCapture && centralUsername) {
    const username = centralUsername;
    const sectorCode = centralSectorCode;
    const write = insertCentralReading({ ...input, username, sectorCode })
      .then((reading) => {
        if (!reading) throw new Error("O PostgreSQL não confirmou a gravação da leitura.");
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : String(error);
        centralReadErrors.push(message);
        console.error("[central-db] Falha ao registrar leitura:", error);
        logCaptureError({ code: "central_reading_failed", message, rawValue: input.valueRaw });
        throw error;
      });
    pendingCentralWrites.add(write);
    void write.finally(() => pendingCentralWrites.delete(write)).catch(() => undefined);
    return;
  }
  throw new Error("Captura sem conexão central: a leitura não foi gravada.");
}

function logCaptureError(input: {
  slot?: ActiveSlot;
  slotIndex?: number;
  severity?: "warn" | "error";
  code: string;
  message: string;
  rawValue?: string | null;
  context?: Record<string, unknown>;
}): void {
  try {
    void insertCaptureErrorLog({
      batchId,
      captureSessionId: sessionId,
      equipmentId: input.slot?.equipment.id ?? null,
      slotIndex: input.slot?.equipment.slotIndex ?? input.slotIndex ?? null,
      severity: input.severity ?? "error",
      code: input.code,
      message: input.message,
      rawValue: input.rawValue ?? null,
      context: input.context
    }).catch(err => console.error("[central-db] Falha ao registrar erro de captura:", err));
  } catch (err) {
    console.error("[serial] Falha ao gravar log de erro da captura:", err);
  }
}

function broadcast(channel: string, data: unknown): void {
  BrowserWindow.getAllWindows().forEach((w) => {
    if (!w.isDestroyed()) w.webContents.send(channel, data);
  });
}

function clearUiDebounce(slotIndex: number): void {
  const t = uiDebounceTimers.get(slotIndex);
  if (t) {
    clearTimeout(t);
    uiDebounceTimers.delete(slotIndex);
  }
}

function scheduleUiBroadcast(slotIndex: number, event: SlotUpdateEvent): void {
  clearUiDebounce(slotIndex);
  uiDebounceTimers.set(
    slotIndex,
    setTimeout(() => {
      uiDebounceTimers.delete(slotIndex);
      // Não envia se a sessão já encerrou enquanto aguardava o debounce
      if (sessionId !== null) {
        broadcast(IPC.captureSlotUpdate, event);
      }
    }, UI_DEBOUNCE_MS)
  );
}

function isMarteViscometer(slot: ActiveSlot): boolean {
  return /viscos[ií]metro|\bMVD[\s-]*8\b/i.test(slot.equipment.name);
}

function clearViscometerMeasurement(slot: ActiveSlot): void {
  slot.pendingViscometerTemperature = undefined;
  slot.pendingViscometerSpindle = undefined;
}

// Processa uma linha completa: parseia, grava (auditoria de TODAS as leituras)
// e agenda a atualização visual. Cada leitura recebida na janela é persistida.
function handleLine(slot: ActiveSlot, line: string): void {
  let raw = line.trim();
  const viscometer = isMarteViscometer(slot);
  if (viscometer) {
    if (/^(on|off)$/i.test(raw)) {
      clearViscometerMeasurement(slot);
      return;
    }
    if (/^\d{2}:\d{2}:\d{2}(?:\s|$)/.test(raw)) {
      clearViscometerMeasurement(slot);
      // O buffer latin1 preserva 0x9B do MVD-8, 0xB0 e os bytes UTF-8 0xC2 0xB0.
      const match = /^\d{2}:\d{2}:\d{2}\s+([+-]?\d+(?:[.,]\d+)?)\s*(?:(?:\xC2?\xB0|\x9B|\?)C)?$/i.exec(raw);
      slot.pendingViscometerTemperature = match?.[1];
      return;
    }
    if (/^SP\s*:\s*\S+\s+\d+(?:[.,]\d+)?\s*RPM\s*$/i.test(raw)) {
      if (slot.pendingViscometerSpindle) clearViscometerMeasurement(slot);
      slot.pendingViscometerSpindle = raw;
      return;
    }
    const result = /^(\d+(?:[.,]\d+)?\s*%)\s*([+-]?\d+(?:[.,]\d+)?\s*cP)$/i.exec(raw);
    if (!result) return;
    const temperature = slot.pendingViscometerTemperature;
    const spindle = slot.pendingViscometerSpindle;
    clearViscometerMeasurement(slot);
    if (!spindle) return;
    raw = temperature === undefined
      ? spindle + " | " + raw
      : `TEMP: ${temperature}°C\n${spindle}\n${result[1]} | ${result[2]}`;
  }
  const sid = sessionId;
  const bid = batchId;
  if (!raw || sid === null || bid === null || slot.status === "completed" || (slot.equipment.singleReadingPerCapture && slot.readingAccepted)) return;

  slot.linesReceived++;

  const eq = slot.equipment;

  if ((eq.skipFirstReading || skipFirstReadingForSession) && slot.linesReceived === 1) {
    console.log(`[serial] Primeira linha ignorada (slot ${eq.slotIndex}, skipFirstReading) raw="${raw}"`);
    return;
  }
  const { parsed, failureReason } = viscometer
    ? { parsed: raw, failureReason: null }
    : parseReading(raw, slot.regex, slot.regexInvalid);

  if (failureReason) {
    logCaptureError({
      slot,
      severity: failureReason === "no_match" ? "warn" : "error",
      code: failureReason,
      message:
        failureReason === "no_match"
          ? `Parsing sem match (slot ${eq.slotIndex}, regex="${eq.parseRegex}", raw="${raw}")`
          : `Regex inválida (slot ${eq.slotIndex}, regex="${eq.parseRegex}")`,
      rawValue: raw,
      context: { regex: eq.parseRegex }
    });
  }

  if (failureReason === "no_match") {
    console.warn(
      `[serial] Parsing sem match (slot ${eq.slotIndex}, regex="${eq.parseRegex}", raw="${raw}")`
    );
  } else if (failureReason === "invalid_regex") {
    console.error(`[serial] Regex inválida (slot ${eq.slotIndex}, regex="${eq.parseRegex}")`);
  }

  if (failureReason) return; // leituras inválidas não consomem a cota do slot
  slot.readingAccepted = true;
  persistReading({
    batchId: bid,
    equipmentId: eq.id,
    equipmentName: eq.name,
    valueRaw: raw,
    valueParsed: parsed,
    captureSessionId: sid,
    parseFailureReason: failureReason,
    parseRegexUsed: eq.parseRegex ?? null
  });

  slot.status = "receiving";

  if (eq.stopAfterFirstReading) {
    closeSlotAfterFirstReading(eq.slotIndex);
    return;
  }

  const event: SlotUpdateEvent = {
    slotIndex: eq.slotIndex,
    status: "receiving",
    valueRaw: raw,
    valueParsed: parsed ?? undefined,
    timestamp: new Date().toISOString()
  };
  scheduleUiBroadcast(eq.slotIndex, event);
}

// Consome o buffer do slot extraindo todas as linhas completas delimitadas.
function drainBuffer(slot: ActiveSlot): void {
  let idx: number;
  while ((idx = slot.buffer.indexOf(slot.delimiter)) >= 0) {
    const line = slot.buffer.slice(0, idx);
    slot.buffer = slot.buffer.slice(idx + slot.delimiter.length);
    if (slot.discardingOverflow) {
      slot.discardingOverflow = false;
    } else if (line.length > BUFFER_LIMIT_BYTES) {
      logBufferOverflow(slot);
    } else {
      handleLine(slot, line);
    }
    if (slot.status === "completed") {
      slot.buffer = "";
      return;
    }
  }
  // Keep a delimiter prefix so CRLF split between chunks can resynchronize.
  let prefix = "";
  for (let length = slot.delimiter.length - 1; length > 0; length--) {
    const candidate = slot.delimiter.slice(0, length);
    if (slot.buffer.endsWith(candidate)) { prefix = candidate; break; }
  }
  if (!slot.discardingOverflow && slot.buffer.length - prefix.length > BUFFER_LIMIT_BYTES) {
    logBufferOverflow(slot);
    slot.discardingOverflow = true;
  }
  if (slot.discardingOverflow) slot.buffer = prefix;
}

function logBufferOverflow(slot: ActiveSlot): void {
  clearViscometerMeasurement(slot);
  logCaptureError({ slot, code: "serial_buffer_overflow", message: `Linha serial excedeu o limite de ${BUFFER_LIMIT_BYTES} bytes e foi descartada.`, context: { limitBytes: BUFFER_LIMIT_BYTES } });
}

function consumeSerialData(slot: ActiveSlot, chunk: Buffer): void {
  if (sessionId === null || cleanupInFlight || slot.closing || slot.status === "completed") return;
  // latin1 preserves bytes one-to-one, so string length is the byte length.
  const incoming = chunk.toString("latin1");
  // Aceita CR isolado como terminador para instrumentos configurados em LF.
  // CRLF permanece suportado, inclusive quando dividido entre chunks.
  if (slot.delimiter === "\n") {
    slot.buffer += incoming;
    slot.buffer = slot.buffer.replace(/\r\n/g, "\n");
    // Não tratar CR no final como linha completa antes do próximo chunk,
    // pois pode ser a primeira metade de um CRLF.
    if (!slot.buffer.includes("\n") && slot.buffer.endsWith("\r")) {
      return;
    }
    slot.buffer = slot.buffer.replace(/\r(?=[^\n])/g, "\n");
  } else {
    slot.buffer += incoming;
  }
  drainBuffer(slot);
}

function cleanup(reason: "completed" | "cancelled"): Promise<CaptureCleanupResult> {
  if (cleanupInFlight) return cleanupInFlight;
  cleanupInFlight = performCleanup(reason).finally(() => { cleanupInFlight = null; });
  return cleanupInFlight;
}

async function performCleanup(reason: "completed" | "cancelled"): Promise<CaptureCleanupResult> {
  const captureOwner = centralUsername;
  const completedSessionId = sessionId;
  if (timer) {
    clearInterval(timer);
    timer = null;
  }

  // Interrompe pollers Modbus antes de qualquer flush/fechamento de porta.
  slots.forEach((slot) => {
    slot.closing = true;
    if (slot.modbusStop) {
      slot.modbusStop();
      slot.modbusStop = undefined;
    }
  });

  // Flush de linhas parciais ainda no buffer (sem delimitador final) antes de
  // fechar — evita perder a última leitura recebida junto do timeout.
  slots.forEach((slot) => {
    const tail = slot.buffer;
    slot.buffer = "";
    if (!slot.discardingOverflow && slot.status !== "completed" && tail.trim()) handleLine(slot, tail);
  });

  // Cancela todos os debounces pendentes antes de fechar
  uiDebounceTimers.forEach((t) => clearTimeout(t));
  uiDebounceTimers.clear();

  // Aguarda o fechamento efetivo de todas as portas antes de liberar a sessão,
  // evitando colisão de handle COM ao reabrir numa nova captura (reentrância).
  const closes: Promise<void>[] = [];
  const closingPorts = new Set<SerialPort>();
  slots.forEach((slot, slotIndex) => {
    if (slot.port.isOpen && !closingPorts.has(slot.port)) {
      closingPorts.add(slot.port);
      intentionallyClosing.add(slotIndex);
      closes.push(
        new Promise<void>((resolve) => {
          try {
            slot.port.close(() => resolve());
          } catch {
            resolve();
          }
        })
      );
    }
  });
  await Promise.all(closes);

  slots.clear();
  reconnectAttempted.clear();

  // Uma leitura central é assíncrona. Aguarde todas as gravações iniciadas
  // antes de encerrar a sessão para não produzir relatórios incompletos.
  await Promise.allSettled([...pendingCentralWrites]);
  // Inclui falhas de escritas que já finalizaram e saíram de pendingCentralWrites.
  const failedCentralWrites = centralReadErrors.length;
  if (failedCentralWrites > 0) {
    console.error(`[central-db] ${failedCentralWrites} leitura(s) não puderam ser persistidas antes do encerramento.`);
  }
  pendingCentralWrites.clear();

  let sessionCloseError: string | null = null;
  if (sessionId !== null) {
    if (centralCapture && centralUsername) {
      try {
        await finishCentralCaptureSession(
          sessionId,
          centralUsername,
          centralSectorCode,
          failedCentralWrites > 0 ? "cancelled" : reason === "completed" ? "completed" : "cancelled"
        );
      } catch (error) {
        sessionCloseError = error instanceof Error ? error.message : String(error);
        console.error("[central-db] Falha ao encerrar sessão:", error);
      }
    }
  }

  sessionId = null;
  batchId = null;
  remaining = 0;
  total = 0;
  skipFirstReadingForSession = false;
  centralCapture = false;
  centralUsername = null;
  centralSectorCode = "PRODUCTION";
  pendingCentralWrites.clear();
  centralReadErrors = [];

  // Não reportar conclusão quando alguma leitura ou o encerramento falhou.
  const finalReason = failedCentralWrites > 0 || sessionCloseError ? "cancelled" : reason;
  const authenticatedUser = getCurrentUser();
  if (finalReason === "completed" && captureOwner && authenticatedUser?.username === captureOwner) {
    // A sessao e encerrada mesmo quando o modal foi desmontado ou perdeu o
    // evento IPC. Aguarda gravacoes e fechamento do banco antes do logout.
    logout();
    // Uma falha de auditoria nao pode restaurar/manter a sessao autenticada.
    void logAudit({
      actorUserId: authenticatedUser.id, action: "auth.logout", resourceType: "session",
      resourceId: completedSessionId ?? undefined, details: { reason: "capture_completed" }
    }).catch(error => console.error("[auth] Falha na auditoria do logout automatico:", error));
  }
  const event: CaptureEndedEvent = {
    reason: finalReason,
    ...(sessionCloseError ? { error: "Encerramento no PostgreSQL falhou: " + sessionCloseError }
      : failedCentralWrites > 0 ? { error: failedCentralWrites + " leitura(s) nao foram gravadas no PostgreSQL." } : {})
  };
  broadcast(IPC.captureEnded, event);
  return { failedReads: failedCentralWrites, sessionCloseError };
}

// Tenta reabrir uma porta que fechou inesperadamente durante a sessão.
// Apenas uma tentativa por slot por sessão. Como o listener de dados está
// ligado diretamente à porta, ele permanece válido após a reabertura.
function attemptReconnect(slotIndex: number): void {
  if (sessionId === null) return;
  const slot = slots.get(slotIndex);
  if (!slot) return;
  if (isMarteViscometer(slot)) {
    clearViscometerMeasurement(slot);
    slot.buffer = "";
    slot.discardingOverflow = false;
  }
  if (reconnectAttempted.has(slotIndex)) return;
  reconnectAttempted.add(slotIndex);

  console.log(`[serial] Porta ${slot.equipment.portPath} (slot ${slotIndex}) fechou inesperadamente. Tentando reconexão...`);

  slot.port.open((err) => {
    if (err) {
      logCaptureError({
        slot,
        code: "serial_reconnect_failed",
        message: `Reconexão falhou (slot ${slotIndex}, porta ${slot.equipment.portPath}): ${err.message}`,
        context: { portPath: slot.equipment.portPath }
      });
      console.error(`[serial] Reconexão falhou (slot ${slotIndex}, porta ${slot.equipment.portPath}):`, err.message);
      slot.status = "error";
      broadcast(IPC.captureSlotUpdate, { slotIndex, status: "error" } satisfies SlotUpdateEvent);
    } else {
      console.log(`[serial] Reconexão bem-sucedida (slot ${slotIndex}, porta ${slot.equipment.portPath})`);
      slot.status = "open";
      broadcast(IPC.captureSlotUpdate, { slotIndex, status: "open" } satisfies SlotUpdateEvent);
    }
  });
}

function closeSlotAfterFirstReading(slotIndex: number): void {
  const slot = slots.get(slotIndex);
  if (!slot || slot.status === "completed") return;

  if (slot.modbusStop) {
    slot.modbusStop();
    slot.modbusStop = undefined;
  }

  const otherUsers = [...slots.values()].some(other => other !== slot && other.port === slot.port && other.status !== "completed" && !other.closing);
  if (!otherUsers) intentionallyClosing.add(slotIndex);

  const pending = uiDebounceTimers.get(slotIndex);
  if (pending) {
    clearTimeout(pending);
    uiDebounceTimers.delete(slotIndex);
  }

  slot.status = "completed";
  broadcast(IPC.captureSlotUpdate, { slotIndex, status: "completed" } satisfies SlotUpdateEvent);

  if (slot.port.isOpen && !otherUsers) {
    slot.port.close((err) => {
      if (err) {
        console.warn(`[serial] Erro ao fechar slot ${slotIndex} após 1ª leitura:`, err.message);
      }
    });
  }
  console.log(`[serial] Slot ${slotIndex} encerrado após primeira leitura (stopAfterFirstReading).`);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function openPortWithRetry(
  port: SerialPort,
  slot: ActiveSlot,
  openTimeoutMs: number
): Promise<boolean> {
  const maxRetries = 3;
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    slot.openAttempts = attempt + 1;
    const success = await new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (result: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeoutId);
        resolve(result);
      };

      const timeoutId = setTimeout(() => {
        logCaptureError({
          slot,
          code: "serial_open_timeout",
          message: `Timeout ao abrir porta (slot ${slot.equipment.slotIndex}, ${port.path}, tentativa ${attempt + 1})`,
          context: { portPath: port.path, attempt: attempt + 1, openTimeoutMs }
        });
        console.error(`[serial] Timeout ao abrir porta (slot ${slot.equipment.slotIndex}, ${port.path}, tentativa ${attempt + 1})`);
        finish(false);
      }, openTimeoutMs);

      port.open((err) => {
        if (err) {
          logCaptureError({
            slot,
            code: "serial_open_failed",
            message: `Falha ao abrir porta (slot ${slot.equipment.slotIndex}, ${port.path}, tentativa ${attempt + 1}): ${err.message}`,
            context: { portPath: port.path, attempt: attempt + 1 }
          });
          console.error(`[serial] Falha ao abrir porta (slot ${slot.equipment.slotIndex}, ${port.path}, tentativa ${attempt + 1}):`, err.message);
          finish(false);
        } else {
          finish(true);
        }
      });
    });

    if (success) {
      return true;
    }

    if (attempt < maxRetries - 1) {
      await sleep(100 * Math.pow(2, attempt)); // exponential backoff
    }
  }
  return false;
}

export function isActive(): boolean {
  return sessionId !== null;
}

export function getState(): CaptureStateSnapshot {
  const slotStates: SlotInitState[] = [];
  slots.forEach((slot) => {
    slotStates.push({
      slotIndex: slot.equipment.slotIndex,
      equipmentId: slot.equipment.id,
      name: slot.equipment.name,
      status: slot.status
    });
  });
  slotStates.sort((a, b) => a.slotIndex - b.slotIndex);
  return { active: isActive(), batchId, sessionId, remaining, total, skipFirstReading: skipFirstReadingForSession, slots: slotStates };
}

export async function startCapture(
  targetBatchId: number,
  equipmentIds?: number[],
  username?: string,
  sectorCode: "PRODUCTION" | "LABORATORY" = "PRODUCTION",
  simulated = false,
  wavelengthNm?: number
): Promise<ServiceResult<CaptureStartResult>> {
  if (isActive()) {
    return { ok: false, error: "Já existe uma captura em andamento." };
  }

  if (!Number.isInteger(targetBatchId)) {
    return { ok: false, error: "Lote inválido." };
  }
  if (!isCentralDatabaseConfigured() || !username) {
    return { ok: false, error: "PostgreSQL central obrigatório: captura local está desabilitada." };
  }
  centralCapture = true;
  centralUsername = username;
  centralSectorCode = sectorCode;

  const centralBatch = await getCentralBatchById(targetBatchId);
  if (!centralBatch) return { ok: false, error: "Lote não encontrado no PostgreSQL central." };
  if (centralBatch.status !== "open") {
    return { ok: false, error: "O lote já foi finalizado e não aceita novas leituras." };
  }
  if (isSectorCaptureClosed(centralBatch, sectorCode)) {
    return { ok: false, error: "O setor já confirmou as leituras deste lote." };
  }

  let stationIdentity: StationIdentity;
  let equipments: Equipment[];
  let timeoutSeconds: number;
  try {
    stationIdentity = await getCentralStationIdentity();
    // Não permite atribuir a leitura a setor diferente do da estação física.
    if (stationIdentity.sectorCode !== sectorCode) {
      return { ok: false, error: "Setor da captura não corresponde ao setor configurado nesta máquina." };
    }
    const allEquipments = await listCentralEquipments();
    equipments = allEquipments.filter(
      e => e.enabled && (equipmentIds == null || equipmentIds.includes(e.id))
    );
    if (equipments.length === 0) {
      return { ok: false, error: "Nenhum equipamento habilitado configurado no PostgreSQL." };
    }
    const missing = await validateCentralEquipmentMapping(equipments.map(e => e.id));
    if (missing.length) {
      return { ok: false, error: "IDs de equipamentos não mapeados no PostgreSQL: " + missing.join(", ") };
    }
    timeoutSeconds = await getCentralCaptureTimeoutSeconds();
  } catch (error) {
    return { ok: false, error: "Falha ao carregar captura central: " + (error instanceof Error ? error.message : String(error)) };
  }

  const spectrometer = equipments.find(eq => eq.code === "ESPECTROFOTOMETRO");
  if (spectrometer && !simulated && (wavelengthNm == null || !Number.isFinite(wavelengthNm) || wavelengthNm < 0 || wavelengthNm > 1500)) {
    return { ok: false, error: "Informe um comprimento de onda de 0 a 1500 nm." };
  }
  const session = await createCentralCaptureSession(
    targetBatchId, timeoutSeconds, username, sectorCode, stationIdentity,
    spectrometer && wavelengthNm != null ? { equipmentId: spectrometer.id, nm: wavelengthNm } : undefined
  );
  centralReadErrors = [];
  sessionId = session.id;
  batchId = targetBatchId;
  remaining = timeoutSeconds;
  total = timeoutSeconds;
  skipFirstReadingForSession = false;

  const initSlots: SlotInitState[] = [];
  const openPromises: Promise<void>[] = [];

  // A simulação valida lote, usuário, permissões, catálogo central e cria uma
  // sessão real, mas não depende de portas COM físicas. Os slots virtuais são
  // mantidos no mesmo mapa usado por injectManualReading(), de modo que as
  // leituras simuladas percorrem parsing, persistência, UI e encerramento reais.
  if (simulated) {
    for (const eq of equipments) {
      let regex: RegExp | null = null;
      let regexInvalid = false;
      if (eq.parseRegex) {
        try {
          if (!isSafeOperationalRegex(eq.parseRegex)) throw new Error("unsafe regex");
          regex = new RegExp(eq.parseRegex);
        } catch {
          regexInvalid = true;
        }
      }
      const virtualPort = {
        isOpen: false,
        close: (callback?: (error?: Error | null) => void) => callback?.(null)
      } as unknown as SerialPort;
      slots.set(eq.slotIndex, {
        equipment: eq,
        port: virtualPort,
        status: "open",
        delimiter: delimiterChars(eq.lineDelimiter),
        regex,
        regexInvalid,
        buffer: "",
        openAttempts: 0,
        usedFallback: false,
        linesReceived: 0
      });
      initSlots.push({
        slotIndex: eq.slotIndex,
        equipmentId: eq.id,
        name: eq.name,
        status: "open"
      });
    }
  } else for (const eq of equipments) {
    const existingModbus = eq.protocol === "modbus_rtu"
      ? [...slots.values()].find(other => other.equipment.protocol === "modbus_rtu" && other.equipment.portPath.toUpperCase() === eq.portPath.toUpperCase())
      : undefined;
    let port: SerialPort;
    try {
      port = existingModbus?.port ?? new SerialPort({
        path: eq.portPath,
        baudRate: eq.baudRate,
        dataBits: eq.dataBits,
        stopBits: eq.stopBits,
        parity: eq.parity,
        autoOpen: false
      });
    } catch (err) {
      logCaptureError({
        slotIndex: eq.slotIndex,
        code: "serial_port_create_failed",
        message: `Falha ao criar porta para slot ${eq.slotIndex} (${eq.portPath}): ${(err as Error).message}`,
        context: { equipmentId: eq.id, portPath: eq.portPath }
      });
      console.error(`[serial] Falha ao criar porta para slot ${eq.slotIndex} (${eq.portPath}):`, (err as Error).message);
      initSlots.push({ slotIndex: eq.slotIndex, equipmentId: eq.id, name: eq.name, status: "error" });
      continue;
    }

    // Pré-compila a regex uma vez por equipamento (em vez de por linha).
    let regex: RegExp | null = null;
    let regexInvalid = false;
    if (eq.parseRegex) {
      try {
        if (!isSafeOperationalRegex(eq.parseRegex)) throw new Error("unsafe regex");
        regex = new RegExp(eq.parseRegex);
      } catch {
        regexInvalid = true;
        logCaptureError({
          slotIndex: eq.slotIndex,
          code: "invalid_parse_regex_on_start",
          message: `Regex inválida ao iniciar (slot ${eq.slotIndex}, regex="${eq.parseRegex}")`,
          context: { equipmentId: eq.id, regex: eq.parseRegex }
        });
        console.error(`[serial] Regex inválida ao iniciar (slot ${eq.slotIndex}, regex="${eq.parseRegex}")`);
      }
    }

    const slot: ActiveSlot = {
      equipment: eq,
      port,
      status: "open",
      delimiter: delimiterChars(eq.lineDelimiter),
      regex,
      regexInvalid,
      buffer: "",
      openAttempts: 1,
      usedFallback: false,
      linesReceived: 0,
      sharedModbus: Boolean(existingModbus)
    };
    slots.set(eq.slotIndex, slot);

    const isModbus = eq.protocol === "modbus_rtu";

    // Modo passivo: buffer próprio que tolera fragmentação/agregação dos chunks e
    // respeita o delimitador configurável por equipamento. O listener fica na porta,
    // então sobrevive a uma reabertura por reconexão.
    // Modo Modbus: o poller anexa seu próprio listener de dados ao iniciar, portanto
    // não registramos o listener passivo aqui.
    if (!isModbus) {
      port.on("data", (chunk: Buffer) => {
        consumeSerialData(slot, chunk);
      });
    }

    // --- Reconexão automática em caso de fechamento inesperado ---
    if (!existingModbus) port.on("close", () => {
      if (intentionallyClosing.has(eq.slotIndex)) {
        // Fechamento intencional pelo cleanup — não reconectar
        intentionallyClosing.delete(eq.slotIndex);
        return;
      }
      clearUiDebounce(eq.slotIndex);
      attemptReconnect(eq.slotIndex);
    });

    if (!existingModbus) port.on("error", (err) => {
      logCaptureError({
        slot,
        code: "serial_port_error",
        message: `Erro na porta (slot ${eq.slotIndex}, ${eq.portPath}): ${err.message}`,
        context: { portPath: eq.portPath }
      });
      console.error(`[serial] Erro na porta (slot ${eq.slotIndex}, ${eq.portPath}):`, err.message);
      const s = slots.get(eq.slotIndex);
      if (s && s.status !== "error") {
        s.status = "error";
        broadcast(IPC.captureSlotUpdate, { slotIndex: eq.slotIndex, status: "error" } satisfies SlotUpdateEvent);
      }
    });

    const initSlotEntry: SlotInitState = {
      slotIndex: eq.slotIndex,
      equipmentId: eq.id,
      name: eq.name,
      status: "open"
    };
    initSlots.push(initSlotEntry);

    const openPromise = (async () => {
      let opened = existingModbus
        ? (await Promise.allSettled(openPromises), port.isOpen)
        : await openPortWithRetry(port, slot, OPEN_TIMEOUT_MS);

      // Se falhar e for um slot de 1-5, tenta usar fallback (slot 6 "Reserva")
      if (!opened && !existingModbus && eq.slotIndex >= 1 && eq.slotIndex <= 5) {
        const allEquipments = await listCentralEquipments();
        const reserveEq = allEquipments.find((e) => e.slotIndex === 6 || e.name === "Reserva");
        if (reserveEq && reserveEq.portPath && reserveEq.portPath !== eq.portPath) {
          console.log(`[serial] Acionando fallback para porta reserva (slot ${eq.slotIndex}, porta ${reserveEq.portPath})`);
          slot.usedFallback = true;
          slot.originalPortPath = eq.portPath;

          try {
            port = new SerialPort({
              path: reserveEq.portPath,
              baudRate: eq.baudRate,
              dataBits: eq.dataBits,
              stopBits: eq.stopBits,
              parity: eq.parity,
              autoOpen: false
            });
            slot.port = port;

            // Re-bind listeners para a nova porta de fallback (listener de dados
            // apenas no modo passivo; no Modbus o poller cuida disso ao iniciar).
            if (!isModbus) {
              port.on("data", (chunk: Buffer) => {
                consumeSerialData(slot, chunk);
              });
            }

            port.on("close", () => {
              if (intentionallyClosing.has(eq.slotIndex)) {
                intentionallyClosing.delete(eq.slotIndex);
                return;
              }
              clearUiDebounce(eq.slotIndex);
              attemptReconnect(eq.slotIndex);
            });

            port.on("error", (err) => {
              logCaptureError({
                slot,
                code: "serial_fallback_port_error",
                message: `Erro na porta de fallback (slot ${eq.slotIndex}, ${reserveEq.portPath}): ${err.message}`,
                context: { originalPortPath: eq.portPath, fallbackPortPath: reserveEq.portPath }
              });
              console.error(`[serial] Erro na porta de fallback (slot ${eq.slotIndex}, ${reserveEq.portPath}):`, err.message);
              const s = slots.get(eq.slotIndex);
              if (s && s.status !== "error") {
                s.status = "error";
                broadcast(IPC.captureSlotUpdate, { slotIndex: eq.slotIndex, status: "error" } satisfies SlotUpdateEvent);
              }
            });

            opened = await openPortWithRetry(port, slot, OPEN_TIMEOUT_MS);
          } catch (fallbackErr) {
            logCaptureError({
              slot,
              code: "serial_fallback_create_failed",
              message: `Falha ao criar porta de fallback para slot ${eq.slotIndex}: ${(fallbackErr as Error).message}`,
              context: { originalPortPath: eq.portPath, fallbackPortPath: reserveEq.portPath }
            });
            console.error(`[serial] Falha ao criar porta de fallback para slot ${eq.slotIndex}:`, (fallbackErr as Error).message);
          }
        }
      }

      if (opened) {
        slot.status = "open";
        initSlotEntry.status = "open";
        // Inicia o polling Modbus na porta efetivamente aberta (original ou fallback).
        if (isModbus) {
          startModbusForSlot(slot);
        }
      } else {
        // COM availability is transient; keep the configured equipment enabled
        // so the next capture can retry after the cable or driver recovers.
        logCaptureError({
          slot,
          code: "serial_open_attempts_exhausted",
          message: `Não foi possível abrir a porta nesta captura (slot ${eq.slotIndex}, id ${eq.id}).`,
          context: { portPath: eq.portPath, usedFallback: slot.usedFallback, originalPortPath: slot.originalPortPath }
        });
        console.error(`[serial] Falha de abertura nesta captura (slot ${eq.slotIndex}, id ${eq.id}).`);
        slot.status = "error";
        initSlotEntry.status = "error";
        broadcast(IPC.captureSlotUpdate, { slotIndex: eq.slotIndex, status: "error" } satisfies SlotUpdateEvent);
      }
    })();
    openPromises.push(openPromise);
  }

  await Promise.all(openPromises);

  timer = setInterval(() => {
    remaining -= 1;

    const tick: CaptureTickEvent = { remaining, total };
    broadcast(IPC.captureTick, tick);

    if (remaining <= 0) {
      void cleanup("completed").catch(error => {
        console.error("[central-db] Falha ao concluir captura automática:", error);
      });
    }
  }, 1000);

  return {
    ok: true,
    data: {
      sessionId: session.id,
      slots: initSlots,
      timeoutSeconds
    }
  };
}

export function injectManualReading(slotIndex: number, rawValue: string): ServiceResult<true> {
  if (!isActive()) {
    return { ok: false, error: "Nenhuma captura ativa." };
  }
  const slot = slots.get(slotIndex);
  if (!slot) {
    return { ok: false, error: `Slot ${slotIndex} não encontrado na sessão atual.` };
  }
  if (slot.status === "completed") {
    return { ok: false, error: `Slot ${slotIndex} já encerrou a leitura.` };
  }
  handleLine(slot, rawValue);
  return { ok: true, data: true };
}

export function skipFirstReading(): ServiceResult<true> {
  if (!isActive()) {
    return { ok: false, error: "Nenhuma captura ativa." };
  }
  skipFirstReadingForSession = true;
  console.log("[serial] Primeira leitura da sessão será ignorada para todos os equipamentos.");
  return { ok: true, data: true };
}

export async function completeCapture(): Promise<ServiceResult<true>> {
  if (!isActive()) return { ok: false, error: "Nenhuma captura ativa." };
  const result = await cleanup("completed");
  if (result.failedReads || result.sessionCloseError) {
    const detail = result.sessionCloseError
      ? "Encerramento no PostgreSQL falhou: " + result.sessionCloseError
      : result.failedReads + " leitura(s) não foram gravadas no PostgreSQL.";
    return { ok: false, error: detail + " A sessão não foi marcada como concluída." };
  }
  return { ok: true, data: true };
}

export async function cancelCapture(): Promise<ServiceResult<true>> {
  if (!isActive()) {
    return { ok: false, error: "Nenhuma captura ativa." };
  }
  const result = await cleanup("cancelled");
  if (result.sessionCloseError) {
    return { ok: false, error: "Cancelamento não confirmado no PostgreSQL: " + result.sessionCloseError };
  }
  return { ok: true, data: true };
}
