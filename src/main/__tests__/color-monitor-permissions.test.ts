import { describe, expect, it } from "vitest";
import { canAccessColorMonitor } from "../../shared/color-monitor-permissions";
import type { User } from "../../shared/types";

describe("permissões do monitoramento de cor", () => {
  const sectors = ["PRODUCTION", "LABORATORY", "ADMIN", undefined] as const;
  for (const role of ["master", "supervisor"] as const) {
    for (const sectorCode of sectors) {
      it(`${role} pode consultar no setor ${sectorCode}`, () => {
        expect(canAccessColorMonitor({ role, sectorCode })).toBe(true);
      });
    }
  }
  for (const role of ["operator", "admin"] as const) {
    for (const sectorCode of sectors) {
      it(`${role} no setor ${sectorCode} segue a regra de produção`, () => {
        expect(canAccessColorMonitor({ role, sectorCode })).toBe(sectorCode === "PRODUCTION");
      });
    }
  }
  it("nega sessão ausente ou perfil desconhecido", () => {
    expect(canAccessColorMonitor(null)).toBe(false);
    expect(canAccessColorMonitor(undefined)).toBe(false);
    expect(canAccessColorMonitor({ role: "unknown" as User["role"], sectorCode: "PRODUCTION" })).toBe(false);
  });
});
