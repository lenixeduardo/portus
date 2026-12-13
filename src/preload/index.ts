import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import {
  IPC,
  type AppSettings,
  type BarcodeLoginRequest,
  type BarcodeScanInput,
  type BarcodeScanResponse,
  type BarcodeUserRegistrationInput,
  type BatchHistory,
  type BatchInput,
  type BatchWithProduct,
  type CaptureEndedEvent,
  type CaptureInjectReadingInput,
  type CaptureStartResult,
  type CaptureStateSnapshot,
  type CaptureTickEvent,
  type EquipmentUpdateInput,
  type HistoryFilterInput,
  type InitialSetupInput,
  type InitialSetupStatus,
  type ProductInput,
  type LoginRequest,
  type LoginResult,
  type LogReportInput,
  type SerialPortInfo,
  type SerialReaderApi,
  type ServiceResult,
  type SlotUpdateEvent,
  type Unsubscribe,
  type UserCreateInput
} from "../shared/ipc";
import type { Equipment, Product, User } from "../shared/types";

function subscribe<T>(channel: string, cb: (data: T) => void): Unsubscribe {
  const listener = (_e: IpcRendererEvent, data: T) => cb(data);
  ipcRenderer.on(channel, listener);
  return () => ipcRenderer.removeListener(channel, listener);
}

