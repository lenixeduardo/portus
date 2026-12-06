import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parseWindowsRegistryValue } from "./central-connection";

const KEY = "PORTUS_COLOR_DASHBOARD_URL";
export function parseColorMonitorConfig(contents: string): string | undefined {
  try {
    const value = JSON.parse(contents)?.[KEY];
    return typeof value === "string" ? value.trim() || undefined : undefined;
  } catch { return undefined; }
}
export function resolveColorMonitorUrl(env: NodeJS.ProcessEnv, persisted: () => string | undefined): string | undefined {
  if (Object.prototype.hasOwnProperty.call(env, KEY)) return env[KEY]?.trim() || undefined;
  return persisted();
}
export function getColorMonitorUrl(): string | undefined {
  return resolveColorMonitorUrl(process.env, () => {
    if (process.platform !== "win32") return undefined;
    for (const root of [process.env.LOCALAPPDATA, process.env.APPDATA]) {
      if (!root?.trim()) continue;
      try {
        const value = parseColorMonitorConfig(readFileSync(join(root, "PORTUS", "color-monitor-config.json"), "utf8"));
        if (value) return value;
      } catch { /* optional configuration */ }
    }
    try {
      return parseWindowsRegistryValue(execFileSync("reg.exe", ["query", "HKCU\\Environment", "/v", KEY], {encoding:"utf8", windowsHide:true, timeout:2000, stdio:["ignore","pipe","ignore"]}), KEY);
    } catch { return undefined; }
  });
}
export function colorMonitorError(error: unknown): string {
  const code = (error as {code?: string} | null)?.code;
  if (code === "28P01" || code === "28000") return "Autenticação do banco de monitoramento recusada. Verifique a credencial exclusiva de leitura.";
  if (code === "42P01" || code === "3F000" || code === "42703" || code === "3D000") return "Estrutura do banco de monitoramento ausente ou desatualizada. Solicite a instalação ao administrador.";
  if (code === "42501") return "Permissão insuficiente no banco de monitoramento. Verifique os grants de leitura.";
  if (["ECONNREFUSED","ETIMEDOUT","ENOTFOUND","EHOSTUNREACH","57P03"].includes(code ?? "")) return "Servidor de monitoramento inacessível. Verifique a rede e o PostgreSQL.";
  return "Dados de monitoramento indisponíveis. Verifique o serviço e a conexão dedicada.";
}
