import { describe, expect, it } from "vitest";
import { canAccessColorMonitor } from "../../shared/color-monitor-permissions";
describe("monitoramento exclusivo da produção",()=>{
 it("allows production",()=>expect(canAccessColorMonitor({sectorCode:"PRODUCTION"})).toBe(true));
 it("blocks laboratory, administrative and missing sector",()=>{
  for(const sectorCode of ["LABORATORY","ADMIN",undefined] as const)expect(canAccessColorMonitor({sectorCode})).toBe(false);
  expect(canAccessColorMonitor(null)).toBe(false);
 });
});
