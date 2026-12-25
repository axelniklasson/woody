import { useEffect, useState } from "react";
import { t } from "../i18n";
import { copyText } from "../lib/actions";
import { shareUrl } from "../lib/share";
import { useLang, useProject, useStore } from "../store";
import { renderShareImage } from "./shareImage";
import { Icon, Modal } from "./ui";

/** What there is to share, made ready when the dialog opens. */
interface Ready {
  /** Opens the plan in Woody. */
  link: string;
  /** The picture, or null where it could not be drawn. */
  file: File | null;
  /** The picture again, as an address the preview can show. */
  preview: string | null;
}

/**
 * Shows the picture of the project and sends it, with the link that opens the plan,
 * to the device's own share sheet. Where there is none, the picture can be saved and
 * the link copied.
 */
export function ShareDialog() {
  const project = useProject();
  const lang = useLang();
  const openDialog = useStore((s) => s.openDialog);
  const notify = useStore((s) => s.notify);
  const [ready, setReady] = useState<Ready | null>(null);

  // Everything is made before the Share button can be pressed: the share sheet
  // only opens from inside the press itself, with nothing left to wait for.
  useEffect(() => {
    let stale = false;
    let preview: string | null = null;
    void (async () => {
      const site = (location.host + location.pathname).replace(/\/$/, "");
      const [link, blob] = await Promise.all([shareUrl(project), renderShareImage(project, site).catch(() => null)]);
      if (stale) return;
      const file = blob ? new File([blob], `${fileName(project.name)}.png`, { type: "image/png" }) : null;
      preview = blob ? URL.createObjectURL(blob) : null;
      setReady({ link, file, preview });
    })();
    return () => {
      stale = true;
      if (preview) URL.revokeObjectURL(preview);
    };
    // The picture is of the project as it was when the dialog opened.
  }, [project.id, lang]);

  const text = t("{name}, made with Woody", { name: project.name });
  const withPicture = !!ready?.file && typeof navigator.canShare === "function" && navigator.canShare({ files: [ready.file] });
  const canShare = !!ready && (withPicture || typeof navigator.share === "function");

  const share = () => {
    if (!ready) return;
    const data: ShareData = { title: project.name, text, url: ready.link };
    if (withPicture) data.files = [ready.file!];
    navigator.share(data).catch((error: unknown) => {
      // Closing the share sheet without choosing is not a failure.
      if ((error as DOMException)?.name !== "AbortError") notify(t("Sharing did not work here. Save the picture and copy the link instead."));
    });
  };

  const save = () => {
    if (!ready?.file || !ready.preview) return;
    const link = document.createElement("a");
    link.href = ready.preview;
    link.download = ready.file.name;
    link.click();
  };

  const copy = async () => {
    if (!ready) return;
    if (await copyText(ready.link)) notify(t("Share link copied"));
    else window.prompt(t("Copy this link"), ready.link);
  };

  return (
    <Modal title={t("Share")} onClose={() => openDialog(null)}>
      <div className="share-preview">
        {ready?.preview ? (
          <img src={ready.preview} alt={t("A picture of {name} to share", { name: project.name })} />
        ) : (
          <p className="muted">{ready ? t("The picture could not be drawn here. The link still works.") : t("Drawing the picture…")}</p>
        )}
      </div>
      <p className="note">{t("The link opens this plan in Woody. The whole plan travels in the link itself, so nothing is uploaded.")}</p>
      <div className="modal-foot spread">
        {canShare && (
          <button className="btn primary" onClick={share}>
            <Icon name="share" />
            {t("Share…")}
          </button>
        )}
        <button className={`btn ${canShare ? "" : "primary"}`} disabled={!ready?.file} onClick={save}>
          <Icon name="down" />
          {t("Save picture")}
        </button>
        <button className="btn" disabled={!ready} onClick={() => void copy()}>
          <Icon name="copy" />
          {t("Copy link")}
        </button>
      </div>
    </Modal>
  );
}

function fileName(name: string): string {
  return name.replace(/[^\p{L}\p{N}\- ]+/gu, "").trim().replace(/\s+/g, "-").toLowerCase() || "woody";
}
