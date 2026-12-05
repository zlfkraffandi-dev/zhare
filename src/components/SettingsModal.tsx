import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { open } from "@tauri-apps/plugin-dialog";
import { FolderOpen, ShieldCheck, X } from "lucide-react";
import { useZhareStore } from "../stores/useZhareStore";

export function SettingsModal() {
  const { appInfo, showSettings, setShowSettings, updateSettings, openFolder } =
    useZhareStore();
  const [alias, setAlias] = useState("");

  useEffect(() => {
    if (appInfo) setAlias(appInfo.settings.alias);
  }, [appInfo, showSettings]);

  const pickDownloadDir = async () => {
    const dir = await open({ directory: true, multiple: false });
    if (dir && typeof dir === "string") {
      await updateSettings({ downloadDir: dir });
    }
  };

  const handleSaveAlias = async () => {
    if (alias.trim() && alias.trim() !== appInfo?.settings.alias) {
      await updateSettings({ alias: alias.trim() });
    }
  };

  return (
    <AnimatePresence>
      {showSettings && appInfo && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={() => setShowSettings(false)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ duration: 0.16 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[390px] rounded-[22px] bg-[#131720] border border-white/[0.1] shadow-[0_24px_60px_rgba(0,0,0,0.6)] overflow-hidden"
          >
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.07]">
              <h2 className="text-[14.5px] font-semibold text-[#F2F4F8]">
                Settings
              </h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="w-7 h-7 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#8A93A5] hover:text-white transition"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {/* Device Name */}
              <div>
                <label className="block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#8A93A5] mb-1.5">
                  Device Name
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={alias}
                    onChange={(e) => setAlias(e.target.value)}
                    onBlur={handleSaveAlias}
                    onKeyDown={(e) => e.key === "Enter" && handleSaveAlias()}
                    className="flex-1 h-9 px-3 rounded-xl bg-[#0B0D11] border border-white/[0.09] text-[13px] text-[#F2F4F8] focus:border-[#0A84FF]/60 focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={handleSaveAlias}
                    className="h-9 px-3.5 rounded-xl bg-[#0A84FF] hover:bg-[#1E90FF] text-white text-[12.5px] font-semibold transition"
                  >
                    Save
                  </button>
                </div>
              </div>

              {/* Save folder */}
              <div>
                <label className="block text-[11.5px] font-semibold uppercase tracking-[0.06em] text-[#8A93A5] mb-1.5">
                  Download Folder
                </label>
                <div className="flex items-center gap-2">
                  <div className="flex-1 h-9 px-3 rounded-xl bg-[#0B0D11] border border-white/[0.08] flex items-center text-[12px] font-mono-data text-[#C8D0DF] truncate">
                    {appInfo.settings.downloadDir}
                  </div>
                  <button
                    type="button"
                    onClick={pickDownloadDir}
                    className="h-9 px-3 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] text-[12px] font-medium text-[#E4E7EE] transition shrink-0"
                  >
                    Change
                  </button>
                  <button
                    type="button"
                    onClick={() => openFolder(appInfo.settings.downloadDir)}
                    className="w-9 h-9 rounded-xl bg-white/[0.06] hover:bg-white/[0.11] flex items-center justify-center text-[#9AA3B5] hover:text-white transition shrink-0"
                    title="Open download folder"
                  >
                    <FolderOpen className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Auto-accept incoming transfers (AirDrop style) */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="pr-3">
                  <p className="text-[13px] font-medium text-[#EEF1F7]">
                    Auto-accept incoming files
                  </p>
                  <p className="text-[11.5px] text-[#7D8596] mt-0.5">
                    Receive directly via top-right AirDrop banner without opening the app
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      autoAccept: !appInfo.settings.autoAccept,
                    })
                  }
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    appInfo.settings.autoAccept
                      ? "bg-[#30D158]"
                      : "bg-white/[0.14]"
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      appInfo.settings.autoAccept
                        ? "translate-x-5"
                        : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {/* Quick Save from Favorites */}
              <div className="flex items-center justify-between p-3 rounded-xl bg-white/[0.03] border border-white/[0.06]">
                <div className="pr-3">
                  <p className="text-[13px] font-medium text-[#EEF1F7]">
                    Quick Save from Favorites
                  </p>
                  <p className="text-[11.5px] text-[#7D8596] mt-0.5">
                    Auto-accept files from trusted devices without prompting
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings({
                      quickSaveFavorites: !appInfo.settings.quickSaveFavorites,
                    })
                  }
                  className={`w-11 h-6 rounded-full transition-colors p-0.5 shrink-0 ${
                    appInfo.settings.quickSaveFavorites
                      ? "bg-[#30D158]"
                      : "bg-white/[0.14]"
                  }`}
                >
                  <div
                    className={`w-5 h-5 rounded-full bg-white shadow transition-transform ${
                      appInfo.settings.quickSaveFavorites
                        ? "translate-x-5"
                        : "translate-x-0"
                    }`}
                  />
                </button>
              </div>

              {/* Network & Protocol Info */}
              <div className="rounded-xl bg-[#0B0D11] border border-white/[0.06] p-3 space-y-1.5">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-[#30D158]">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span>LocalSend v2.1 Compatible · TLS Encrypted</span>
                </div>
                <div className="text-[11px] font-mono-data text-[#7D8596] flex justify-between">
                  <span>Local IPs</span>
                  <span className="text-[#B8C0D0] truncate max-w-[210px]">
                    {appInfo.localIps.join(", ") || "None"}
                  </span>
                </div>
                <div className="text-[11px] font-mono-data text-[#7D8596] flex justify-between">
                  <span>HTTPS Port</span>
                  <span className="text-[#B8C0D0]">{appInfo.port}</span>
                </div>
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
