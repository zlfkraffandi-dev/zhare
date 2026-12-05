import { useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { open } from "@tauri-apps/plugin-dialog";
import {
  Check,
  Hash,
  Heart,
  Laptop,
  Monitor,
  RefreshCw,
  Smartphone,
  Tablet,
  Server,
} from "lucide-react";
import { useZhareStore } from "../stores/useZhareStore";
import { NearbyDevice } from "../types/zhare";

function DeviceIcon({ device }: { device: NearbyDevice }) {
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

export function NearbyDevices() {
  const {
    devices,
    isScanning,
    stagedItems,
    stagedText,
    isTextMode,
    activeTransfer,
    refreshDevices,
    probeIp,
    sendToDevice,
    toggleFavorite,
  } = useZhareStore();

  const [showIpBox, setShowIpBox] = useState(false);
  const [ipInput, setIpInput] = useState("");

  const hasStaged =
    stagedItems.length > 0 || (isTextMode && stagedText.trim().length > 0);

  const handleDeviceClick = async (device: NearbyDevice) => {
    if (hasStaged) {
      await sendToDevice(device.fingerprint);
      return;
    }
    // AirDrop flow: click device directly -> pick files -> send immediately!
    const selected = await open({
      multiple: true,
      directory: false,
      title: `Send files to ${device.alias}`,
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    if (paths.length > 0) {
      await sendToDevice(device.fingerprint, paths);
    }
  };

  const handleProbeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ipInput.trim()) return;
    await probeIp(ipInput);
    setIpInput("");
    setShowIpBox(false);
  };

  return (
    <section className="px-5 pt-4 pb-3 shrink-0">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className="text-[12px] font-semibold uppercase tracking-[0.06em] text-[#8A93A5]">
            Nearby Devices
          </span>
          {devices.length > 0 && (
            <span className="text-[11px] font-mono-data px-1.5 py-0.5 rounded-full bg-white/[0.06] text-[#B8C0D0]">
              {devices.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setShowIpBox((v) => !v)}
            className={`h-7 px-2 rounded-lg text-[11.5px] font-medium flex items-center gap-1 border transition ${
              showIpBox
                ? "bg-[#0A84FF]/15 border-[#0A84FF]/40 text-[#5AC8FA]"
                : "bg-white/[0.04] hover:bg-white/[0.08] border-white/[0.07] text-[#9AA3B5]"
            }`}
            title="Connect directly by IP or last number"
          >
            <Hash className="w-3 h-3" />
            <span>IP</span>
          </button>

          <button
            type="button"
            onClick={() => refreshDevices()}
            className="w-7 h-7 rounded-lg flex items-center justify-center bg-white/[0.04] hover:bg-white/[0.08] active:scale-95 border border-white/[0.07] text-[#9AA3B5] hover:text-[#F2F4F8] transition"
            title="Scan nearby devices"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${isScanning ? "animate-spin text-[#0A84FF]" : ""}`}
            />
          </button>
        </div>
      </div>

      {/* Optional quick IP connect bar */}
      <AnimatePresence>
        {showIpBox && (
          <motion.form
            onSubmit={handleProbeSubmit}
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="overflow-hidden mb-3"
          >
            <div className="flex items-center gap-2 p-1.5 rounded-xl bg-[#131720] border border-white/[0.09]">
              <input
                type="text"
                value={ipInput}
                onChange={(e) => setIpInput(e.target.value)}
                placeholder="Last IP digits (e.g. 55) or 192.168.1.55"
                className="flex-1 bg-transparent px-2 py-1 text-[12.5px] text-[#F2F4F8] placeholder-[#677082] focus:outline-none font-mono-data"
                autoFocus
              />
              <button
                type="submit"
                className="px-3 py-1 rounded-lg bg-[#0A84FF] hover:bg-[#1E90FF] text-[12px] font-semibold text-white transition"
              >
                Find
              </button>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* AirDrop Avatar Dock */}
      {devices.length === 0 ? (
        <div className="relative rounded-2xl bg-[#11141B] border border-white/[0.06] py-6 px-4 flex flex-col items-center justify-center overflow-hidden">
          <div className="relative w-14 h-14 flex items-center justify-center mb-2.5">
            <span className="absolute inset-0 rounded-full border border-[#0A84FF]/40 animate-radar-1" />
            <span className="absolute inset-0 rounded-full border border-[#0A84FF]/30 animate-radar-2" />
            <div className="relative w-11 h-11 rounded-full bg-[#161D2C] border border-[#0A84FF]/35 flex items-center justify-center text-[#0A84FF]">
              <Laptop className="w-5 h-5" />
            </div>
          </div>
          <p className="text-[13px] font-medium text-[#D5DAE4]">
            Looking for nearby devices...
          </p>
          <p className="text-[11.5px] text-[#788192] mt-0.5 text-center">
            Open Zhare or LocalSend on your Mac, PC, or phone on the same Wi-Fi
          </p>
        </div>
      ) : (
        <div className="flex items-start gap-3 overflow-x-auto pb-1 pt-1">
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
            const isDone = isPeerActive && activeTransfer.status === "completed";

            // SVG progress ring metrics (AirDrop circular progress)
            const radius = 31;
            const circumference = 2 * Math.PI * radius;
            const dashOffset = circumference - (pct / 100) * circumference;

            return (
              <motion.div
                key={device.fingerprint}
                layout
                initial={{ opacity: 0, scale: 0.9 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{ type: "spring", stiffness: 420, damping: 28 }}
                className="relative group flex flex-col items-center w-[94px] shrink-0"
              >
                {/* Favorite heart pill */}
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFavorite(device.fingerprint);
                  }}
                  className={`absolute top-0 right-1.5 z-10 w-6 h-6 rounded-full flex items-center justify-center transition ${
                    device.isFavorite
                      ? "bg-[#1A202D] text-[#FF453A] border border-white/10"
                      : "opacity-0 group-hover:opacity-100 bg-[#151923]/90 text-[#8A93A5] hover:text-white border border-white/10"
                  }`}
                  title={
                    device.isFavorite
                      ? "Remove from favorites"
                      : "Add to favorites (Quick Save)"
                  }
                >
                  <Heart
                    className="w-3 h-3"
                    fill={device.isFavorite ? "currentColor" : "none"}
                  />
                </button>

                {/* Clickable AirDrop Circle */}
                <button
                  type="button"
                  onClick={() => handleDeviceClick(device)}
                  className="relative w-[68px] h-[68px] rounded-full flex items-center justify-center focus:outline-none group-active:scale-95 transition-transform"
                  title={
                    hasStaged
                      ? `Send staged items to ${device.alias}`
                      : `Select files to send to ${device.alias}`
                  }
                >
                  {/* Circular Progress Ring SVG */}
                  <svg
                    className="absolute inset-0 w-full h-full -rotate-90"
                    viewBox="0 0 68 68"
                  >
                    <circle
                      cx="34"
                      cy="34"
                      r={radius}
                      fill="none"
                      stroke={
                        hasStaged
                          ? "rgba(10, 132, 255, 0.35)"
                          : "rgba(255, 255, 255, 0.09)"
                      }
                      strokeWidth="2.5"
                    />
                    {(isTransferring || isDone) && (
                      <circle
                        cx="34"
                        cy="34"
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

                  {/* Inner Avatar Circle */}
                  <div
                    className={`w-[56px] h-[56px] rounded-full flex items-center justify-center transition-all ${
                      isDone
                        ? "bg-[#30D158]/20 text-[#30D158]"
                        : hasStaged
                        ? "bg-[#0A84FF]/18 text-[#5AC8FA] group-hover:bg-[#0A84FF] group-hover:text-white shadow-[0_0_24px_rgba(10,132,255,0.22)]"
                        : "bg-[#161B26] text-[#C8D0DF] group-hover:bg-[#1E2534] group-hover:text-white"
                    }`}
                  >
                    {isDone ? (
                      <Check className="w-6 h-6" strokeWidth={2.5} />
                    ) : (
                      <DeviceIcon device={device} />
                    )}
                  </div>
                </button>

                {/* Label */}
                <span className="mt-2 text-[12.5px] font-medium text-[#EEF1F7] text-center leading-tight line-clamp-1 w-full">
                  {device.alias}
                </span>
                <span className="text-[10.5px] text-[#7D8596] text-center leading-tight mt-0.5 truncate w-full">
                  {isTransferring
                    ? activeTransfer?.status === "waiting"
                      ? "Waiting..."
                      : `${pct}%`
                    : isDone
                    ? activeTransfer?.direction === "receive"
                      ? "Received"
                      : "Sent"
                    : device.deviceModel}
                </span>
              </motion.div>
            );
          })}
        </div>
      )}
    </section>
  );
}
