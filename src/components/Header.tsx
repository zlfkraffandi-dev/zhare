import { useState, useRef, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  ChevronDown,
  Clock,
  EyeOff,
  Globe,
  Heart,
  Minus,
  Settings,
  X,
} from "lucide-react";
import { useZhareStore } from "../stores/useZhareStore";

const VISIBILITY_OPTIONS = [
  {
    id: "everyone" as const,
    label: "Everyone",
    desc: "Anyone on the same Wi-Fi",
    icon: Globe,
    dot: "bg-[#30D158]",
  },
  {
    id: "favorites" as const,
    label: "Favorites",
    desc: "Only trusted devices",
    icon: Heart,
    dot: "bg-[#0A84FF]",
  },
  {
    id: "off" as const,
    label: "Hidden",
    desc: "Receive off",
    icon: EyeOff,
    dot: "bg-[#6E7685]",
  },
];

export function Header() {
  const {
    appInfo,
    updateSettings,
    setShowSettings,
    setShowHistory,
    setWindowMode,
    history,
  } = useZhareStore();
  const [visOpen, setVisOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setVisOpen(false);
      }
    };
    window.addEventListener("mousedown", onClickOutside);
    return () => window.removeEventListener("mousedown", onClickOutside);
  }, []);

  const currentVis =
    VISIBILITY_OPTIONS.find(
      (v) => v.id === (appInfo?.settings.visibility ?? "everyone")
    ) ?? VISIBILITY_OPTIONS[0];
  const primaryIp = appInfo?.localIps[0] ?? "Scanning LAN...";
  const isMac = appInfo?.platform === "macos";

  return (
    <div className="shrink-0 border-b border-white/[0.06]">
      {/* Custom native-feeling frameless drag bar */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between px-4 pt-2.5 pb-1 select-none"
      >
        {isMac ? (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWindowMode("hide")}
              className="w-3 h-3 rounded-full bg-[#FF5F57] hover:brightness-110 transition"
              title="Hide to Menu Bar"
            />
            <button
              type="button"
              onClick={() => getCurrentWindow().minimize()}
              className="w-3 h-3 rounded-full bg-[#FEBC2E] hover:brightness-110 transition"
              title="Minimize"
            />
            <span className="w-3 h-3 rounded-full bg-white/[0.12]" />
          </div>
        ) : (
          <span
            data-tauri-drag-region
            className="text-[11px] font-semibold tracking-[0.04em] uppercase text-[#6D7688]"
          >
            Zhare
          </span>
        )}

        {isMac ? (
          <span
            data-tauri-drag-region
            className="text-[11.5px] font-medium text-[#7D8596]"
          >
            Zhare
          </span>
        ) : (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => getCurrentWindow().minimize()}
              className="w-6 h-6 rounded-md hover:bg-white/[0.08] flex items-center justify-center text-[#8A93A5] hover:text-white transition"
              title="Minimize"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setWindowMode("hide")}
              className="w-6 h-6 rounded-md hover:bg-[#FF453A]/20 flex items-center justify-center text-[#8A93A5] hover:text-[#FF453A] transition"
              title="Hide to System Tray"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Main Device & Controls Header */}
      <header
        data-tauri-drag-region
        className="flex items-center justify-between px-5 pt-1.5 pb-3.5"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-3 min-w-0"
        >
          <div className="w-9 h-9 rounded-[11px] bg-gradient-to-b from-[#162238] to-[#0E1420] border border-white/[0.1] flex items-center justify-center shadow-[0_2px_10px_rgba(10,132,255,0.18)] shrink-0 pointer-events-none">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              className="text-[#0A84FF]"
            >
              <path
                d="M6.2 17.8A8.5 8.5 0 1 1 17.8 17.8"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
                opacity="0.5"
              />
              <path
                d="M8.6 15.4A5.2 5.2 0 1 1 15.4 15.4"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                opacity="0.82"
              />
              <circle cx="12" cy="12" r="2.1" fill="#F2F4F8" />
              <path
                d="M9.6 18.6L12 16.2L14.4 18.6"
                stroke="#0A84FF"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <div className="min-w-0 pointer-events-none">
            <h1 className="text-[15px] font-semibold tracking-[-0.015em] text-[#F2F4F8] truncate">
              {appInfo?.alias ?? "Zhare"}
            </h1>
            <p className="text-[11px] text-[#7D8596] font-mono-data truncate">
              {primaryIp}
              {appInfo?.port ? `:${appInfo.port}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Visibility selector pill */}
          <div className="relative" ref={menuRef}>
            <button
              type="button"
              onClick={() => setVisOpen((o) => !o)}
              className="flex items-center gap-1.5 h-8 px-2.5 rounded-full bg-white/[0.05] hover:bg-white/[0.09] active:scale-[0.98] border border-white/[0.08] text-[12px] font-medium text-[#E4E7EE] transition"
              title="Receiving visibility"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${currentVis.dot}`} />
              <span>{currentVis.label}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#8A93A5]" />
            </button>

            <AnimatePresence>
              {visOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6, scale: 0.96 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4, scale: 0.96 }}
                  transition={{ duration: 0.14 }}
                  className="absolute right-0 mt-1.5 w-52 rounded-2xl bg-[#151922] border border-white/[0.1] shadow-[0_14px_36px_rgba(0,0,0,0.55)] p-1.5 z-40"
                >
                  {VISIBILITY_OPTIONS.map((opt) => {
                    const Icon = opt.icon;
                    const active = opt.id === currentVis.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => {
                          updateSettings({ visibility: opt.id });
                          setVisOpen(false);
                        }}
                        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left transition ${
                          active
                            ? "bg-[#0A84FF]/15 text-[#F2F4F8]"
                            : "hover:bg-white/[0.06] text-[#C6CCD8]"
                        }`}
                      >
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active ? "text-[#0A84FF]" : "text-[#8A93A5]"
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="text-[12.5px] font-medium leading-tight">
                            {opt.label}
                          </div>
                          <div className="text-[11px] text-[#7D8596] leading-tight mt-0.5">
                            {opt.desc}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <button
            type="button"
            onClick={() => setShowHistory(true)}
            className="relative w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.09] active:scale-95 border border-white/[0.07] text-[#9AA3B5] hover:text-[#F2F4F8] transition"
            title="Transfer history"
          >
            <Clock className="w-4 h-4" />
            {history.length > 0 && (
              <span className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full bg-[#0A84FF]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="w-8 h-8 rounded-full flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.09] active:scale-95 border border-white/[0.07] text-[#9AA3B5] hover:text-[#F2F4F8] transition"
            title="Settings"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>
    </div>
  );
}
