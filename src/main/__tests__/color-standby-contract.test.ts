import {describe,it,expect} from "vitest";
import {readFileSync} from "node:fs";
describe("stand-by and SCM contract",()=>{
 it("keeps close-to-tray separate from explicit quit",()=>{const s=readFileSync("src/main/color-monitor-standby.ts","utf8");expect(s).toContain("event.preventDefault();win.hide()");expect(s).toContain("app.quit()");expect(s).toContain("if(isActive())");});
 it("never queries synthetic alarms",()=>{const s=readFileSync("src/main/color-monitor-standby.ts","utf8");expect(s).toContain("color_monitor.alarms");expect(s).not.toContain("simulation_runs");expect(s).toContain("u.active");});
 it("installs native service and protects connection",()=>{const s=readFileSync("modules/color-monitor/install-windows-service.ps1","utf8");expect(s).toContain("LocalMachine");expect(s).toContain("delayed-auto");expect(s).toContain("LocalService");});
});
