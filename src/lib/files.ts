import { invoke, isTauri } from "@tauri-apps/api/core";

import { request } from "./api";

/** A file sent in a message. `url` is filled in by the server when it is read. */
export interface Attachment {
  key: string;
  name: string;
  type: string;
  size: number;
  /** Seconds, for voice and video clips. */
  duration?: number | null;
  url?: string | null;
}

export const MAX_FILES = 10;
export const MAX_FILE_BYTES = 100 * 1024 * 1024;

interface UploadLink {
  upload_url: string;
  url: string | null;
  attachment: Attachment;
}

/** What kind of preview a file gets. */
export function kindOf(file: { type: string; name: string }): "image" | "video" | "audio" | "file" {
  const type = file.type.toLowerCase();
  if (type.startsWith("image/") && !type.includes("svg")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return "file";
}

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(bytes < 10 * 1024 * 1024 ? 1 : 0)} MB`;
}

export function clipLength(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/**
 * Uploads one file for a conversation: the server gives a signed link, and
 * the bytes go straight to storage. In the app the upload runs in Rust, so
 * the bucket needs no browser rules for it.
 */
export async function uploadFile(conversationId: string, file: File, duration?: number): Promise<Attachment> {
  const type = file.type || "application/octet-stream";
  const link = await request<UploadLink>("POST", `/agency/chat/conversations/${conversationId}/uploads`, {
    file_name: file.name,
    file_type: type,
    size: file.size,
  });
  const bytes = new Uint8Array(await file.arrayBuffer());
  let status: number;
  if (isTauri()) {
    status = await invoke<number>("upload", bytes, { headers: { "x-upload-url": link.upload_url, "x-content-type": type } });
  } else {
    const res = await fetch(link.upload_url, { method: "PUT", body: bytes, headers: { "Content-Type": type } });
    status = res.status;
  }
  if (status < 200 || status >= 300) throw new Error(`${file.name} could not be uploaded`);
  return { ...link.attachment, url: link.url ?? URL.createObjectURL(file), duration: duration ?? null };
}
