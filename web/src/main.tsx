import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./ui/App.tsx";
import "./styles.css";
import { LANG } from "./i18n.ts";
import { watchErrors } from "./report.ts";

document.documentElement.lang = LANG;
watchErrors();

// Every panel, button and label over the 3D room is drawn for a 1000 x 680 screen and scaled up with the window
// (styles.css: .app > :not(.stage) { zoom: var(--ui) }), so a big monitor gets big controls. Phones keep 1.
function scaleUi() {
  const w = innerWidth;
  const h = innerHeight;
  const z = w < 760 ? 1 : Math.max(1, Math.min(1.8, w / 1000, h / 680));
  document.documentElement.style.setProperty("--ui", z.toFixed(3));
}
scaleUi();
addEventListener("resize", scaleUi);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
