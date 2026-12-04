import "./errorReporter";
import React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/syne/700.css";
import "@fontsource/syne/800.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import "@fontsource/dm-sans/400.css";
import "@fontsource/dm-sans/500.css";
import "@fontsource/dm-sans/600.css";
import { App } from "./App";
import { LaboratoryApp } from "./laboratory/LaboratoryApp";
import { RendererErrorBoundary } from "./components/RendererErrorBoundary";

const container = document.getElementById("root")!;
createRoot(container).render(
  <RendererErrorBoundary>
    {window.location.hash === "#laboratory" ? <LaboratoryApp /> : <App />}
  </RendererErrorBoundary>
);