const api: SerialReaderApi = {
  colorMonitor: { caramelLive: () => ipcRenderer.invoke(IPC.caramelLive), onOpen: callback => subscribe(IPC.colorMonitorOpen,callback), status: () => ipcRenderer.invoke(IPC.colorMonitorStatus), simulate: input => ipcRenderer.invoke(IPC.colorSimulationRun,input), clearSimulation: () => ipcRenderer.invoke(IPC.colorSimulationClear), diagnostic: () => ipcRenderer.invoke(IPC.colorSimulationDiagnostic) },
  updates: {
    check: () => ipcRenderer.invoke(IPC.updatesCheck),
    checkNow: () => ipcRenderer.invoke(IPC.updatesCheckNow),
    verify: () => ipcRenderer.invoke(IPC.updatesVerify),
    download: () => ipcRenderer.invoke(IPC.updatesDownload),
    install: () => ipcRenderer.invoke(IPC.updatesInstall),
    onProgress: (cb) => subscribe(IPC.updatesProgress, cb)
  },
  auth: {
    login: (req: LoginRequest): Promise<LoginResult> => ipcRenderer.invoke(IPC.authLogin, req),
    loginBarcode: (req: BarcodeLoginRequest): Promise<LoginResult> => ipcRenderer.invoke(IPC.authLoginBarcode, req),
    logout: (): Promise<void> => ipcRenderer.invoke(IPC.authLogout),
    currentUser: (): Promise<User | null> => ipcRenderer.invoke(IPC.authCurrentUser)
  },
  setup: {
    status: (): Promise<InitialSetupStatus> => ipcRenderer.invoke(IPC.setupStatus),
    run: (input: InitialSetupInput): Promise<ServiceResult<InitialSetupStatus>> =>
      ipcRenderer.invoke(IPC.setupRun, input)
  },
  products: {
    list: (): Promise<Product[]> => ipcRenderer.invoke(IPC.productsList),
    create: (input: ProductInput): Promise<ServiceResult<Product>> =>
      ipcRenderer.invoke(IPC.productsCreate, input),
    update: (id: number, input: ProductInput): Promise<ServiceResult<Product>> =>
      ipcRenderer.invoke(IPC.productsUpdate, { id, ...input }),
    remove: (id: number): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.productsDelete, { id })
  },
  batches: {
    listOpen: (): Promise<BatchWithProduct[]> => ipcRenderer.invoke(IPC.batchesListOpen),
    listAll: (): Promise<BatchWithProduct[]> => ipcRenderer.invoke(IPC.batchesListAll),
    create: (input: BatchInput): Promise<ServiceResult<BatchWithProduct>> =>
      ipcRenderer.invoke(IPC.batchesCreate, input),
    close: (id: number): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.batchesClose, { id }),
    findByCode: (code: string): Promise<BatchWithProduct | null> =>
      ipcRenderer.invoke(IPC.batchesFindByCode, code),
    scanBarcode: (input: BarcodeScanInput): Promise<BarcodeScanResponse> =>
      ipcRenderer.invoke(IPC.batchesScanBarcode, input)
  },
  history: {
    getBatch: (batchId: number): Promise<ServiceResult<BatchHistory>> =>
      ipcRenderer.invoke(IPC.historyGetBatch, { batchId }),
    exportCsv: (batchId: number, filters?: HistoryFilterInput): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.historyExportCsv, { batchId, filters }),
    printBatch: (batchId: number): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.historyPrintBatch, { batchId }),
    exportPdf: (batchId: number): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.historyExportPdf, { batchId })
  },
  settings: {
    getAll: (): Promise<AppSettings> => ipcRenderer.invoke(IPC.settingsGetAll),
    set: (key: string, value: string): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.settingsSet, { key, value }),
    selectExportFolder: (): Promise<string | null> =>
      ipcRenderer.invoke(IPC.settingsSelectExportFolder),
    selectBackupFolder: (): Promise<string | null> =>
      ipcRenderer.invoke(IPC.settingsSelectBackupFolder),
    backupNow: (): Promise<ServiceResult<{ path: string }>> =>
      ipcRenderer.invoke(IPC.settingsBackupNow)
  },
  equipments: {
    list: (): Promise<Equipment[]> => ipcRenderer.invoke(IPC.equipmentsList),
    update: (id: number, patch: EquipmentUpdateInput): Promise<ServiceResult<Equipment>> =>
      ipcRenderer.invoke(IPC.equipmentsUpdate, { id, ...patch })
  },
  users: {
    list: (): Promise<User[]> => ipcRenderer.invoke(IPC.usersList),
    create: (input: UserCreateInput): Promise<ServiceResult<User>> =>
      ipcRenderer.invoke(IPC.usersCreate, input),
    registerBarcode: (input: BarcodeUserRegistrationInput): Promise<ServiceResult<User>> =>
      ipcRenderer.invoke(IPC.usersRegisterBarcode, input),
    findByBarcode: (barcodeValue: string): Promise<User | null> =>
      ipcRenderer.invoke(IPC.usersFindByBarcode, { barcodeValue }),
    changePassword: (id: number, newPassword: string): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.usersChangePassword, { id, password: newPassword }),
    remove: (id: number): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.usersDelete, { id })
  },
  serial: {
    listPorts: (): Promise<SerialPortInfo[]> => ipcRenderer.invoke(IPC.serialListPorts)
  },
  capture: {
    start: (batchId: number, equipmentIds?: number[], simulated?: boolean, wavelengthNm?: number): Promise<ServiceResult<CaptureStartResult>> =>
      ipcRenderer.invoke(IPC.captureStart, { batchId, equipmentIds, simulated, wavelengthNm }),
    cancel: (): Promise<ServiceResult<true>> => ipcRenderer.invoke(IPC.captureCancel),
    complete: (): Promise<ServiceResult<true>> => ipcRenderer.invoke(IPC.captureComplete),
    skipFirstReading: (): Promise<ServiceResult<true>> => ipcRenderer.invoke(IPC.captureSkipFirstReading),
    injectReading: (input: CaptureInjectReadingInput): Promise<ServiceResult<true>> =>
      ipcRenderer.invoke(IPC.captureInjectReading, input),
    isActive: (): Promise<boolean> => ipcRenderer.invoke(IPC.captureIsActive),
    getState: (): Promise<CaptureStateSnapshot> => ipcRenderer.invoke(IPC.captureGetState),
    onTick: (cb) => subscribe<CaptureTickEvent>(IPC.captureTick, cb),
    onSlotUpdate: (cb) => subscribe<SlotUpdateEvent>(IPC.captureSlotUpdate, cb),
    onEnded: (cb) => subscribe<CaptureEndedEvent>(IPC.captureEnded, cb)
  },
  shell: {
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke(IPC.shellOpenExternal, { url }),
    openDbUtility: (): Promise<ServiceResult<true>> => ipcRenderer.invoke(IPC.shellOpenDbUtility)
  },
  central: {
    status: (): Promise<import("../shared/ipc").CentralDatabaseStatus> => ipcRenderer.invoke(IPC.centralStatus),
    batches: {
      listOpen: (): Promise<BatchWithProduct[]> => ipcRenderer.invoke(IPC.centralBatchesListOpen),
      listAll: (): Promise<BatchWithProduct[]> => ipcRenderer.invoke(IPC.centralBatchesListAll),
      findByBarcode: (barcode: string) => ipcRenderer.invoke(IPC.centralBatchesFindByBarcode, barcode),
      findByCode: (code: string, productId?: number): Promise<BatchWithProduct | null> =>
        ipcRenderer.invoke(IPC.centralBatchesFindByCode, code, productId),
      create: (input: BatchInput): Promise<ServiceResult<BatchWithProduct>> =>
        ipcRenderer.invoke(IPC.centralBatchesCreate, input),
      confirmProduction: (id: number): Promise<ServiceResult<BatchWithProduct>> =>
        ipcRenderer.invoke(IPC.centralBatchesConfirmProduction, { id }),
      confirmLaboratory: (id: number): Promise<ServiceResult<BatchWithProduct>> =>
        ipcRenderer.invoke(IPC.centralBatchesConfirmLaboratory, { id }),
      setCompleted: (id: number, completed: boolean): Promise<ServiceResult<BatchWithProduct>> =>
        ipcRenderer.invoke(IPC.centralBatchesSetCompleted, { id, completed }),
      finalize: (id: number, justification: string): Promise<ServiceResult<BatchWithProduct>> =>
        ipcRenderer.invoke(IPC.centralBatchesFinalize, { id, justification }),
      forceClose: (id: number, justification: string): Promise<ServiceResult<BatchWithProduct>> =>
        ipcRenderer.invoke(IPC.centralBatchesForceClose, { id, justification }),
      reopen: (id: number, justification: string): Promise<ServiceResult<BatchWithProduct>> =>
        ipcRenderer.invoke(IPC.centralBatchesReopen, { id, justification }),
      getCarameloStages: (id: number): Promise<ServiceResult<import("../shared/ipc").CarameloStageState | null>> =>
        ipcRenderer.invoke(IPC.centralCarameloStagesGet, { id }),
      advanceCarameloStage: (id: number, expectedStage: number): Promise<ServiceResult<import("../shared/ipc").CarameloStageState>> =>
        ipcRenderer.invoke(IPC.centralCarameloStagesAdvance, { id, expectedStage }),
      releaseForFinalAnalysis: (id: number): Promise<ServiceResult<import("../shared/ipc").CarameloStageState>> =>
        ipcRenderer.invoke(IPC.centralCarameloStagesRelease, { id })
    },
    history: {
      getBatch: (id: number): Promise<ServiceResult<import("../shared/ipc").BatchHistory>> =>
        ipcRenderer.invoke(IPC.centralHistoryGetBatch, { id })
    }
  },
  log: {
    error: (source: string, message: string, stack?: string): Promise<void> =>
      ipcRenderer.invoke(IPC.logError, source, message, stack),
    getRecent: (): Promise<string[]> =>
      ipcRenderer.invoke(IPC.logGetRecent),
    sendReport: (input: LogReportInput) =>
      ipcRenderer.invoke(IPC.logSendReport, input)
  }
};

contextBridge.exposeInMainWorld("api", api);
