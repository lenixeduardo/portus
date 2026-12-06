import React, { useState } from "react";
import type { User } from "../../shared/types";
import { CaptureSettingsTab } from "./settings/CaptureSettingsTab";
import { EquipmentsTab } from "./settings/EquipmentsTab";
import { UsersTab } from "./settings/UsersTab";
import { DatabaseUtilityTab } from "./settings/DatabaseUtilityTab";

import { ColorSimulationTab } from "./settings/ColorSimulationTab";

type Tab = "capture" | "equipments" | "users" | "database" | "colorSimulation";

interface Props {
  currentUser: User;
}

export function Settings({ currentUser }: Props) {
  const [tab, setTab] = useState<Tab>("capture");

  const tabs: Array<{ key: Tab; label: string }> = [
    { key: "capture", label: "Captura" },
    { key: "equipments", label: "Equipamentos" },
    { key: "database", label: "Banco de dados" },
    ...(currentUser.role === "master" ? [{key:"colorSimulation" as Tab,label:"Simulação de Cor"}] : []),
    ...(currentUser.role === "admin" || currentUser.role === "master" ? [{ key: "users" as Tab, label: "Usuários" }] : []),
  ];

  return (
    <div>
      <div className="tabs">
        {tabs.map((t) => (
          <button
            key={t.key}
            className={`tab ${tab === t.key ? "active" : ""}`}
            onClick={() => setTab(t.key)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="tab-panel">
        {tab === "capture" && <CaptureSettingsTab />}
        {tab === "equipments" && <EquipmentsTab />}
        {tab === "colorSimulation" && currentUser.role === "master" && <ColorSimulationTab key={currentUser.id} />}
        {tab === "database" && <DatabaseUtilityTab />}
        {tab === "users" && (currentUser.role === "admin" || currentUser.role === "master") && <UsersTab currentUser={currentUser} />}
      </div>
    </div>
  );
}
