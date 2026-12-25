import { useEffect, useMemo, useRef, useState } from "react";
import { COMMANDS, GROUP_ORDER, GROUP_TITLES, keyFor } from "../commands";
import { t } from "../i18n";
import { comboKeys } from "../lib/keys";
import { stockLabel } from "../lib/stock";
import { useStore, type State } from "../store";
import { Icon } from "./ui";

interface Item {
  id: string;
  title: string;
  group: string;
  key: string | null;
  run(s: State): void;
}

/** Every word of the query must appear in the title or group; earlier matches rank higher. */
function score(item: Item, words: string[]): number {
  const title = item.title.toLowerCase();
  const text = `${title} ${item.group.toLowerCase()}`;
  let total = 0;
  for (const word of words) {
    const at = text.indexOf(word);
    if (at < 0) return -1;
    total += at + (title.startsWith(word) ? 0 : 5);
  }
  return total;
}

export function CommandMenu() {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const openDialog = useStore((s) => s.openDialog);
  const keymap = useStore((s) => s.keymap);
  const projects = useStore((s) => s.projects);
  const currentId = useStore((s) => s.currentId);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const items = useMemo<Item[]>(() => {
    const state = useStore.getState();
    const project = projects[currentId];
    const base: Item[] = [];
    for (const group of GROUP_ORDER) {
      for (const c of COMMANDS) {
        if (c.group !== group || c.id === "help.commands" || (c.when && !c.when(state))) continue;
        base.push({ id: c.id, title: t(c.title), group: t(GROUP_TITLES[c.group]), key: keyFor(c, keymap), run: c.run });
      }
    }
    for (const stock of project.stock) {
      base.push({
        id: `add:${stock.id}`,
        title: stock.kind === "sheet" ? t("Add panel: {name}", { name: stockLabel(stock) }) : t("Add board: {name}", { name: stockLabel(stock) }),
        group: t("Add part"),
        key: null,
        run: (s) => {
          s.setView("design");
          s.setAddStockId(stock.id);
          s.addPart(stock.id);
        },
      });
    }
    for (const p of Object.values(projects).sort((a, b) => b.updatedAt - a.updatedAt)) {
      if (p.id === currentId) continue;
      base.push({ id: `open:${p.id}`, title: t("Open project: {name}", { name: p.name }), group: t("Projects"), key: null, run: (s) => s.openProject(p.id) });
    }
    return base;
  }, [keymap, projects, currentId]);

  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length === 0) return items;
    return items
      .map((item) => ({ item, s: score(item, words) }))
      .filter((x) => x.s >= 0)
      .sort((a, b) => a.s - b.s)
      .map((x) => x.item);
  }, [items, query]);

  const index = Math.min(active, Math.max(0, shown.length - 1));

  useEffect(() => {
    list.current?.querySelector(".cmd.on")?.scrollIntoView({ block: "nearest" });
  }, [index, shown]);

  const run = (item: Item | undefined) => {
    if (!item) return;
    openDialog(null);
    item.run(useStore.getState());
  };

  const grouped = query.trim() === "";

  return (
    <dialog
      ref={dialog}
      className="cmdk"
      aria-label={t("Command menu")}
      onClose={() => {
        if (useStore.getState().dialog === "commands") openDialog(null);
      }}
      onClick={(e) => {
        if (e.target === dialog.current) openDialog(null);
      }}
    >
      <div className="cmdk-body">
        <div className="cmdk-search">
          <Icon name="search" />
          <input
            autoFocus
            type="text"
            placeholder={t("Type a command or search…")}
            aria-label={t("Search commands")}
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setActive(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((index + 1) % Math.max(1, shown.length));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((index - 1 + shown.length) % Math.max(1, shown.length));
              } else if (e.key === "Enter") {
                e.preventDefault();
                run(shown[index]);
              }
            }}
          />
          <kbd>Esc</kbd>
        </div>
        <div className="cmdk-list" ref={list} role="listbox" aria-label={t("Commands")}>
          {shown.length === 0 && <p className="cmdk-empty">{t("Nothing matches “{query}”.", { query })}</p>}
          {shown.map((item, i) => (
            <div key={item.id}>
              {grouped && (i === 0 || shown[i - 1].group !== item.group) && <div className="cmdk-group">{item.group}</div>}
              <button
                role="option"
                aria-selected={i === index}
                className={`cmd ${i === index ? "on" : ""}`}
                onPointerMove={() => i !== index && setActive(i)}
                onClick={() => run(item)}
              >
                <span className="cmd-title">{item.title}</span>
                {!grouped && <span className="cmd-group">{item.group}</span>}
                {item.key && (
                  <span className="keys">
                    {comboKeys(item.key).map((k) => (
                      <kbd key={k}>{k}</kbd>
                    ))}
                  </span>
                )}
              </button>
            </div>
          ))}
        </div>
      </div>
    </dialog>
  );
}
