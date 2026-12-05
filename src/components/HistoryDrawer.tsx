import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Copy,
  FolderOpen,
  Trash2,
  X,
} from "lucide-react";
import { useZhareStore } from "../stores/useZhareStore";
import { formatBytes, formatRelativeTime } from "../types/zhare";

export function HistoryDrawer() {
  const { history, showHistory, setShowHistory, clearHistory, openFolder } =
    useZhareStore();

  return (
    <AnimatePresence>
      {showHistory && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setShowHistory(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex justify-end"
        >
          <motion.div
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 420, damping: 36 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[340px] h-full bg-[#11151D] border-l border-white/[0.09] flex flex-col shadow-2xl"
          >
            <div className="flex items-center justify-between px-4 py-3.5 border-b border-white/[0.07]">
              <h2 className="text-[14px] font-semibold text-[#F2F4F8]">
                Transfer History
              </h2>
              <div className="flex items-center gap-1">
                {history.length > 0 && (
                  <button
                    type="button"
                    onClick={clearHistory}
                    className="w-7 h-7 rounded-lg hover:bg-[#FF453A]/15 text-[#8A93A5] hover:text-[#FF453A] flex items-center justify-center transition"
                    title="Clear history"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowHistory(false)}
                  className="w-7 h-7 rounded-lg hover:bg-white/[0.08] text-[#8A93A5] hover:text-white flex items-center justify-center transition"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {history.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-center px-6">
                  <p className="text-[13px] font-medium text-[#8A93A5]">
                    No transfers yet
                  </p>
                  <p className="text-[11.5px] text-[#5F687A] mt-1">
                    Sent and received files will show up here
                  </p>
                </div>
              ) : (
                history.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <div
                          className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                            item.direction === "receive"
                              ? "bg-[#30D158]/15 text-[#30D158]"
                              : "bg-[#0A84FF]/15 text-[#5AC8FA]"
                          }`}
                        >
                          {item.direction === "receive" ? (
                            <ArrowDownLeft className="w-3.5 h-3.5" />
                          ) : (
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[12.5px] font-medium text-[#EEF1F7] truncate">
                            {item.fileNames[0] ?? `${item.fileCount} files`}
                            {item.fileCount > 1
                              ? ` +${item.fileCount - 1}`
                              : ""}
                          </p>
                          <p className="text-[11px] text-[#7D8596] truncate">
                            {item.direction === "receive" ? "From" : "To"}{" "}
                            {item.peerAlias} ·{" "}
                            <span className="font-mono-data">
                              {formatBytes(item.totalSize)}
                            </span>
                          </p>
                        </div>
                      </div>
                      <span className="text-[10.5px] text-[#677082] shrink-0">
                        {formatRelativeTime(item.timestamp)}
                      </span>
                    </div>

                    {item.savedDir && (
                      <button
                        type="button"
                        onClick={() => openFolder(item.savedDir!)}
                        className="mt-2 h-6 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#C8D0DF] inline-flex items-center gap-1 transition"
                      >
                        <FolderOpen className="w-3 h-3" />
                        Open folder
                      </button>
                    )}

                    {item.textPreview && (
                      <button
                        type="button"
                        onClick={() =>
                          navigator.clipboard.writeText(item.textPreview!)
                        }
                        className="mt-2 h-6 px-2 rounded-md bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-[#C8D0DF] inline-flex items-center gap-1 transition"
                      >
                        <Copy className="w-3 h-3" />
                        Copy text
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
