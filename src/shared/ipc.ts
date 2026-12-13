import type {
  Batch,
  Equipment,
  EquipmentProtocol,
  LineDelimiter,
  ModbusFunction,
  ModbusRegisterDecode,
  Product,
  User
} from "./types";

import type { SimulationInput, SimulationResult, ColorDiagnostic } from "./color-simulation";
import type { ColorMonitorStatus } from "./color-monitor-ipc";

export const IPC = {
  colorSimulationRun: "color-monitor:simulation-run",
  colorSimulationClear: "color-monitor:simulation-clear",
  colorSimulationDiagnostic: "color-monitor:simulation-diagnostic",
  caramelLive: "color-monitor:caramel-live",
  colorMonitorOpen: "color-monitor:open",
  colorMonitorStatus: "color-monitor:status",
  updatesCheck: "updates:check",
  updatesCheckNow: "updates:check-now",
  updatesVerify: "updates:verify",
  updatesDownload: "updates:download",
  updatesInstall: "updates:install",
  updatesProgress: "updates:progress",
  authLogin: "auth:login",
  authLoginBarcode: "auth:login-barcode",
  authLogout: "auth:logout",
  authCurrentUser: "auth:current-user",
  productsList: "products:list",
  productsCreate: "products:create",
  productsUpdate: "products:update",
  productsDelete: "products:delete",
  batchesListOpen: "batches:list-open",
  batchesCreate: "batches:create",
  batchesClose: "batches:close",
  settingsGetAll: "settings:get-all",
  settingsSet: "settings:set",
  equipmentsList: "equipments:list",
  equipmentsUpdate: "equipments:update",
  usersList: "users:list",
  usersCreate: "users:create",
  usersRegisterBarcode: "users:register-barcode",
  usersFindByBarcode: "users:find-by-barcode",
  usersChangePassword: "users:change-password",
  usersDelete: "users:delete",
  serialListPorts: "serial:list-ports",
  captureStart: "capture:start",
  captureCancel: "capture:cancel",
  captureComplete: "capture:complete",
  captureSkipFirstReading: "capture:skip-first-reading",
  captureIsActive: "capture:is-active",
  captureGetState: "capture:get-state",
  captureTick: "capture:tick",
  captureSlotUpdate: "capture:slot-update",
  captureEnded: "capture:ended",
  batchesListAll: "batches:list-all",
  batchesFindByCode: "batches:find-by-code",
  batchesScanBarcode: "batches:scan-barcode",
  historyGetBatch: "history:get-batch",
  historyExportCsv: "history:export-csv",
  historyPrintBatch: "history:print-batch",
  historyExportPdf: "history:export-pdf",
  settingsSelectExportFolder: "settings:select-export-folder",
  settingsSelectBackupFolder: "settings:select-backup-folder",
  settingsBackupNow: "settings:backup-now",
  shellOpenExternal: "shell:open-external",
  shellOpenDbUtility: "shell:open-db-utility",
  logError: "log:error",
  logGetRecent: "log:get-recent",
  logSendReport: "log:send-report",
  captureInjectReading: "capture:inject-reading",
  setupStatus: "setup:status",
  setupRun: "setup:run",
  centralStatus: "central:status",
  centralBatchesListOpen: "central:batches:list-open",
  centralBatchesListAll: "central:batches:list-all",
  centralBatchesFindByBarcode: "central:batches:find-by-barcode",
  centralBatchesFindByCode: "central:batches:find-by-code",
  centralBatchesCreate: "central:batches:create",
  centralBatchesConfirmProduction: "central:batches:confirm-production",
  centralBatchesConfirmLaboratory: "central:batches:confirm-laboratory",
  centralBatchesSetCompleted: "central:batches:set-completed",
  centralBatchesFinalize: "central:batches:finalize",
  centralBatchesForceClose: "central:batches:force-close",
  centralBatchesReopen: "central:batches:reopen",
  centralCarameloStagesGet: "central:caramelo-stages:get",
  centralCarameloStagesAdvance: "central:caramelo-stages:advance",
  centralCarameloStagesRelease: "central:caramelo-stages:release",
  centralHistoryGetBatch: "central:history:get-batch"
} as const;

export interface AvailableUpdate {
  currentVersion: string;
  version: string;
  downloadUrl: string;
}

export type UpdateGateState =
  | { status: "checking" }
  | { status: "current" }
  | { status: "required"; update: AvailableUpdate }
  | { status: "error"; error: string };

