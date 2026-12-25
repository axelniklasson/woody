import { useEffect, useRef } from "react";
import { COMMANDS, keyFor } from "./commands";
import { CommandMenu } from "./components/CommandMenu";
import { CutListView } from "./components/CutListView";
import { Inspector } from "./components/Inspector";
import { PartsPanel } from "./components/PartsPanel";
import { ProjectsDialog } from "./components/ProjectsDialog";
import { PlanView } from "./components/PlanView";
import { ShoppingView } from "./components/ShoppingView";
import { ShareDialog } from "./components/ShareDialog";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { StockPanel } from "./components/StockPanel";
import { TemplateDialog } from "./components/TemplateDialog";
import { Tour } from "./components/Tour";
import { Icon, useMediaQuery } from "./components/ui";
import { Viewport } from "./components/Viewport";
import { crossFade } from "./lib/actions";
import { comboKeys, eventToCombo, isTyping } from "./lib/keys";
import { decodeProject, payloadFromHash } from "./lib/share";
import { LANGS, t, tk } from "./i18n";
import { useProject, useStore, type View } from "./store";

/** Shown as a popover so it sits above any open dialog. */
function Toast({ message }: { message: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (el?.showPopover && !el.matches(":popover-open")) el.showPopover();
  }, []);
  return (
    <div ref={ref} popover="manual" className="toast" role="status">
      {message}
    </div>
  );
}

const VIEWS: { id: View; label: string }[] = [
  { id: "design", label: tk("Design") },
  { id: "cutlist", label: tk("Cut list") },
  { id: "plan", label: tk("Plan") },
  { id: "shopping", label: tk("Shopping") },
];

