import type { Project } from "../types";
import { sanitizeProject } from "./stock";

/**
 * A project travels in the URL fragment (`#p=…`), which browsers never send to
 * a server. Format: `<version>.<base64url>`, version 1 = deflate-raw JSON,
 * version 0 = plain JSON for browsers without CompressionStream.
 */

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function pipe(bytes: Uint8Array<ArrayBuffer>, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

/** The project without ids and timestamps that the receiver regenerates anyway. */
export function exportable(project: Project) {
  const { id: _id, updatedAt: _updatedAt, ...rest } = project;
  return { app: "woody", version: 1, ...rest };
}

export async function encodeProject(project: Project): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify(exportable(project)));
  if (typeof CompressionStream === "undefined") return `0.${toBase64Url(json)}`;
  return `1.${toBase64Url(await pipe(json, new CompressionStream("deflate-raw")))}`;
}

export async function decodeProject(payload: string): Promise<Project | null> {
  try {
    const dot = payload.indexOf(".");
    const version = payload.slice(0, dot);
    let bytes: Uint8Array = fromBase64Url(payload.slice(dot + 1));
    if (version === "1") bytes = await pipe(bytes as Uint8Array<ArrayBuffer>, new DecompressionStream("deflate-raw"));
    else if (version !== "0") return null;
    return sanitizeProject(JSON.parse(new TextDecoder().decode(bytes)));
  } catch {
    return null;
  }
}

export async function shareUrl(project: Project): Promise<string> {
  const base = location.href.split("#")[0];
  return `${base}#p=${await encodeProject(project)}`;
}

export function payloadFromHash(hash: string): string | null {
  const match = /^#p=(.+)$/.exec(hash);
  return match ? match[1] : null;
}