export type SlotStatus = "idle" | "open" | "receiving" | "error" | "completed";

export interface CentralDatabaseStatus {
  error?: string;
  configured: boolean;
  available: boolean;
  required: boolean;
  mode: "central" | "local";
}

export interface InitialSetupStatus extends CentralDatabaseStatus {
  supported: boolean;
  postgresBin: string | null;
  setupCompleted: boolean;
  stationCode: string;
  postgresServiceStatus: "running" | "stopped" | "not-found" | "unavailable";
}

export interface InitialSetupInput {
  installationMode: "server" | "client";
  postgresBin?: string;
  databaseHost: string;
  port: number;
  adminUser?: string;
  adminPassword?: string;
  databaseName: string;
  appUser: string;
  appPassword: string;
  stationSectorCode?: "PRODUCTION" | "LABORATORY";
}

export interface SlotInitState {
  slotIndex: number;
  equipmentId: number;
  name: string;
  status: SlotStatus;
}

export interface CaptureStartResult {
  sessionId: number;
  slots: SlotInitState[];
  timeoutSeconds: number;
}

export interface SlotUpdateEvent {
  slotIndex: number;
  status: SlotStatus;
  valueRaw?: string;
  valueParsed?: string;
  timestamp?: string;
}

export interface CaptureTickEvent {
  remaining: number;
  total: number;
}

export interface CaptureEndedEvent {
  reason: "completed" | "cancelled";
  error?: string;
}

export interface CaptureStateSnapshot {
  active: boolean;
  batchId: number | null;
  sessionId: number | null;
  remaining: number;
  total: number;
  skipFirstReading: boolean;
  slots: SlotInitState[];
}

export type Unsubscribe = () => void;

export interface ReadingRecord {
  carameloStageNumber?: number;
  wavelengthNm?: number;
  id: number;
  equipmentId: number;
  equipmentName: string;
  slotIndex: number;
  valueRaw: string;
  valueParsed?: string;
  capturedAt: string;
}

export interface BatchAuditEvent {
  id: number;
  stationCode?: string;
  action: string;
  timestamp: string;
  actorName?: string;
  actorLogin?: string;
  sectorCode?: "PRODUCTION" | "LABORATORY";
}

export interface CaptureSessionRecord {
  id: number;
  startedAt: string;
  endedAt?: string;
  timeoutSeconds: number;
  status: "active" | "completed" | "cancelled";
  operatorName?: string;
  operatorLogin?: string;
  sectorCode?: "PRODUCTION" | "LABORATORY";
  stationCode?: string;
  stationName?: string;
  readings: ReadingRecord[];
}

export interface BatchReadingPreview {
  sectorCode: "PRODUCTION" | "LABORATORY";
  equipmentName: string;
  value: string;
  capturedAt: string;
}

export interface BatchHistory {
  carameloStages?: CarameloStageState;
  batch: BatchWithProduct;
  sessions: CaptureSessionRecord[];
  auditEvents?: BatchAuditEvent[];
}

