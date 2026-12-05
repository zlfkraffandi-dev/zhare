import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { File, Heart, Laptop, Monitor, Smartphone } from "lucide-react";
import { useZhareStore } from "../stores/useZhareStore";
import { formatBytes } from "../types/zhare";

export function IncomingModal() {
  const { incomingTransfer, respondIncoming } = useZhareStore();
  const [trustSender, setTrustSender] = useState(false);

  const renderIcon = () => {
    if (!incomingTransfer) return null;
    const m = incomingTransfer.senderModel.toLowerCase();
    if (incomingTransfer.senderType === "mobile" || m.includes("iphone"))
      return <Smartphone className="w-6 h-6 text-[#0A84FF]" />;
    if (m.includes("mac")) return <Laptop className="w-6 h-6 text-[#0A84FF]" />;
    return <Monitor className="w-6 h-6 text-[#0A84FF]" />;
  };

  return (
    <AnimatePresence>
      {incomingTransfer && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-md flex items-end sm:items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.96 }}
            transition={{ type: "spring", stiffness: 420, damping: 30 }}
            className="w-full max-w-[380px] rounded-[24px] bg-[#141821] border border-white/[0.12] shadow-[0_24px_64px_rgba(0,0,0,0.65)] p-5"
          >
            <div className="flex flex-col items-center text-center">
              <div className="w-14 h-14 rounded-full bg-[#0A84FF]/15 border border-[#0A84FF]/30 flex items-center justify-center mb-3">
                {renderIcon()}
              </div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[#5AC8FA]">
                Incoming Zhare
              </p>
              <h2 className="text-[17px] font-semibold text-[#F2F4F8] mt-0.5">
                {incomingTransfer.senderAlias}
              </h2>
              <p className="text-[12.5px] text-[#8A93A5] mt-1">
                wants to share{" "}
                <span className="text-[#EEF1F7] font-medium">
                  {incomingTransfer.files.length}{" "}
                  {incomingTransfer.files.length === 1 ? "item" : "items"}
                </span>{" "}
                ·{" "}
                <span className="font-mono-data">
                  {formatBytes(incomingTransfer.totalSize)}
                </span>
              </p>
            </div>

            {/* File list preview */}
            <div className="mt-4 rounded-2xl bg-[#0C0F15] border border-white/[0.06] max-h-36 overflow-y-auto p-2 space-y-1">
              {incomingTransfer.files.slice(0, 6).map((f) => (
                <div
                  key={f.id}
                  className="flex items-center gap-2 px-2 py-1.5 rounded-lg"
                >
                  <File className="w-3.5 h-3.5 text-[#7D8596] shrink-0" />
                  <span className="text-[12px] text-[#E4E7EE] truncate flex-1">
                    {f.fileName}
                  </span>
                  <span className="text-[11px] font-mono-data text-[#7D8596] shrink-0">
                    {formatBytes(f.size)}
                  </span>
                </div>
              ))}
              {incomingTransfer.files.length > 6 && (
                <p className="text-[11px] text-center text-[#7D8596] py-1">
                  +{incomingTransfer.files.length - 6} more files
                </p>
              )}
            </div>

            {!incomingTransfer.isFavorite && (
              <label className="mt-3.5 flex items-center gap-2 px-1 cursor-pointer text-[12px] text-[#9AA3B5] hover:text-[#E4E7EE] transition">
                <input
                  type="checkbox"
                  checked={trustSender}
                  onChange={(e) => setTrustSender(e.target.checked)}
                  className="rounded accent-[#0A84FF]"
                />
                <Heart className="w-3.5 h-3.5 text-[#FF453A]" />
                <span>Always auto-accept from {incomingTransfer.senderAlias}</span>
              </label>
            )}

            <div className="grid grid-cols-2 gap-2.5 mt-5">
              <button
                type="button"
                onClick={() => {
                  setTrustSender(false);
                  respondIncoming(false, false);
                }}
                className="h-10 rounded-xl bg-white/[0.07] hover:bg-white/[0.12] active:scale-[0.98] text-[13.5px] font-semibold text-[#D5DAE4] transition"
              >
                Decline
              </button>
              <button
                type="button"
                onClick={() => {
                  const fav = trustSender;
                  setTrustSender(false);
                  respondIncoming(true, fav);
                }}
                className="h-10 rounded-xl bg-[#0A84FF] hover:bg-[#1E90FF] active:scale-[0.98] text-[13.5px] font-semibold text-white shadow-[0_4px_16px_rgba(10,132,255,0.35)] transition"
              >
                Accept
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
