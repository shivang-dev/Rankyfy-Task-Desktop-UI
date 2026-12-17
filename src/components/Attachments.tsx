import { useState } from "react";
import { Download, ExternalLink, FileArchive, FileText, FileSpreadsheet, File as FileIcon, Mic, Video } from "lucide-react";

import { clipLength, fileSize, kindOf, type Attachment } from "../lib/files";
import { cn } from "../lib/format";
import { Modal, openExternal } from "./ui";

function iconFor(a: Attachment) {
  const name = a.name.toLowerCase();
  if (/\.(zip|rar|7z|tar|gz)$/.test(name)) return FileArchive;
  if (/\.(csv|xlsx?|ods|numbers)$/.test(name)) return FileSpreadsheet;
  if (/\.(pdf|docx?|odt|txt|md|rtf|pages)$/.test(name)) return FileText;
  if (a.type.startsWith("audio/")) return Mic;
  if (a.type.startsWith("video/")) return Video;
  return FileIcon;
}

/** The files of a message: pictures in a grid, clips that play, other files as cards. */
export function Attachments({ files }: { files: Attachment[] }) {
  const [viewing, setViewing] = useState<Attachment | null>(null);
  if (files.length === 0) return null;
  const images = files.filter((f) => kindOf(f) === "image" && f.url);
  const rest = files.filter((f) => !images.includes(f));
  return (
    <div className="mt-1.5 flex max-w-[560px] flex-col gap-1.5">
      {images.length > 0 && (
        <div className={cn("grid gap-1.5", images.length === 1 ? "grid-cols-1" : "grid-cols-2 sm:grid-cols-3")}>
          {images.map((f) => (
            <button
              key={f.key}
              type="button"
              onClick={() => setViewing(f)}
              title={f.name}
              className={cn(
                "overflow-hidden rounded-lg border border-line bg-ink-50 transition-opacity hover:opacity-90",
                images.length === 1 ? "max-h-[320px] w-fit max-w-full" : "aspect-square",
              )}
            >
              <img src={f.url!} alt={f.name} loading="lazy" className={cn("block", images.length === 1 ? "max-h-[320px] max-w-full object-contain" : "size-full object-cover")} />
            </button>
          ))}
        </div>
      )}
      {rest.map((f) => {
        const kind = kindOf(f);
        if (kind === "audio" && f.url) {
          return (
            <div key={f.key} className="flex max-w-[400px] items-center gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5">
              <Mic className="size-4 shrink-0 text-ink-500" strokeWidth={1.75} />
              <audio src={f.url} controls preload="metadata" className="h-8 min-w-0 flex-1" />
              {f.duration ? <span className="shrink-0 font-mono text-[12px] tabular-nums text-ink-500">{clipLength(f.duration)}</span> : null}
            </div>
          );
        }
        if (kind === "video" && f.url) {
          return (
            <video key={f.key} src={f.url} controls preload="metadata" className="max-h-[320px] max-w-full rounded-lg border border-line bg-black" />
          );
        }
        return <FileCard key={f.key} file={f} />;
      })}
      {viewing && (
        <Modal label={viewing.name} onClose={() => setViewing(null)} className="flex max-w-[min(1100px,94vw)] flex-col overflow-hidden">
          <div className="flex items-center gap-2 border-b border-line px-4 py-2.5">
            <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink-900">{viewing.name}</span>
            <span className="font-mono text-[12px] tabular-nums text-ink-500">{viewing.size > 0 && fileSize(viewing.size)}</span>
            <button
              type="button"
              onClick={() => viewing.url && openExternal(viewing.url)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-line-strong px-3 text-[13px] font-medium text-ink-800 transition-colors hover:bg-ink-50"
            >
              <ExternalLink className="size-3.5" strokeWidth={1.75} />
              Open
            </button>
          </div>
          <div className="flex min-h-0 items-center justify-center bg-ink-50 p-3">
            <img src={viewing.url!} alt={viewing.name} className="max-h-[78vh] max-w-full object-contain" />
          </div>
        </Modal>
      )}
    </div>
  );
}

function FileCard({ file }: { file: Attachment }) {
  const Icon = iconFor(file);
  return (
    <button
      type="button"
      disabled={!file.url}
      onClick={() => file.url && openExternal(file.url)}
      title={`Open ${file.name}`}
      className="group flex w-full max-w-[360px] items-center gap-3 rounded-lg border border-line bg-surface px-3 py-2 text-left transition-colors hover:bg-ink-50 disabled:cursor-default"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-ink-100 text-ink-700">
        <Icon className="size-[18px]" strokeWidth={1.5} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[13.5px] font-medium text-ink-900">{file.name}</span>
        <span className="block font-mono text-[12px] tabular-nums text-ink-500">
          {file.size > 0 ? fileSize(file.size) : "File"}
          {file.duration ? ` · ${clipLength(file.duration)}` : ""}
        </span>
      </span>
      {file.url && <Download className="size-4 shrink-0 text-ink-300 transition-colors group-hover:text-ink-700" strokeWidth={1.75} />}
    </button>
  );
}
