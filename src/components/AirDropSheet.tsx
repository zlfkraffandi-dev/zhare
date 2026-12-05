import { useEffect } from "react";
import { motion } from "framer-motion";
import {
  Check,
  File,
  Folder,
  Laptop,
  Maximize2,
  Monitor,
  RefreshCw,
  Server,
  Smartphone,
  Tablet,
  X,
} from "lucide-react";
import { useZhareStore } from "../stores/useZhareStore";
import { formatBytes, formatSpeed, NearbyDevice } from "../types/zhare";

function PeerIcon({ device }: { device: NearbyDevice }) {
  const model = device.deviceModel.toLowerCase();
  const type = device.deviceType.toLowerCase();
  if (type === "mobile" || model.includes("iphone") || model.includes("android")) {
    return <Smartphone className="w-6 h-6" />;
  }
  if (model.includes("ipad") || model.includes("tablet")) {
    return <Tablet className="w-6 h-6" />;
  }
  if (model.includes("mac") || model.includes("darwin") || model.includes("book")) {
    return <Laptop className="w-6 h-6" />;
  }
  if (type === "server" || type === "headless") {
    return <Server className="w-6 h-6" />;
  }
  return <Monitor className="w-6 h-6" />;
}

export function AirDropSheet() {
  const {
    appInfo,
    devices,
    stagedItems,
    isScanning,
    activeTransfer,
    refreshDevices,
    sendToDevice,
    cancelActiveTransfer,
    clearStaged,
    dismissTransfer,
    setWindowMode,
  } = useZhareStore();

  const totalSize = stagedItems.reduce((acc, i) => acc + i.size, 0);
  const totalFiles = stagedItems.reduce((acc, i) => acc + i.fileCount, 0);
  const firstItem = stagedItems[0];

  const isBusy =
    activeTransfer?.status === "waiting" ||
    activeTransfer?.status === "transferring";
  const isCompleted = activeTransfer?.status === "completed";

  const handleClose = async () => {
    if (isBusy) {
      await cancelActiveTransfer();
    }
    clearStaged();
    dismissTransfer();
    await setWindowMode("hide");
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        handleClose();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isBusy]);

  return (
    <div className="h-screen w-screen flex flex-col rounded-[18px] bg-[#242529]/[0.97] border border-white/[0.14] text-[#F5F5F7] overflow-hidden">
      {/* Top AirDrop Header (draggable) */}
      <div
        data-tauri-drag-region
        className="flex items-center justify-between px-4 pt-4 pb-3.5 shrink-0 cursor-default"
      >
        <div
          data-tauri-drag-region
          className="flex items-center gap-3 min-w-0"
        >
          {/* Circular Zhare Avatar with subtle corner badge like AirDrop */}
          <div className="relative w-10 h-10 shrink-0 pointer-events-none">
            <div className="w-10 h-10 rounded-full bg-gradient-to-b from-[#1E355A] to-[#111927] border border-white/[0.16] flex items-center justify-center shadow-inner">
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                className="text-[#389BFF]"
              >
                <path
                  d="M6.2 17.8A8.5 8.5 0 1 1 17.8 17.8"
                  stroke="currentColor"
                  strokeWidth="1.9"
                  strokeLinecap="round"
                  opacity="0.55"
                />
                <path
                  d="M8.6 15.4A5.2 5.2 0 1 1 15.4 15.4"
                  stroke="currentColor"
                  strokeWidth="2.1"
                  strokeLinecap="round"
                  opacity="0.9"
                />
                <circle cx="12" cy="12" r="2.1" fill="#F5F5F7" />
                <path
                  d="M9.6 18.6L12 16.2L14.4 18.6"
                  stroke="#389BFF"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="absolute -bottom-0.5 -right-0.5 w-4 h-4 rounded-full bg-[#2F3136] border border-white/20 flex items-center justify-center text-[#D1D1D6]">
              {appInfo?.platform === "macos" ? (
                <Laptop className="w-2.5 h-2.5" />
              ) : (
                <Monitor className="w-2.5 h-2.5" />
              )}
            </div>
          </div>

          <div className="min-w-0 pointer-events-none">
            <h1 className="text-[16px] font-semibold leading-tight tracking-[-0.015em] text-[#F5F5F7]">
              Zhare
            </h1>
            <p className="text-[12.5px] text-[#A1A1A6] leading-tight mt-0.5 truncate">
              As {appInfo?.alias ?? "This Device"}
            </p>
          </div>
        </div>

        {/* Right File/Photo Thumbnail Preview (identical to AirDrop top-right preview) */}
        {firstItem && (
          <div className="relative shrink-0 ml-3 pointer-events-none">
            {stagedItems.length > 1 && (
              <div className="absolute -top-1 -left-1 w-[42px] h-[42px] rounded-[7px] bg-white/[0.1] border border-white/[0.15] -rotate-6" />
            )}
            <div className="relative w-[42px] h-[42px] rounded-[7px] overflow-hidden bg-[#17181C] border border-white/[0.18] flex items-center justify-center shadow-md">
              {firstItem.thumbnail ? (
                <img
                  src={firstItem.thumbnail}
                  alt={firstItem.name}
                  className="w-full h-full object-cover"
                />
              ) : firstItem.isDir ? (
                <Folder className="w-5 h-5 text-[#389BFF]" />
              ) : (
                <File className="w-5 h-5 text-[#B4B6BD]" />
              )}
            </div>
            {totalFiles > 1 && (
              <span className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[#0A84FF] text-white text-[10px] font-bold flex items-center justify-center shadow">
                {totalFiles}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Hairline divider */}
      <div className="h-px bg-white/[0.11] mx-4 shrink-0" />

      {/* Center Nearby Devices Area */}
      <div className="flex-1 flex flex-col items-center justify-center px-4 py-3 relative min-h-0">
        {/* Subtle top-right rescan button */}
        <button
          type="button"
          onClick={() => refreshDevices()}
          className="absolute top-2.5 right-3.5 w-6 h-6 rounded-full hover:bg-white/[0.08] flex items-center justify-center text-[#8E8E93] hover:text-[#F5F5F7] transition"
          title="Rescan nearby devices"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${isScanning ? "animate-spin text-[#0A84FF]" : ""}`}
          />
        </button>

        {devices.length === 0 ? (
          <div className="flex flex-col items-center text-center">
            <div className="relative w-12 h-12 flex items-center justify-center mb-2">
              <span className="absolute inset-0 rounded-full border border-[#0A84FF]/40 animate-radar-1" />
              <div className="relative w-10 h-10 rounded-full bg-white/[0.07] border border-white/[0.12] flex items-center justify-center text-[#8E8E93]">
                <Monitor className="w-5 h-5" />
              </div>
            </div>
            <p className="text-[13px] font-medium text-[#D1D1D6]">
              Looking for nearby devices...
            </p>
            <p className="text-[11.5px] text-[#8E8E93] mt-0.5">
              Make sure Zhare or LocalSend is open on the other device
            </p>
          </div>
        ) : (
          <div className="flex items-start justify-center gap-5 overflow-x-auto max-w-full px-2 py-1">
            {devices.map((device) => {
              const isPeerActive =
                activeTransfer &&
                activeTransfer.peerFingerprint === device.fingerprint;
              const pct =
                isPeerActive && activeTransfer.totalBytes > 0
                  ? Math.min(
                      100,
                      Math.round(
                        (activeTransfer.bytesTransferred /
                          activeTransfer.totalBytes) *
                          100
                      )
                    )
                  : isPeerActive && activeTransfer.status === "completed"
                  ? 100
                  : 0;
              const isTransferring =
                isPeerActive &&
                (activeTransfer.status === "transferring" ||
                  activeTransfer.status === "waiting");
              const isDone =
                isPeerActive && activeTransfer.status === "completed";
              const isFailed =
                isPeerActive &&
                (activeTransfer.status === "declined" ||
                  activeTransfer.status === "error" ||
                  activeTransfer.status === "cancelled");

              const radius = 29;
              const circumference = 2 * Math.PI * radius;
              const dashOffset = circumference - (pct / 100) * circumference;

              return (
                <motion.button
                  key={device.fingerprint}
                  type="button"
                  whileHover={{ scale: 1.04 }}
                  whileTap={{ scale: 0.96 }}
                  disabled={isBusy}
                  onClick={() => {
                    if (stagedItems.length > 0) {
                      sendToDevice(device.fingerprint);
                    }
                  }}
                  className="group flex flex-col items-center w-[96px] shrink-0 focus:outline-none disabled:cursor-default"
                >
                  <div className="relative w-[64px] h-[64px] flex items-center justify-center">
                    <svg
                      className="absolute inset-0 w-full h-full -rotate-90"
                      viewBox="0 0 64 64"
                    >
                      <circle
                        cx="32"
                        cy="32"
                        r={radius}
                        fill="none"
                        stroke={
                          isFailed
                            ? "rgba(255, 69, 58, 0.5)"
                            : "rgba(255, 255, 255, 0.14)"
                        }
                        strokeWidth="2.5"
                      />
                      {(isTransferring || isDone) && (
                        <circle
                          cx="32"
                          cy="32"
                          r={radius}
                          fill="none"
                          stroke={isDone ? "#30D158" : "#0A84FF"}
                          strokeWidth="3"
                          strokeLinecap="round"
                          strokeDasharray={circumference}
                          strokeDashoffset={
                            activeTransfer?.status === "waiting"
                              ? circumference * 0.72
                              : dashOffset
                          }
                          className={
                            activeTransfer?.status === "waiting"
                              ? "origin-center animate-spin"
                              : "transition-[stroke-dashoffset] duration-150"
                          }
                        />
                      )}
                    </svg>

                    <div
                      className={`w-[54px] h-[54px] rounded-full flex items-center justify-center transition-colors ${
                        isDone
                          ? "bg-[#30D158]/20 text-[#30D158]"
                          : isFailed
                          ? "bg-[#FF453A]/20 text-[#FF453A]"
                          : "bg-[#35373D] text-[#E5E5EA] group-hover:bg-[#0A84FF] group-hover:text-white"
                      }`}
                    >
                      {isDone ? (
                        <Check className="w-6 h-6" strokeWidth={2.6} />
                      ) : isFailed ? (
                        <X className="w-6 h-6" strokeWidth={2.4} />
                      ) : (
                        <PeerIcon device={device} />
                      )}
                    </div>
                  </div>

                  <span className="mt-2 text-[12.5px] font-medium text-[#F5F5F7] text-center leading-tight line-clamp-1 w-full">
                    {device.alias}
                  </span>
                  <span
                    className={`text-[11px] leading-tight mt-0.5 truncate w-full text-center ${
                      isDone
                        ? "text-[#30D158] font-medium"
                        : isFailed
                        ? "text-[#FF453A]"
                        : isTransferring
                        ? "text-[#5AC8FA] font-mono-data"
                        : "text-[#98989D]"
                    }`}
                  >
                    {activeTransfer?.status === "waiting" && isPeerActive
                      ? "Waiting..."
                      : isTransferring
                      ? `${pct}% · ${formatSpeed(activeTransfer!.speedBps)}`
                      : isDone
                      ? "Sent"
                      : isFailed
                      ? activeTransfer?.status === "declined"
                        ? "Declined"
                        : "Failed"
                      : device.deviceModel}
                  </span>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>

      {/* Hairline divider */}
      <div className="h-px bg-white/[0.11] mx-4 shrink-0" />

      {/* Bottom AirDrop Footer */}
      <div className="flex items-center justify-between px-4 py-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={() => setWindowMode("full")}
            className="h-[28px] px-2.5 rounded-[7px] bg-white/[0.06] hover:bg-white/[0.12] text-[11.5px] font-medium text-[#AEAEB2] hover:text-[#F5F5F7] flex items-center gap-1.5 transition shrink-0"
            title="Expand full Zhare window"
          >
            <Maximize2 className="w-3 h-3" />
            <span>Full</span>
          </button>
          {totalFiles > 0 && !isCompleted && (
            <span className="text-[11.5px] text-[#98989D] font-mono-data truncate">
              {totalFiles} {totalFiles === 1 ? "item" : "items"} ·{" "}
              {formatBytes(totalSize)}
            </span>
          )}
          {isCompleted && activeTransfer && (
            <span className="text-[11.5px] text-[#30D158] font-medium truncate">
              Sent ({formatSpeed(activeTransfer.speedBps)})
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={handleClose}
          className={`h-[30px] px-4 rounded-[8px] text-[13px] font-medium active:scale-[0.97] transition shrink-0 ${
            isCompleted
              ? "bg-[#0A84FF] hover:bg-[#1E90FF] text-white"
              : "bg-white/[0.14] hover:bg-white/[0.21] text-[#F5F5F7]"
          }`}
        >
          {isCompleted ? "Done" : "Cancel"}
        </button>
      </div>
    </div>
  );
}
