import { useEffect, useState, useRef } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Copy, File, Image as ImageIcon, Laptop, Monitor, Smartphone, X } from "lucide-react";
import {
  AppInfo,
  IncomingTransfer,
  ReceivedTextToast,
  TransferProgress,
} from "../types/zhare";

type BannerState =
  | { kind: "idle" }
  | { kind: "incoming"; data: IncomingTransfer }
  | { kind: "receiving"; data: TransferProgress }
  | { kind: "complete"; data: TransferProgress }
  | { kind: "text"; data: ReceivedTextToast };

export function AirDropBanner() {
  const [state, setState] = useState<BannerState>({ kind: "idle" });
  const [platform, setPlatform] = useState<"macos" | "windows" | "linux">("macos");
  const [copied, setCopied] = useState(false);
  const hoveredRef = useRef(false);
  const timerRef = useRef<number | null>(null);

  const clearAutoHide = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  };

  const hideBanner = async () => {
    clearAutoHide();
    setState({ kind: "idle" });
    try {
      await invoke("hide_banner");
    } catch {
      // ignore
    }
  };

  const scheduleAutoHide = (ms: number) => {
    clearAutoHide();
    timerRef.current = window.setTimeout(() => {
      if (!hoveredRef.current) {
        hideBanner();
      }
    }, ms);
  };

  useEffect(() => {
    invoke<AppInfo>("get_app_info")
      .then((info) => setPlatform(info.platform))
      .catch(() => {});

    const unlisteners: Array<() => void> = [];

    const setup = async () => {
      unlisteners.push(
        await listen<IncomingTransfer>("incoming-transfer", (e) => {
          clearAutoHide();
          setState({ kind: "incoming", data: e.payload });
        })
      );

      unlisteners.push(
        await listen<string>("incoming-expired", () => {
          hideBanner();
        })
      );

      unlisteners.push(
        await listen<TransferProgress>("transfer-progress", (e) => {
          const ev = e.payload;
          if (ev.direction !== "receive") return;

          if (ev.status === "transferring" || ev.status === "waiting") {
            clearAutoHide();
            setState({ kind: "receiving", data: ev });
          } else if (ev.status === "completed") {
            setState({ kind: "complete", data: ev });
            scheduleAutoHide(14000);
          } else if (
            ev.status === "cancelled" ||
            ev.status === "declined" ||
            ev.status === "error"
          ) {
            hideBanner();
          }
        })
      );

      unlisteners.push(
        await listen<ReceivedTextToast>("text-received", (e) => {
          setState({ kind: "text", data: e.payload });
          scheduleAutoHide(14000);
        })
      );
    };

    setup();
    return () => {
      clearAutoHide();
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  if (state.kind === "idle") {
    return null;
  }

  const renderAvatar = (deviceType?: string) => (
    <div className="relative w-10 h-10 shrink-0">
      <div className="w-10 h-10 rounded-full bg-gradient-to-b from-[#2E384A] to-[#1A202C] border border-white/[0.15] flex items-center justify-center text-[#E5E5EA]">
        {deviceType === "mobile" ? (
          <Smartphone className="w-5 h-5" />
        ) : platform === "macos" ? (
          <Monitor className="w-5 h-5" />
        ) : (
          <Laptop className="w-5 h-5" />
        )}
      </div>
      {/* Bottom-right mini Zhare signal badge (just like AirDrop's mini badge) */}
      <div className="absolute -bottom-0.5 -right-0.5 w-[18px] h-[18px] rounded-full bg-[#24262C] border border-white/25 flex items-center justify-center shadow">
        <svg width="11" height="11" viewBox="0 0 24 24" fill="none" className="text-[#5AC8FA]">
          <path
            d="M6.2 17.8A8.5 8.5 0 1 1 17.8 17.8"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            opacity="0.65"
          />
          <path
            d="M8.8 15.2A5 5 0 1 1 15.2 15.2"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <circle cx="12" cy="12" r="2.2" fill="#FFFFFF" />
        </svg>
      </div>
    </div>
  );

  // 1. RECEIVING BANNER (matches Screenshot 1: Avatar + "Zhare / Receiving a photo" + blue bar + x)
  if (state.kind === "receiving") {
    const ev = state.data;
    const pct =
      ev.totalBytes > 0
        ? Math.max(4, Math.min(100, Math.round((ev.bytesTransferred / ev.totalBytes) * 100)))
        : 12;
    const summary = ev.fileSummary ?? "a file";
    const isPhoto = summary.includes("photo");

    return (
      <div
        onMouseEnter={() => {
          hoveredRef.current = true;
        }}
        onMouseLeave={() => {
          hoveredRef.current = false;
        }}
        className="w-screen h-screen p-1.5 select-none"
      >
        <div className="w-full h-full rounded-[22px] bg-[#1C1D20]/[0.96] border border-white/[0.15] px-4 py-3 flex flex-col justify-between text-[#F5F5F7]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {renderAvatar()}
              <div className="min-w-0">
                <p className="text-[14px] font-semibold leading-tight text-[#F5F5F7] truncate">
                  Zhare
                </p>
                <p className="text-[13px] text-[#D8D8DC] leading-tight mt-0.5 truncate">
                  Receiving {summary}
                </p>
              </div>
            </div>

            <div className="w-[42px] h-[42px] rounded-[9px] bg-white/[0.08] border border-white/[0.14] flex items-center justify-center shrink-0">
              {isPhoto ? (
                <ImageIcon className="w-5 h-5 text-[#8E8E93]" />
              ) : (
                <File className="w-5 h-5 text-[#8E8E93]" />
              )}
            </div>
          </div>

          <div className="h-px bg-white/[0.1] my-0.5" />

          <div className="flex items-center gap-2.5">
            <div className="flex-1 h-[7px] rounded-full bg-white/[0.16] overflow-hidden">
              <div
                className="h-full rounded-full bg-[#0A84FF] transition-[width] duration-150"
                style={{ width: `${pct}%` }}
              />
            </div>
            <button
              type="button"
              onClick={async () => {
                await invoke("cancel_transfer", { transferId: ev.transferId });
                hideBanner();
              }}
              className="w-[18px] h-[18px] rounded-full bg-white/[0.26] hover:bg-white/[0.4] flex items-center justify-center text-[#1C1D20] transition shrink-0"
              title="Cancel transfer"
            >
              <X className="w-3 h-3" strokeWidth={2.8} />
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 2. COMPLETE BANNER (matches Screenshot 2: "Zhare Complete / Received a photo" + real thumbnail + Show in Finder / Open)
  if (state.kind === "complete") {
    const ev = state.data;
    const summary = ev.fileSummary ?? "a file";
    const revealLabel = platform === "macos" ? "Show in Finder" : "Show in Explorer";
    const targetFile = ev.savedFilePath ?? ev.savedDir ?? "";

    return (
      <div
        onMouseEnter={() => {
          hoveredRef.current = true;
          clearAutoHide();
        }}
        onMouseLeave={() => {
          hoveredRef.current = false;
          scheduleAutoHide(6000);
        }}
        className="w-screen h-screen p-1.5 select-none group"
      >
        <div className="relative w-full h-full rounded-[22px] bg-[#1C1D20]/[0.96] border border-white/[0.15] px-4 py-3 flex flex-col justify-between text-[#F5F5F7]">
          {/* Subtle dismiss on hover */}
          <button
            type="button"
            onClick={hideBanner}
            className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 w-5 h-5 rounded-full bg-white/[0.14] hover:bg-white/[0.24] flex items-center justify-center text-[#D8D8DC] transition z-10"
            title="Dismiss"
          >
            <X className="w-3 h-3" />
          </button>

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              {renderAvatar()}
              <div className="min-w-0">
                <p className="text-[14px] font-semibold leading-tight text-[#F5F5F7] truncate">
                  Zhare Complete
                </p>
                <p className="text-[13px] text-[#D8D8DC] leading-tight mt-0.5 truncate">
                  Received {summary}
                </p>
              </div>
            </div>

            <div className="w-[44px] h-[44px] rounded-[10px] overflow-hidden bg-white/[0.08] border border-white/[0.16] flex items-center justify-center shrink-0">
              {ev.thumbnail ? (
                <img
                  src={ev.thumbnail}
                  alt={ev.currentFile}
                  className="w-full h-full object-cover"
                />
              ) : (
                <File className="w-5 h-5 text-[#AEAEB2]" />
              )}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={async () => {
                if (ev.savedFilePath) {
                  await invoke("reveal_file", { path: ev.savedFilePath });
                } else if (ev.savedDir) {
                  await invoke("open_folder", { path: ev.savedDir });
                }
                hideBanner();
              }}
              className="h-[32px] rounded-full bg-white/[0.13] hover:bg-white/[0.2] active:scale-[0.98] text-[13px] font-medium text-[#F5F5F7] transition"
            >
              {revealLabel}
            </button>
            <button
              type="button"
              onClick={async () => {
                if (targetFile) {
                  await invoke("open_file", { path: targetFile });
                }
                hideBanner();
              }}
              className="h-[32px] rounded-full bg-white/[0.13] hover:bg-white/[0.2] active:scale-[0.98] text-[13px] font-medium text-[#F5F5F7] transition"
            >
              Open
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 3. INCOMING PROMPT BANNER (when Auto-Accept is turned OFF in settings)
  if (state.kind === "incoming") {
    const inc = state.data;
    const count = inc.files.length;
    const allImg = inc.files.every((f) => f.fileType.startsWith("image/"));
    const label =
      count === 1
        ? allImg
          ? "a photo"
          : inc.files[0].fileName
        : allImg
        ? `${count} photos`
        : `${count} files`;

    return (
      <div className="w-screen h-screen p-1.5 select-none">
        <div className="w-full h-full rounded-[22px] bg-[#1C1D20]/[0.96] border border-white/[0.15] px-4 py-3 flex flex-col justify-between text-[#F5F5F7]">
          <div className="flex items-center gap-3 min-w-0">
            {renderAvatar(inc.senderType)}
            <div className="min-w-0">
              <p className="text-[14px] font-semibold leading-tight text-[#F5F5F7] truncate">
                {inc.senderAlias}
              </p>
              <p className="text-[12.5px] text-[#D8D8DC] leading-tight mt-0.5 truncate">
                wants to share {label}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={async () => {
                await invoke("respond_incoming", {
                  sessionId: inc.sessionId,
                  accept: false,
                  addFavorite: false,
                });
                hideBanner();
              }}
              className="h-[32px] rounded-full bg-white/[0.13] hover:bg-white/[0.2] active:scale-[0.98] text-[13px] font-medium text-[#F5F5F7] transition"
            >
              Decline
            </button>
            <button
              type="button"
              onClick={async () => {
                await invoke("respond_incoming", {
                  sessionId: inc.sessionId,
                  accept: true,
                  addFavorite: false,
                });
              }}
              className="h-[32px] rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] active:scale-[0.98] text-[13px] font-semibold text-white transition"
            >
              Accept
            </button>
          </div>
        </div>
      </div>
    );
  }

  // 4. RECEIVED TEXT BANNER
  const txt = state.data;
  return (
    <div
      onMouseEnter={() => {
        hoveredRef.current = true;
        clearAutoHide();
      }}
      onMouseLeave={() => {
        hoveredRef.current = false;
        scheduleAutoHide(6000);
      }}
      className="w-screen h-screen p-1.5 select-none"
    >
      <div className="w-full h-full rounded-[22px] bg-[#1C1D20]/[0.96] border border-white/[0.15] px-4 py-3 flex flex-col justify-between text-[#F5F5F7]">
        <div className="flex items-center gap-3 min-w-0">
          {renderAvatar()}
          <div className="min-w-0 flex-1">
            <p className="text-[13.5px] font-semibold leading-tight text-[#F5F5F7] truncate">
              Text from {txt.senderAlias}
            </p>
            <p className="text-[12.5px] text-[#D8D8DC] leading-tight mt-0.5 truncate">
              {txt.text}
            </p>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={hideBanner}
            className="h-[32px] rounded-full bg-white/[0.13] hover:bg-white/[0.2] text-[13px] font-medium text-[#F5F5F7] transition"
          >
            Dismiss
          </button>
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(txt.text);
              setCopied(true);
              setTimeout(() => hideBanner(), 600);
            }}
            className="h-[32px] rounded-full bg-[#0A84FF] hover:bg-[#1E90FF] text-[13px] font-semibold text-white inline-flex items-center justify-center gap-1.5 transition"
          >
            <Copy className="w-3.5 h-3.5" />
            {copied ? "Copied" : "Copy"}
          </button>
        </div>
      </div>
    </div>
  );
}
