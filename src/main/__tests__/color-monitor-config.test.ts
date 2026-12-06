import { describe, expect, it } from "vitest";
import { parseColorMonitorConfig, resolveColorMonitorUrl, colorMonitorError } from "../db/color-monitor-config";
describe("color monitor deployment", () => {
  it("loads a dedicated persisted connection when the inherited environment is absent", () => {
    expect(resolveColorMonitorUrl({}, () => parseColorMonitorConfig('{"PORTUS_COLOR_DASHBOARD_URL":" postgresql://reader@host/monitor "}'))).toBe("postgresql://reader@host/monitor");
  });
  it("honors explicit empty and explicit configured values", () => {
    expect(resolveColorMonitorUrl({PORTUS_COLOR_DASHBOARD_URL:" "}, () => "old")).toBeUndefined();
    expect(resolveColorMonitorUrl({PORTUS_COLOR_DASHBOARD_URL:"new"}, () => "old")).toBe("new");
  });
  it("never reuses the operational connection and ignores malformed settings", () => {
    expect(resolveColorMonitorUrl({PORTUS_DATABASE_URL:"operational"}, () => undefined)).toBeUndefined();
    expect(parseColorMonitorConfig('{"PORTUS_DATABASE_URL":"operational"}')).toBeUndefined();
    expect(parseColorMonitorConfig("bad")).toBeUndefined();
  });
  it("distinguishes schema, credentials and permissions without exposing raw error", () => {
    expect(colorMonitorError({code:"42P01", message:"secret"})).toContain("Estrutura");
    expect(colorMonitorError({code:"28P01"})).toContain("Autenticação");
    expect(colorMonitorError({code:"42501"})).toContain("Permissão");
    expect(colorMonitorError({message:"secret"})).not.toContain("secret");
  });
});
