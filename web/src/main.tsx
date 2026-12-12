import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.tsx";
import "./styles.css";
import { LANG } from "./i18n.ts";
import { watchErrors } from "./report.ts";

document.documentElement.lang = LANG;
watchErrors();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
