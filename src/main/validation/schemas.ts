import { z } from "zod";
import { passwordAllowed } from "../../shared/operational-password";
import type { EquipmentUpdateInput, UserCreateInput } from "../../shared/ipc";

// Parity values
export const PARITY_VALUES = ["none", "even", "odd"] as const;

// Delimiter values
export const DELIMITER_VALUES = ["crlf", "lf", "cr"] as const;

// Baud rates
export const ALLOWED_BAUD = [1200, 2400, 4800, 9600, 19200, 38400, 57600, 115200] as const;

/**
 * Validação conservadora para regex executada no processo principal. Além de
 * compilar, rejeita padrões com quantificadores aninhados e backreferences,
 * formas comuns de backtracking catastrófico (ReDoS) em entradas seriais.
 */
export function isSafeOperationalRegex(value: string): boolean {
  if (value.length > 256) return false;
  try {
    new RegExp(value);
  } catch {
    return false;
  }
  if (/\\[1-9]/.test(value)) return false;
  return !/\((?:[^()\\]|\\.)*[+*](?:[^()\\]|\\.)*\)[+*{]/.test(value);
}

/**
 * Validação de login
 */
export const loginSchema = z.object({
  username: z.string().min(1, "Usuário obrigatório"),
  password: z.string().min(1, "Senha obrigatória")
});

export type LoginInput = z.infer<typeof loginSchema>;

export const barcodeLoginSchema = z.object({
  barcodeValue: z
    .string()
    .trim()
    .min(3, "Etiqueta inválida")
    .max(64, "Etiqueta inválida")
});

export type BarcodeLoginInput = z.infer<typeof barcodeLoginSchema>;

/**
 * Validação para fechar lote
 */
export const closeBatchSchema = z.object({
  id: z.number().positive("ID do lote deve ser um número positivo")
});

export type CloseBatchInput = z.infer<typeof closeBatchSchema>;

export const administrativeBatchSchema = closeBatchSchema.extend({
  justification: z.string().trim().min(10, "Justificativa obrigatória (mínimo de 10 caracteres).").max(1000, "Justificativa deve ter no máximo 1000 caracteres.")
});
export type AdministrativeBatchInput = z.infer<typeof administrativeBatchSchema>;

/**
 * Validação para criar lote
 */
export const createBatchSchema = z.object({
  productId: z.number().positive("ID do produto deve ser um número positivo"),
  code: z.string().optional(),
  barcodeValue: z.string().optional()
});

export type CreateBatchInput = z.infer<typeof createBatchSchema>;

/**
 * Validação para listar lotes (busca por código)
 */
export const findBatchByCodeSchema = z.string().min(1, "Código do lote obrigatório");

/**
 * Validação para scan de código de barras
 */
export const barcodeSchema = z.object({
  barcodeValue: z.string().min(1, "Valor de código de barras obrigatório"),
  productName: z.string().optional()
});

/**
 * Validação para criar usuário
 */
export const createUserSchema = z.object({
  username: z.string().superRefine((value, context) => {
    if (value.length === 0) {
      context.addIssue({
        code: "custom",
        message: "Informe um nome de usuário."
      });
      return;
    }
    if (/\s/.test(value)) {
      context.addIssue({
        code: "custom",
        message: "O usuário não pode conter espaços. Use apenas letras sem acento, números, ponto (.), _ ou -."
      });
      return;
    }
    if (value.length < 3) {
      context.addIssue({
        code: "custom",
        message: "O usuário precisa ter pelo menos 3 caracteres."
      });
      return;
    }
    if (value.length > 40) {
      context.addIssue({
        code: "custom",
        message: "O usuário deve ter no máximo 40 caracteres."
      });
      return;
    }
    if (!/^[a-zA-Z0-9._-]+$/.test(value)) {
      context.addIssue({
        code: "custom",
        message: "Formato de usuário inválido. Use apenas letras sem acento, números, ponto (.), _ ou -."
      });
    }
  }),
  password: z
    .string()
    .min(4, "A credencial precisa ter pelo menos 4 caracteres.")
    .max(100, "A senha deve ter no máximo 100 caracteres."),
  role: z.enum(["master", "supervisor", "admin", "operator"]).optional(),
  sectorCode: z.enum(["PRODUCTION", "LABORATORY", "ADMIN"]).optional(),
  laboratoryProfile: z.enum(["capture"]).optional()
}).superRefine((value, context) => {
  if (!passwordAllowed(value.password, value.role, value.sectorCode)) {
    const length = value.password.length;
    context.addIssue({
      code: "custom",
      path: ["password"],
      message: length > 4 && length < 8
        ? "A senha precisa ter pelo menos 8 caracteres."
        : "Credencial incompatível com o perfil."
    });
  }
  if (value.sectorCode === "ADMIN" && value.role !== "master") {
    context.addIssue({ code: "custom", path: ["sectorCode"], message: "Setor administrativo reservado ao Master." });
  }
  if (value.role !== "master" && value.sectorCode === "LABORATORY" && !value.laboratoryProfile) {
    context.addIssue({
      code: "custom",
      path: ["laboratoryProfile"],
      message: "O perfil do Laboratório deve ser Captura."
    });
  }
}).transform(value => value.role === "master"
  ? { ...value, sectorCode: "ADMIN" as const, laboratoryProfile: undefined }
  : value);

export type CreateUserInput = z.infer<typeof createUserSchema>;

/**
 * Validação para mudar senha
 */
export const changePasswordSchema = z.object({
  id: z.number().positive("ID do usuário deve ser um número positivo"),
  password: z
    .string()
    .min(4, "A credencial precisa ter pelo menos 4 caracteres.")
    .max(100, "A senha deve ter no máximo 100 caracteres.")
});

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

/**
 * Validação para deletar usuário
 */
export const deleteUserSchema = z.object({
  id: z.number().positive("ID do usuário deve ser um número positivo")
});

export type DeleteUserInput = z.infer<typeof deleteUserSchema>;

/**
 * Validação para atualizar equipamento
 */
export const updateEquipmentSchema = z.object({
  id: z.number().positive("ID do equipamento deve ser um número positivo"),
  name: z.string().min(1, "Nome obrigatório").optional(),
  portPath: z.string().optional(),
  baudRate: z.number().refine(
    (val) => ALLOWED_BAUD.includes(val as any),
    "Taxa de baud inválida"
  ).optional(),
  dataBits: z.number().refine(
    (val) => [5, 6, 7, 8].includes(val),
    "Bits de dados inválido"
  ).optional(),
  stopBits: z.number().refine(
    (val) => [1, 2].includes(val),
    "Bits de parada inválido"
  ).optional(),
  parity: z.enum(PARITY_VALUES).optional(),
  enabled: z.boolean().optional(),
  parseRegex: z
    .string()
    .refine(
      (val) => {
        if (!val) return true; // regex vazia é ok
        return isSafeOperationalRegex(val);
      },
      "Regex de parsing inválida ou insegura"
    )
    .optional(),
  lineDelimiter: z.enum(DELIMITER_VALUES).optional(),
  skipFirstReading: z.boolean().optional(),
  stopAfterFirstReading: z.boolean().optional(),
  singleReadingPerCapture: z.boolean().optional(),
  protocol: z.enum(["passive", "modbus_rtu"]).optional(),
  modbusUnitId: z.number().int().min(1, "Endereço do nó entre 1 e 247").max(247, "Endereço do nó entre 1 e 247").optional(),
  modbusFunction: z.number().refine((v) => [3, 4].includes(v), "Função Modbus deve ser 3 ou 4").optional(),
  modbusStartAddress: z.number().int().min(0).max(65535).optional(),
  modbusQuantity: z.number().int().min(1, "Quantidade entre 1 e 125").max(125, "Quantidade entre 1 e 125").optional(),
  modbusRegisterDecode: z.enum(["uint16", "int16", "uint32_be", "uint32_le"]).optional(),
  modbusPollIntervalMs: z.number().int().min(100, "Intervalo mínimo de 100ms").max(60000).optional(),
  modbusResponseTimeoutMs: z.number().int().min(100, "Timeout mínimo de 100ms").max(60000).optional(),
  scaleEnabled: z.boolean().optional(),
  scaleRawMin: z.number().optional(),
  scaleRawMax: z.number().optional(),
  scaleOutMin: z.number().optional(),
  scaleOutMax: z.number().optional()
});

export type UpdateEquipmentInput = z.infer<typeof updateEquipmentSchema>;

/**
 * Validação para atualizar configuração
 */
export const updateSettingSchema = z.object({
  key: z.enum([
    "capture_timeout_seconds",
    "barcode_regex",
    "auto_export_folder",
    "auto_backup_folder",
    "auto_backup_retention",
    "error_report_webhook",
    "station_code",
    "station_sector_code"
  ]),
  value: z.string().min(0)
}).superRefine((input, context) => {
  // Evita valores de setor vazios ou desconhecidos mesmo via IPC direto.
  if (input.key === "station_sector_code" &&
      input.value !== "PRODUCTION" && input.value !== "LABORATORY") {
    context.addIssue({
      code: "custom",
      path: ["value"],
      message: "Selecione um setor válido para esta máquina: Produção ou Laboratório."
    });
  }
});

export type UpdateSettingInput = z.infer<typeof updateSettingSchema>;

/**
 * Validação para criar produto
 */
export const createProductSchema = z.object({
  name: z.string().min(1, "Nome do produto obrigatório"),
  description: z.string().optional(),
  colorMin: z.number().finite().optional(),
  colorMax: z.number().finite().optional()
}).refine(v => v.colorMin == null || v.colorMax == null || v.colorMin <= v.colorMax,
  { message: "Cor mínima deve ser menor ou igual à máxima.", path: ["colorMin"] });

export type CreateProductInput = z.infer<typeof createProductSchema>;

/**
 * Validação para atualizar produto
 */
export const updateProductSchema = z.object({
  id: z.number().positive("ID do produto deve ser um número positivo"),
  name: z.string().min(1, "Nome do produto obrigatório").optional(),
  description: z.string().optional(),
  colorMin: z.number().finite().optional(),
  colorMax: z.number().finite().optional()
}).refine(v => v.colorMin == null || v.colorMax == null || v.colorMin <= v.colorMax,
  { message: "Cor mínima deve ser menor ou igual à máxima.", path: ["colorMin"] });

export type UpdateProductInput = z.infer<typeof updateProductSchema>;

/**
 * Validação para deletar produto
 */
export const deleteProductSchema = z.object({
  id: z.number().positive("ID do produto deve ser um número positivo")
});

export type DeleteProductInput = z.infer<typeof deleteProductSchema>;
