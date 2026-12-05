import { motion, AnimatePresence } from "framer-motion";
import {
  AlertCircle,
  CheckCircle2,
  Copy,
  FolderOpen,
  X,
} from "lucide-react";
import { useState } from "react";
import { useZhareStore } from "../stores/useZhareStore";
import { formatBytes, formatSpeed } from "../types/zhare";

export function TransferToast() {
  const {
    activeTransfer,
    receivedText,
    cancelActiveTransfer,
    dismissTransfer,
    setReceivedText,
    openFolder,
  } = useZhareStore();
  const [copied, setCopied] = useState(false);

  const pct =
    activeTransfer && activeTransfer.totalBytes > 0
      ? Math.min(
          100,
          Math.round(
            (activeTransfer.bytesTransferred / activeTransfer.totalBytes) * 100
          )
        )
      : activeTransfer?.status === "completed"
      ? 100
      : 0;

  return (
    <div className="px-5 pb-3 shrink-0 space-y-2">
      <AnimatePresence>
        {receivedText && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="rounded-2xl bg-[#141A26] border border-[#0A84FF]/35 p-3.5 shadow-[0_8px_24px_rgba(0,0,0,0.4)]"
          >
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-[12px] font-semibold text-[#5AC8FA]">
                Text from {receivedText.senderAlias}
              </span>
              <button
                type="button"
                onClick={() => setReceivedText(null)}
                className="text-[#7D8596] hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="text-[12.5px] text-[#EEF1F7] bg-[#0B0D11] rounded-xl p-2.5 max-h-24 overflow-y-auto break-words select-text">
              {receivedText.text}
            </p>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(receivedText.text);
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }}
              className="mt-2 h-7 px-3 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-[12px] font-semibold inline-flex items-center gap-1.5 transition"
            >
              <Copy className="w-3 h-3" />
              {copied ? "Copied!" : "Copy text"}
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {activeTransfer && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 8 }}
            className="rounded-2xl bg-[#131722] border border-white/[0.1] p-3.5 shadow-[0_10px_28px_rgba(0,0,0,0.45)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  {activeTransfer.status === "completed" && (
                    <CheckCircle2 className="w-4 h-4 text-[#30D158] shrink-0" />
                  )}
                  {(activeTransfer.status === "error" ||
                    activeTransfer.status === "declined" ||
                    activeTransfer.status === "cancelled") && (
                    <AlertCircle className="w-4 h-4 text-[#FF453A] shrink-0" />
                  )}
                  <span className="text-[12.5px] font-semibold text-[#F2F4F8] truncate">
                    {activeTransfer.status === "waiting" &&
                      `Waiting for ${activeTransfer.peerAlias}...`}
                    {activeTransfer.status === "transferring" &&
                      `${
                        activeTransfer.direction === "send"
                          ? "Sending to"
                          : "Receiving from"
                      } ${activeTransfer.peerAlias}`}
                    {activeTransfer.status === "completed" &&
                      `${
                        activeTransfer.direction === "send" ? "Sent to" : "Received from"
                      } ${activeTransfer.peerAlias}`}
                    {activeTransfer.status === "declined" &&
                      `Declined by ${activeTransfer.peerAlias}`}
                    {activeTransfer.status === "cancelled" && "Transfer cancelled"}
                    {activeTransfer.status === "error" && "Transfer failed"}
                  </span>
                </div>
                <p className="text-[11px] text-[#8A93A5] truncate mt-0.5">
                  {activeTransfer.errorMessage ??
                    activeTransfer.currentFile ??
                    `${activeTransfer.filesDone}/${activeTransfer.filesTotal} files`}
                </p>
              </div>

              {activeTransfer.status === "transferring" ||
              activeTransfer.status === "waiting" ? (
                <button
                  type="button"
                  onClick={cancelActiveTransfer}
                  className="h-7 px-2.5 rounded-lg bg-white/[0.06] hover:bg-[#FF453A]/20 text-[11.5px] font-medium text-[#C8D0DF] hover:text-[#FF453A] transition shrink-0"
                >
                  Cancel
                </button>
              ) : (
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeTransfer.status === "completed" &&
                    activeTransfer.savedDir && (
                      <button
                        type="button"
                        onClick={() => openFolder(activeTransfer.savedDir!)}
                        className="h-7 px-2.5 rounded-lg bg-[#30D158]/15 hover:bg-[#30D158]/25 text-[#30D158] text-[11.5px] font-semibold flex items-center gap-1 transition"
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        Open
                      </button>
                    )}
                  <button
                    type="button"
                    onClick={dismissTransfer}
                    className="w-7 h-7 rounded-lg hover:bg-white/[0.08] flex items-center justify-center text-[#7D8596] hover:text-white transition"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {(activeTransfer.status === "transferring" ||
              activeTransfer.status === "completed") && (
              <div className="mt-2.5">
                <div className="h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-150 ${
                      activeTransfer.status === "completed"
                        ? "bg-[#30D158]"
                        : "bg-[#0A84FF]"
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="flex items-center justify-between mt-1.5 text-[11px] font-mono-data text-[#8A93A5]">
                  <span>
                    {formatBytes(activeTransfer.bytesTransferred)} /{" "}
                    {formatBytes(activeTransfer.totalBytes)}
                  </span>
                  <span>
                    {activeTransfer.status === "transferring"
                      ? `${formatSpeed(activeTransfer.speedBps)} · ${pct}%`
                      : `${activeTransfer.filesTotal} file(s) · ${formatSpeed(
                          activeTransfer.speedBps
                        )}`}
                  </span>
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
