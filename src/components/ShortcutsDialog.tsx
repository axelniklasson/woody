import { useEffect, useState } from "react";
import { COMMANDS, GROUP_ORDER, GROUP_TITLES, keyFor, type Command } from "../commands";
import { t } from "../i18n";
import { comboKeys, eventToCombo } from "../lib/keys";
import { useStore } from "../store";
import { Icon, Modal } from "./ui";

export function ShortcutsDialog() {
  const openDialog = useStore((s) => s.openDialog);
  const keymap = useStore((s) => s.keymap);
  const setKey = useStore((s) => s.setKey);
  const resetKey = useStore((s) => s.resetKey);
  const resetKeys = useStore((s) => s.resetKeys);
  const notify = useStore((s) => s.notify);
  /** Id of the command whose next key press becomes its shortcut. */
  const [recording, setRecording] = useState<string | null>(null);

  useEffect(() => {
    if (!recording) return;
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const combo = eventToCombo(e);
      if (!combo) return;
      setRecording(null);
      if (combo === "escape") return;
      const command = COMMANDS.find((c) => c.id === recording)!;
      const clash = COMMANDS.find((c) => c.id !== recording && keyFor(c, keymap) === combo);
      if (clash) {
        setKey(clash.id, null);
        notify(t("Removed that shortcut from “{name}”", { name: t(clash.title).replace(/…$/, "") }));
      }
      if (combo === command.key) resetKey(command.id);
      else setKey(command.id, combo);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [recording, keymap, setKey, resetKey, notify]);

  const changed = Object.keys(keymap).length > 0;

  return (
    <Modal title={t("Keyboard shortcuts")} onClose={() => openDialog(null)} blockCancel={recording !== null}>
      <p className="note">{t("Click a shortcut, then press the keys you want for it. Esc cancels.")}</p>
      <div className="modal-scroll">
        {GROUP_ORDER.map((group) => (
          <section key={group}>
            <h3 className="section-title">{t(GROUP_TITLES[group])}</h3>
            {COMMANDS.filter((c) => c.group === group).map((c) => (
              <Row
                key={c.id}
                command={c}
                combo={keyFor(c, keymap)}
                overridden={c.id in keymap}
                recording={recording === c.id}
                onRecord={() => setRecording(recording === c.id ? null : c.id)}
                onClear={() => setKey(c.id, null)}
                onReset={() => resetKey(c.id)}
              />
            ))}
          </section>
        ))}
      </div>
      <footer className="modal-foot">
        <button className="btn" disabled={!changed} onClick={resetKeys}>
          {t("Reset all to defaults")}
        </button>
        <button className="btn primary" onClick={() => openDialog(null)}>
          {t("Done")}
        </button>
      </footer>
    </Modal>
  );
}

interface RowProps {
  command: Command;
  combo: string | null;
  overridden: boolean;
  recording: boolean;
  onRecord(): void;
  onClear(): void;
  onReset(): void;
}

function Row({ command, combo, overridden, recording, onRecord, onClear, onReset }: RowProps) {
  const title = t(command.title).replace(/…$/, "");
  return (
    <div className="shortcut-row">
      <span className="shortcut-title">{title}</span>
      {overridden && (
        <button className="link-btn" onClick={onReset} title={command.key ? t("Back to the default") : t("Back to the default (none)")}>
          {t("Reset")}
        </button>
      )}
      <button className={`shortcut-key ${recording ? "recording" : ""}`} onClick={onRecord} aria-label={t("Change shortcut for {name}", { name: title })}>
        {recording ? (
          t("Press keys…")
        ) : combo ? (
          <span className="keys">
            {comboKeys(combo).map((k) => (
              <kbd key={k}>{k}</kbd>
            ))}
          </span>
        ) : (
          <span className="muted">{t("Set shortcut")}</span>
        )}
      </button>
      <button className="icon-btn small" disabled={!combo} onClick={onClear} aria-label={t("Remove shortcut for {name}", { name: title })} title={t("Remove shortcut")}>
        <Icon name="close" />
      </button>
    </div>
  );
}
