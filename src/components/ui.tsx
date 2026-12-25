import { useEffect, useRef, useState, type ReactNode } from "react";
import { t } from "../i18n";

/** Millimetres for display: at most one decimal, no trailing zero. */
export function fmt(value: number): string {
  return String(Math.round(value * 10) / 10);
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, [query]);
  return matches;
}

interface NumberFieldProps {
  label: string;
  value: number;
  onChange(value: number): void;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  disabled?: boolean;
  title?: string;
}

/**
 * Numeric input that keeps what you type while you type it (so "12." or an
 * empty box is fine) and only commits valid numbers. Accepts a decimal comma.
 */
export function NumberField({ label, value, onChange, min, max, step = 1, unit = "mm", disabled, title }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const clamp = (n: number) => Math.min(max ?? Infinity, Math.max(min ?? -Infinity, n));

  const commit = (text: string) => {
    const n = Number(text.replace(",", ".").trim());
    if (text.trim() === "" || !Number.isFinite(n)) return;
    const next = clamp(n);
    if (next !== value) onChange(next);
  };

  return (
    <label className="field" title={title}>
      <span className="field-label">{label}</span>
      <span className="field-input">
        <input
          type="text"
          inputMode="decimal"
          disabled={disabled}
          value={draft ?? fmt(value)}
          onFocus={(e) => e.currentTarget.select()}
          onChange={(e) => {
            setDraft(e.target.value);
            commit(e.target.value);
          }}
          onBlur={() => setDraft(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const delta = (e.key === "ArrowUp" ? step : -step) * (e.shiftKey ? 10 : 1);
              const next = clamp(Math.round((value + delta) * 100) / 100);
              setDraft(null);
              if (next !== value) onChange(next);
            }
          }}
        />
        {unit && <span className="field-unit">{unit}</span>}
      </span>
    </label>
  );
}

export function TextField({ label, value, onChange }: { label: string; value: string; onChange(v: string): void }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-input">
        <input type="text" value={value} maxLength={60} onChange={(e) => onChange(e.target.value)} />
      </span>
    </label>
  );
}

/** Modal built on the native dialog element, so focus trapping and Escape come for free. */
export function Modal({ title, onClose, children, blockCancel }: { title: string; onClose(): void; children: ReactNode; blockCancel?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      className="modal"
      onClose={onClose}
      onCancel={(e) => {
        if (blockCancel) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === ref.current && !blockCancel) onClose();
      }}
    >
      <div className="modal-body">
        <header className="modal-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label={t("Close")}>
            <Icon name="close" />
          </button>
        </header>
        {children}
      </div>
    </dialog>
  );
}

const ICONS = {
  close: "M6 6l12 12M18 6L6 18",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 010 12h-3",
  redo: "M15 14l5-5-5-5M20 9H10a6 6 0 000 12h3",
  plus: "M12 5v14M5 12h14",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  fit: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5",
  ruler: "M3 16L16 3l5 5L8 21zM7.5 11.5l2 2M10.5 8.5l2 2M13.5 5.5l2 2",
  share: "M12 15V3M8 7l4-4 4 4M5 12v8h14v-8",
  folder: "M3 6h6l2 2h10v11H3z",
  print: "M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z",
  floor: "M12 3v18M3 12h18M8 7l4-4 4 4M8 17l4 4 4-4M7 8l-4 4 4 4M17 8l4 4-4 4",
  height: "M12 3v18M8 7l4-4 4 4M8 17l4 4 4-4",
  rotate: "M20 12a8 8 0 1 1-2.6-5.9M20 4v5h-5",
  screw: "M7 4h10l-2 3H9zM12 7v13M9.5 10l5 1.5M9.5 13.5l5 1.5M10.5 17l3 1",
  nail: "M8 4h8M12 4v16",
  chevron: "M6 9l6 6 6-6",
  eye: "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 9a3 3 0 100 6 3 3 0 000-6z",
  eyeOff: "M3 3l18 18M10.6 5.1A10.6 10.6 0 0112 5c6.4 0 10 7 10 7a17 17 0 01-3.2 4M6.5 6.6A16.6 16.6 0 002 12s3.6 7 10 7a10 10 0 004.6-1.1M9.9 9.9a3 3 0 004.2 4.2",
  pencil: "M4 20h4L19 9l-4-4L4 16zM13 7l4 4",
  layers: "M12 3l9 5-9 5-9-5zM3 12.5l9 5 9-5M3 17l9 5 9-5",
  alert: "M12 4l9 16H3zM12 10v4M12 17v.5",
  check: "M5 12.5l4.5 4.5L19 7.5",
  down: "M12 4v12M7 11l5 5 5-5M5 20h14",
  flip: "M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7",
  search: "M11 4a7 7 0 100 14 7 7 0 000-14zM16.5 16.5L21 21",
  help: "M12 21a9 9 0 100-18 9 9 0 000 18zM9.6 9.4a2.5 2.5 0 114 2c-.9.6-1.6 1.1-1.6 2.3M12 17v.4",
  external: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
} as const;

export function Icon({ name }: { name: keyof typeof ICONS }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d={ICONS[name]} />
    </svg>
  );
}