export function App() {
  const project = useProject();
  const view = useStore((s) => s.view);
  const setView = useStore((s) => s.setView);
  const tab = useStore((s) => s.tab);
  const setTab = useStore((s) => s.setTab);
  const dialog = useStore((s) => s.dialog);
  const openDialog = useStore((s) => s.openDialog);
  const toast = useStore((s) => s.toast);
  const notify = useStore((s) => s.notify);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const undo = useStore((s) => s.undo);
  const redo = useStore((s) => s.redo);
  const updateProject = useStore((s) => s.updateProject);
  const startTour = useStore((s) => s.startTour);
  const lang = useStore((s) => s.lang);
  const setLang = useStore((s) => s.setLang);
  const menuKey = useStore((s) => keyFor(COMMANDS.find((c) => c.id === "help.commands")!, s.keymap));
  const narrow = useMediaQuery("(max-width: 899px)");

  // A project arriving through a share link is added as a new project.
  useEffect(() => {
    const load = async () => {
      const payload = payloadFromHash(location.hash);
      if (!payload) return;
      history.replaceState(null, "", location.pathname + location.search);
      const shared = await decodeProject(payload);
      if (shared) {
        useStore.getState().importProject(shared);
        notify(t("Opened shared project “{name}”", { name: shared.name }));
      } else {
        notify(t("That share link could not be read"));
      }
    };
    void load();
    window.addEventListener("hashchange", load);
    return () => window.removeEventListener("hashchange", load);
  }, [notify]);

  // Keyboard shortcuts: look the pressed combo up in the command list.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const combo = eventToCombo(e);
      if (!combo) return;
      const state = useStore.getState();
      const restricted = isTyping(e.target) || state.dialog !== null;
      const command = COMMANDS.find(
        (c) => keyFor(c, state.keymap) === combo && (!restricted || c.everywhere) && (!c.when || c.when(state)),
      );
      if (!command) return;
      e.preventDefault();
      command.run(state);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // First visit: offer the walk-through once the page has settled.
  useEffect(() => {
    if (useStore.getState().tourDone) return;
    const timer = setTimeout(() => {
      const state = useStore.getState();
      if (!state.tourDone && state.tourStep === null && state.dialog === null) state.startTour();
    }, 500);
    return () => clearTimeout(timer);
  }, []);

  const sideTab = tab === "stock" ? "stock" : "parts";

  return (
    <div className="app">
      <header className="topbar no-print">
        <div className="brand" aria-label="Woody">
          <svg viewBox="0 0 32 32" width="26" height="26" aria-hidden="true">
            <rect width="32" height="32" rx="7" fill="currentColor" />
            <path d="M6 20 20 12l6 3-14 8z" fill="#d9a05b" />
            <path d="M6 20v3l6 3v-3z" fill="#a8743a" />
            <path d="M12 23v3l14-8v-3z" fill="#c08a4a" />
          </svg>
        </div>
        <input
          className="project-name"
          value={project.name}
          maxLength={80}
          aria-label={t("Project name")}
          onChange={(e) => updateProject({ name: e.target.value })}
        />
        <nav className="segmented view-switch" aria-label={t("View")} data-tour="view-switch">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? "on" : ""} aria-current={view === v.id ? "page" : undefined} onClick={() => setView(v.id)}>
              {t(v.label)}
            </button>
          ))}
        </nav>
        <div className="topbar-actions">
          <button className="icon-btn" onClick={undo} disabled={!canUndo} aria-label={t("Undo")} title={t("Undo")}>
            <Icon name="undo" />
          </button>
          <button className="icon-btn" onClick={redo} disabled={!canRedo} aria-label={t("Redo")} title={t("Redo")}>
            <Icon name="redo" />
          </button>
          <button className="icon-btn" onClick={() => openDialog("share")} aria-label={t("Share")} title={t("Share")}>
            <Icon name="share" />
          </button>
          <button className="icon-btn" onClick={() => openDialog("projects")} aria-label={t("Projects")} title={t("Projects")}>
            <Icon name="folder" />
          </button>
          <button
            className="lang-btn"
            onClick={() => crossFade(() => setLang(lang === "sv" ? "en" : "sv"))}
            aria-label={lang === "sv" ? "Switch to English" : "Byt till svenska"}
            title={lang === "sv" ? "Switch to English" : "Byt till svenska"}
          >
            {LANGS.find((l) => l.id === lang)?.short}
          </button>
          <button className="icon-btn wide-only" onClick={startTour} aria-label={t("Tutorial")} title={t("Show the tutorial")}>
            <Icon name="help" />
          </button>
          <button className="cmd-button" onClick={() => openDialog("commands")} aria-label={t("Command menu")} title={t("Command menu")} data-tour="commands">
            <Icon name="search" />
            {menuKey && (
              <span className="keys wide-only">
                {comboKeys(menuKey).map((k) => (
                  <kbd key={k}>{k}</kbd>
                ))}
              </span>
            )}
          </button>
        </div>
      </header>

      {view === "cutlist" ? (
        <CutListView />
      ) : view === "plan" ? (
        <PlanView />
      ) : view === "shopping" ? (
        <ShoppingView />
      ) : narrow ? (
        <main className="workspace narrow">
          <Viewport />
          <section className="sheet-panel" data-tour={tab === "edit" ? "inspector" : undefined}>
            <div className="tabs" role="tablist">
              {(["parts", "edit", "stock"] as const).map((id) => (
                <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? "on" : ""} data-tour={id === "stock" ? "tab-stock" : undefined} onClick={() => setTab(id)}>
                  {id === "parts" ? t("Parts") : id === "edit" ? t("Edit") : t("Stock")}
                </button>
              ))}
            </div>
            <div className="panel-scroll">
              {tab === "parts" && <PartsPanel />}
              {tab === "edit" && <Inspector />}
              {tab === "stock" && <StockPanel />}
            </div>
          </section>
        </main>
      ) : (
        <main className="workspace">
          <aside className="side">
            <div className="tabs" role="tablist">
              <button role="tab" aria-selected={sideTab === "parts"} className={sideTab === "parts" ? "on" : ""} onClick={() => setTab("parts")}>
                {t("Parts")}
              </button>
              <button role="tab" aria-selected={sideTab === "stock"} className={sideTab === "stock" ? "on" : ""} data-tour="tab-stock" onClick={() => setTab("stock")}>
                {t("Stock")}
              </button>
            </div>
            <div className="panel-scroll">{sideTab === "parts" ? <PartsPanel /> : <StockPanel />}</div>
          </aside>
          <Viewport />
          <aside className="side right" data-tour="inspector">
            <div className="panel-title">{t("Selected part")}</div>
            <div className="panel-scroll">
              <Inspector />
            </div>
          </aside>
        </main>
      )}

      {dialog === "projects" && <ProjectsDialog />}
      {dialog === "templates" && <TemplateDialog />}
      {dialog === "shortcuts" && <ShortcutsDialog />}
      {dialog === "commands" && <CommandMenu />}
      {dialog === "share" && <ShareDialog />}
      <Tour />
      {toast && <Toast key={toast} message={toast} />}
    </div>
  );
}
