import { open } from "@tauri-apps/plugin-dialog";
import { motion } from "framer-motion";
import {
  File,
  FileImage,
  FileText,
  FileVideo,
  Folder,
  FolderPlus,
  Plus,
  Send,
  Trash2,
  Type,
  X,
} from "lucide-react";
import { useZhareStore } from "../stores/useZhareStore";
import { formatBytes, StagedItem } from "../types/zhare";

function ItemIcon({ item }: { item: StagedItem }) {
  if (item.isDir) return <Folder className="w-4 h-4 text-[#0A84FF]" />;
  if (item.mimeType.startsWith("image/"))
    return <FileImage className="w-4 h-4 text-[#5AC8FA]" />;
  if (item.mimeType.startsWith("video/"))
    return <FileVideo className="w-4 h-4 text-[#FF9F0A]" />;
  if (item.mimeType.startsWith("text/"))
    return <FileText className="w-4 h-4 text-[#30D158]" />;
  return <File className="w-4 h-4 text-[#9AA3B5]" />;
}

export function DropZone() {
  const {
    stagedItems,
    stagedText,
    isTextMode,
    isDragOver,
    devices,
    addPaths,
    removeStagedItem,
    clearStaged,
    setStagedText,
    setTextMode,
    sendToDevice,
  } = useZhareStore();

  const pickFiles = async () => {
    const res = await open({ multiple: true, directory: false });
    if (!res) return;
    await addPaths(Array.isArray(res) ? res : [res]);
  };

  const pickFolder = async () => {
    const res = await open({ multiple: true, directory: true });
    if (!res) return;
    await addPaths(Array.isArray(res) ? res : [res]);
  };

  const totalSize = stagedItems.reduce((acc, i) => acc + i.size, 0);
  const totalFiles = stagedItems.reduce((acc, i) => acc + i.fileCount, 0);

  // Text sharing mode
  if (isTextMode) {
    return (
      <section className="flex-1 flex flex-col px-5 pb-4 min-h-0">
        <div className="flex-1 flex flex-col rounded-2xl bg-[#11151D] border border-white/[0.09] p-3.5 min-h-0">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[12px] font-semibold text-[#C8D0DF] flex items-center gap-1.5">
              <Type className="w-3.5 h-3.5 text-[#0A84FF]" />
              Share text or link
            </span>
            <button
              type="button"
              onClick={() => setTextMode(false)}
              className="text-[11.5px] text-[#8A93A5] hover:text-white transition"
            >
              Back to files
            </button>
          </div>
          <textarea
            value={stagedText}
            onChange={(e) => setStagedText(e.target.value)}
            placeholder="Paste a link, code snippet, or note — then tap a nearby device above..."
            className="flex-1 w-full resize-none bg-[#0B0D11] rounded-xl p-3 text-[13px] text-[#F2F4F8] placeholder-[#5F687A] border border-white/[0.07] focus:border-[#0A84FF]/50 focus:outline-none"
            autoFocus
          />
          {devices.length === 1 && stagedText.trim() && (
            <button
              type="button"
              onClick={() => sendToDevice(devices[0].fingerprint)}
              className="mt-2.5 w-full h-9 rounded-xl bg-[#0A84FF] hover:bg-[#1E90FF] active:scale-[0.99] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 transition"
            >
              <Send className="w-3.5 h-3.5" />
              Send to {devices[0].alias}
            </button>
          )}
        </div>
      </section>
    );
  }

  // Staged files queue view
  if (stagedItems.length > 0) {
    return (
      <section className="flex-1 flex flex-col px-5 pb-4 min-h-0">
        <div
          className={`flex-1 flex flex-col rounded-2xl bg-[#11151D] border transition-colors min-h-0 overflow-hidden ${
            isDragOver
              ? "border-[#0A84FF] bg-[#0A84FF]/[0.06]"
              : "border-white/[0.09]"
          }`}
        >
          <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/[0.06]">
            <div>
              <span className="text-[12.5px] font-semibold text-[#F2F4F8]">
                {totalFiles} {totalFiles === 1 ? "file" : "files"} ready
              </span>
              <span className="ml-2 text-[11.5px] font-mono-data text-[#8A93A5]">
                {formatBytes(totalSize)}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={pickFiles}
                className="h-7 px-2 rounded-lg bg-white/[0.05] hover:bg-white/[0.1] text-[11.5px] text-[#D5DAE4] flex items-center gap-1 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
              <button
                type="button"
                onClick={clearStaged}
                className="w-7 h-7 rounded-lg bg-white/[0.04] hover:bg-[#FF453A]/15 text-[#8A93A5] hover:text-[#FF453A] flex items-center justify-center transition"
                title="Clear all"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto px-2.5 py-2 space-y-1">
            {stagedItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center gap-2.5 px-2.5 py-2 rounded-xl bg-white/[0.03] hover:bg-white/[0.05] group transition"
              >
                <div className="w-8 h-8 rounded-lg bg-white/[0.05] flex items-center justify-center shrink-0">
                  <ItemIcon item={item} />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[12.5px] font-medium text-[#EEF1F7] truncate">
                    {item.name}
                  </p>
                  <p className="text-[11px] font-mono-data text-[#7D8596]">
                    {formatBytes(item.size)}
                    {item.isDir ? ` · ${item.fileCount} files` : ""}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => removeStagedItem(item.id)}
                  className="w-6 h-6 rounded-full opacity-60 group-hover:opacity-100 hover:bg-white/[0.1] flex items-center justify-center text-[#9AA3B5] transition"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          {/* Quick-send footer CTA */}
          <div className="px-3.5 py-2.5 border-t border-white/[0.06] bg-white/[0.02]">
            {devices.length === 1 ? (
              <button
                type="button"
                onClick={() => sendToDevice(devices[0].fingerprint)}
                className="w-full h-9 rounded-xl bg-[#0A84FF] hover:bg-[#1E90FF] active:scale-[0.99] text-white text-[13px] font-semibold flex items-center justify-center gap-1.5 shadow-[0_4px_16px_rgba(10,132,255,0.3)] transition"
              >
                <Send className="w-3.5 h-3.5" />
                Send to {devices[0].alias}
              </button>
            ) : (
              <p className="text-[12px] text-center text-[#8A93A5]">
                {devices.length > 1
                  ? "Tap any device avatar above to start sending"
                  : "Waiting for a nearby device to appear above..."}
              </p>
            )}
          </div>
        </div>
      </section>
    );
  }

  // Quick Share-style clean Dropzone
  return (
    <section className="flex-1 flex flex-col px-5 pb-4 min-h-0">
      <motion.div
        animate={{ scale: isDragOver ? 0.99 : 1 }}
        transition={{ type: "spring", stiffness: 500, damping: 32 }}
        onClick={pickFiles}
        className={`flex-1 rounded-[22px] border-[1.5px] border-dashed flex flex-col items-center justify-center p-6 cursor-pointer transition-all ${
          isDragOver
            ? "border-[#0A84FF] bg-[#0A84FF]/[0.09] shadow-[inset_0_0_40px_rgba(10,132,255,0.12)]"
            : "border-white/[0.13] bg-[#10131A] hover:border-white/[0.22] hover:bg-[#131720]"
        }`}
      >
        <div
          className={`w-14 h-14 rounded-full flex items-center justify-center mb-4 transition-colors ${
            isDragOver
              ? "bg-[#0A84FF] text-white shadow-[0_0_28px_rgba(10,132,255,0.45)]"
              : "bg-[#192336] text-[#5AC8FA]"
          }`}
        >
          <Plus className="w-6 h-6" strokeWidth={2.2} />
        </div>

        <p className="text-[15px] font-semibold text-[#F2F4F8] tracking-[-0.01em]">
          {isDragOver ? "Release to stage files" : "Drop files or folders to send"}
        </p>
        <p className="text-[12px] text-[#7D8596] mt-1">
          Full Wi-Fi speed · Original quality · No size limit
        </p>

        <div
          className="flex items-center gap-2 mt-5"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            type="button"
            onClick={pickFiles}
            className="h-8 px-3.5 rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] active:scale-95 text-white text-[12.5px] font-semibold flex items-center gap-1.5 shadow-[0_2px_12px_rgba(10,132,255,0.3)] transition"
          >
            <Plus className="w-3.5 h-3.5" />
            Select files
          </button>
          <button
            type="button"
            onClick={pickFolder}
            className="h-8 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] active:scale-95 border border-white/[0.08] text-[#D5DAE4] text-[12.5px] font-medium flex items-center gap-1.5 transition"
          >
            <FolderPlus className="w-3.5 h-3.5 text-[#8A93A5]" />
            Folder
          </button>
          <button
            type="button"
            onClick={() => setTextMode(true)}
            className="h-8 px-3 rounded-full bg-white/[0.06] hover:bg-white/[0.11] active:scale-95 border border-white/[0.08] text-[#D5DAE4] text-[12.5px] font-medium flex items-center gap-1.5 transition"
          >
            <Type className="w-3.5 h-3.5 text-[#8A93A5]" />
            Text
          </button>
        </div>
      </motion.div>
    </section>
  );
}
