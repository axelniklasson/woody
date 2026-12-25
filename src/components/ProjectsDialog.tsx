import { useRef, useState } from "react";
import { t } from "../i18n";
import { copyShareLink, downloadProject } from "../lib/actions";
import { sanitizeProject } from "../lib/stock";
import { useStore } from "../store";
import { Icon, Modal } from "./ui";

export function ProjectsDialog() {
  const openDialog = useStore((s) => s.openDialog);
  const notify = useStore((s) => s.notify);
  const onClose = () => openDialog(null);
  const projects = useStore((s) => s.projects);
  const currentId = useStore((s) => s.currentId);
  const openProject = useStore((s) => s.openProject);
  const newProject = useStore((s) => s.newProject);
  const deleteProject = useStore((s) => s.deleteProject);
  const importProject = useStore((s) => s.importProject);
  const fileInput = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState<string | null>(null);

  const sorted = Object.values(projects).sort((a, b) => b.updatedAt - a.updatedAt);

  const importFile = async (file: File) => {
    try {
      const project = sanitizeProject(JSON.parse(await file.text()));
      if (!project) throw new Error("not a project");
      importProject(project);
      notify(t("Imported “{name}”", { name: project.name }));
      onClose();
    } catch {
      notify(t("That file is not a Woody project"));
    }
  };

  return (
    <Modal title={t("Projects")} onClose={onClose}>
      <ul className="project-list">
        {sorted.map((p) => (
          <li key={p.id} className={p.id === currentId ? "on" : ""}>
            <button
              className="project-open"
              onClick={() => {
                openProject(p.id);
                onClose();
              }}
            >
              <strong>{p.name}</strong>
              <span className="muted">
                {p.parts.length === 1 ? t("1 part") : t("{n} parts", { n: p.parts.length })} · {new Date(p.updatedAt).toLocaleDateString()}
              </span>
            </button>
            {confirming === p.id ? (
              <>
                <button className="btn danger" onClick={() => { deleteProject(p.id); setConfirming(null); }}>
                  {t("Delete")}
                </button>
                <button className="btn" onClick={() => setConfirming(null)}>{t("Keep")}</button>
              </>
            ) : (
              <button className="icon-btn" aria-label={t("Delete {name}", { name: p.name })} onClick={() => setConfirming(p.id)}>
                <Icon name="trash" />
              </button>
            )}
          </li>
        ))}
      </ul>
      <footer className="modal-foot spread">
        <button className="btn primary" onClick={() => { newProject(); onClose(); }}>
          <Icon name="plus" />
          {t("New project")}
        </button>
        <button className="btn" onClick={() => fileInput.current?.click()}>{t("Import file")}</button>
        <button className="btn" onClick={() => downloadProject(projects[currentId])}>{t("Export current")}</button>
        <button className="btn" onClick={() => void copyShareLink(projects[currentId], notify)}>
          <Icon name="share" />
          {t("Copy share link")}
        </button>
        <input
          ref={fileInput}
          type="file"
          accept=".json,application/json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void importFile(file);
            e.target.value = "";
          }}
        />
      </footer>
    </Modal>
  );
}
