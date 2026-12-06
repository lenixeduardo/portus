import React from "react";
import { LayoutDashboard, Package, Clock, Settings, Bug, LogOut } from "lucide-react";
import { canAccessColorMonitor } from "../../shared/color-monitor-permissions";
import type { User } from "../../shared/types";
import { PortusLogo } from "./PortusLogo";
import { UserBarcodeRegistration } from "./UserBarcodeRegistration";

export type Route = "dashboard" | "products" | "history" | "settings" | "colorMonitor";

interface Props {
  user: User;
  current: Route;
  onNavigate: (r: Route) => void;
  onLogout: () => void;
  onReportError: () => void;
}

const NAV: Array<{ key: Route; label: string; icon: React.ElementType; masterOnly?: boolean; productsOnly?: boolean }> = [
  { key: "dashboard", label: "Lotes Ativos", icon: LayoutDashboard },
  { key: "products", label: "Produtos", icon: Package, productsOnly: true },
  { key: "history", label: "Histórico", icon: Clock },
  { key: "colorMonitor", label: "Monitoramento de Cor", icon: Clock },
  { key: "settings", label: "Configurações", icon: Settings, masterOnly: true },
];

export function Sidebar({ user, current, onNavigate, onLogout, onReportError }: Props) {
  const visibleNav = NAV.filter((item) =>
    (item.key !== "colorMonitor" || canAccessColorMonitor(user)) &&
    (!item.masterOnly || user.role === "master") &&
    (!item.productsOnly || user.role === "master" || user.role === "supervisor")
  );

  return (
    <>
      <aside className="sidebar">
        <div className="brand">
          <PortusLogo variant="sidebar" />
        </div>
        <nav>
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <a
                key={item.key}
                href="#" role="button"
                className={current === item.key ? "active" : ""}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(item.key);
                }}
              >
                <Icon size={15} />
                {item.label}
              </a>
            );
          })}
        </nav>
        <div className="sidebar-actions">
          <button
            className="sidebar-action"
            onClick={onReportError}
            title="Reportar um erro ao suporte"
            style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 11, marginBottom: 6 }}
          >
            <Bug size={15} />
            Reportar Erro
          </button>
          <button className="sidebar-action" onClick={onLogout}>
            <LogOut size={15} />
            Sair
          </button>
        </div>
      </aside>
      <UserBarcodeRegistration user={user} />
    </>
  );
}
