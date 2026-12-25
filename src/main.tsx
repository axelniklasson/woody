import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { useStore } from "./store";
import "@fontsource-variable/geist";
import "./styles.css";

/** Text is looked up when a component renders, so changing language re-mounts the app. */
function Root() {
  const lang = useStore((s) => s.lang);
  return <App key={lang} />;
}

// The dimension labels in the 3D view are drawn onto a canvas, which uses whatever font is
// loaded at that moment, so wait for the typeface first (briefly: it must never block the app).
const typeface = document.fonts.load('600 12px "Geist Variable"').catch(() => undefined);
const patience = new Promise((resolve) => setTimeout(resolve, 600));

void Promise.race([typeface, patience]).then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <Root />
    </StrictMode>,
  );
});

// In development, reach the store from the console as `__woody`.
if (import.meta.env.DEV) (window as unknown as { __woody: typeof useStore }).__woody = useStore;