export interface CaramelPoint {
  pos:number; color:number; at:string; elapsed:number|null; classification?:string|null;
}
export interface CaramelHistory {
  total:number; ended:string|null; operator:string|null; notice:string|null;
  points:CaramelPoint[];
  eligibility?:string;
  requests:{pos:number; due:string; outcome:string|null; base?:string; resolved?:string|null; referenceIds?:string[]|null; method?:string|null; trendFactor?:number|null; min?:number|null; max?:number|null}[];
}
export interface CaramelLive {
  id:string; code:string; product:string; total:number; status:string;
  due:string|null; active:boolean; points:CaramelPoint[];
  reference:{pos:number; color:number; seconds:number|null; samples:number}[];
}
export interface CarameloStageState {
  caramel?:CaramelHistory;
  current: number;
  finishedAt?: string;
  finalAnalysisRelease?: boolean;
  releasedAt?: string;
  completions: { stage: number; operator: string; at: string }[];
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface BarcodeLoginRequest {
  barcodeValue: string;
}

export type LoginResult =
  | { ok: true; user: User }
  | { ok: false; error: string };

export interface ProductInput {
  colorMin?: number;
  colorMax?: number;
  name: string;
  description?: string;
}

export interface BatchInput {
  productId: number;
  code?: string;
  barcodeValue?: string;
}

export interface BatchWithProduct extends Batch {
  productName: string;
  operatorName: string;
  readingsCount: number;
  productionReadingsCount?: number;
  laboratoryReadingsCount?: number;
  readingPreviews?: BatchReadingPreview[];
}

export interface SerialPortInfo {
  path: string;
  manufacturer?: string;
  serialNumber?: string;
  pnpId?: string;
  productId?: string;
  vendorId?: string;
}

export interface UserCreateInput {
  username: string;
  password: string;
  displayName?: string;
  role?: "master" | "supervisor" | "admin" | "operator";
  sectorCode?: "PRODUCTION" | "LABORATORY" | "ADMIN";
  laboratoryProfile?: "capture";
}

export type BarcodeUserProfile = "production" | "laboratory_capture";

export interface BarcodeUserRegistrationInput {
  barcode: string;
  displayName: string;
  password: string;
  profile: BarcodeUserProfile;
}

export interface EquipmentUpdateInput {
  name?: string;
  portPath?: string;
  baudRate?: number;
  dataBits?: 5 | 6 | 7 | 8;
  stopBits?: 1 | 2;
  parity?: "none" | "even" | "odd";
  enabled?: boolean;
  parseRegex?: string;
  lineDelimiter?: LineDelimiter;
  skipFirstReading?: boolean;
  stopAfterFirstReading?: boolean;
  singleReadingPerCapture?: boolean;
  protocol?: EquipmentProtocol;
  modbusUnitId?: number;
  modbusFunction?: ModbusFunction;
  modbusStartAddress?: number;
  modbusQuantity?: number;
  modbusRegisterDecode?: ModbusRegisterDecode;
  modbusPollIntervalMs?: number;
  modbusResponseTimeoutMs?: number;
  scaleEnabled?: boolean;
  scaleRawMin?: number;
  scaleRawMax?: number;
  scaleOutMin?: number;
  scaleOutMax?: number;
}

export type AppSettings = Record<string, string>;

export type ServiceResult<T> = { ok: true; data: T } | { ok: false; error: string };

export interface BarcodeScanInput {
  barcodeValue: string;
  productName?: string;
}

export interface BarcodeScanResult {
  batch: BatchWithProduct;
  created: boolean;
}

export type BarcodeScanResponse =
  | { ok: true; data: BarcodeScanResult }
  | { ok: false; error: string; productValue?: string };

export interface HistoryFilterInput {
  equipmentId?: number;
  startDate?: string;
  endDate?: string;
}

export interface CaptureInjectReadingInput {
  slotIndex: number;
  rawValue: string;
}

export interface UpdateDownloadProgress {
  receivedBytes: number;
  totalBytes: number;
}

export interface SerialReaderApi {
  colorMonitor?: { caramelLive?():Promise<CaramelLive[]>; onOpen?(callback:()=>void):Unsubscribe; status(): Promise<ServiceResult<ColorMonitorStatus>>; simulate(input:SimulationInput):Promise<ServiceResult<SimulationResult>>; clearSimulation():Promise<ServiceResult<true>>; diagnostic():Promise<ServiceResult<ColorDiagnostic>> };
  updates: {
    check(): Promise<AvailableUpdate | null>;
    checkNow(): Promise<ServiceResult<AvailableUpdate | null>>;
    verify(): Promise<UpdateGateState>;
    download(): Promise<ServiceResult<true>>;
    install(): Promise<ServiceResult<true>>;
    onProgress(cb: (progress: UpdateDownloadProgress) => void): Unsubscribe;
  };
  auth: {
    login(req: LoginRequest): Promise<LoginResult>;
    loginBarcode(req: BarcodeLoginRequest): Promise<LoginResult>;
    logout(): Promise<void>;
    currentUser(): Promise<User | null>;
  };
  setup: {
    status(): Promise<InitialSetupStatus>;
    run(input: InitialSetupInput): Promise<ServiceResult<InitialSetupStatus>>;
  };
  products: {
    list(): Promise<Product[]>;
    create(input: ProductInput): Promise<ServiceResult<Product>>;
    update(id: number, input: ProductInput): Promise<ServiceResult<Product>>;
    remove(id: number): Promise<ServiceResult<true>>;
  };
  batches: {
    listOpen(): Promise<BatchWithProduct[]>;
    listAll(): Promise<BatchWithProduct[]>;
    create(input: BatchInput): Promise<ServiceResult<BatchWithProduct>>;
    close(id: number): Promise<ServiceResult<true>>;
    findByCode(code: string): Promise<BatchWithProduct | null>;
    scanBarcode(input: BarcodeScanInput): Promise<BarcodeScanResponse>;
  };
  history: {
    getBatch(batchId: number): Promise<ServiceResult<BatchHistory>>;
    exportCsv(batchId: number, filters?: HistoryFilterInput): Promise<ServiceResult<true>>;
    printBatch(batchId: number): Promise<ServiceResult<true>>;
    exportPdf(batchId: number): Promise<ServiceResult<true>>;
  };
  settings: {
    getAll(): Promise<AppSettings>;
    set(key: string, value: string): Promise<ServiceResult<true>>;
    selectExportFolder(): Promise<string | null>;
    selectBackupFolder(): Promise<string | null>;
    backupNow(): Promise<ServiceResult<{ path: string }>>;
  };
  equipments: {
    list(): Promise<Equipment[]>;
    update(id: number, patch: EquipmentUpdateInput): Promise<ServiceResult<Equipment>>;
  };
  users: {
    list(): Promise<User[]>;
    create(input: UserCreateInput): Promise<ServiceResult<User>>;
    registerBarcode(input: BarcodeUserRegistrationInput): Promise<ServiceResult<User>>;
    findByBarcode(barcodeValue: string): Promise<User | null>;
    changePassword(id: number, newPassword: string): Promise<ServiceResult<true>>;
    remove(id: number): Promise<ServiceResult<true>>;
  };
  serial: {
    listPorts(): Promise<SerialPortInfo[]>;
  };
  capture: {
    start(batchId: number, equipmentIds?: number[], simulated?: boolean, wavelengthNm?: number): Promise<ServiceResult<CaptureStartResult>>;
    cancel(): Promise<ServiceResult<true>>;
    complete(): Promise<ServiceResult<true>>;
    skipFirstReading(): Promise<ServiceResult<true>>;
    injectReading(input: CaptureInjectReadingInput): Promise<ServiceResult<true>>;
    isActive(): Promise<boolean>;
    getState(): Promise<CaptureStateSnapshot>;
    onTick(cb: (e: CaptureTickEvent) => void): Unsubscribe;
    onSlotUpdate(cb: (e: SlotUpdateEvent) => void): Unsubscribe;
    onEnded(cb: (e: CaptureEndedEvent) => void): Unsubscribe;
  };
  shell: {
    openExternal(url: string): Promise<void>;
    openDbUtility(): Promise<ServiceResult<true>>;
  };
  central: {
    status(): Promise<CentralDatabaseStatus>;
    batches: {
      listOpen(): Promise<BatchWithProduct[]>;
      listAll(): Promise<BatchWithProduct[]>;
      findByBarcode(barcode: string): Promise<ServiceResult<BatchWithProduct | null>>;
      findByCode(code: string, productId?: number): Promise<BatchWithProduct | null>;
      create(input: BatchInput): Promise<ServiceResult<BatchWithProduct>>;
      confirmProduction(id: number): Promise<ServiceResult<BatchWithProduct>>;
      confirmLaboratory(id: number): Promise<ServiceResult<BatchWithProduct>>;
      setCompleted(id: number, completed: boolean): Promise<ServiceResult<BatchWithProduct>>;
      finalize(id: number, justification: string): Promise<ServiceResult<BatchWithProduct>>;
      forceClose(id: number, justification: string): Promise<ServiceResult<BatchWithProduct>>;
      reopen(id: number, justification: string): Promise<ServiceResult<BatchWithProduct>>;
      getCarameloStages(id: number): Promise<ServiceResult<CarameloStageState | null>>;
      advanceCarameloStage(id: number, expectedStage: number): Promise<ServiceResult<CarameloStageState>>;
      releaseForFinalAnalysis(id: number): Promise<ServiceResult<CarameloStageState>>;
    };
    history: {
      getBatch(id: number): Promise<ServiceResult<BatchHistory>>;
    };
  };
  log: {
    error(source: string, message: string, stack?: string): Promise<void>;
    getRecent(): Promise<string[]>;
    sendReport(input: LogReportInput): Promise<ServiceResult<LogReportData>>;
  };
}

export interface LogReportInput {
  description: string;
}

export interface LogReportData {
  sent: boolean;
  filePath: string | null;
}

declare global {
  interface Window {
    api: SerialReaderApi;
  }
}
