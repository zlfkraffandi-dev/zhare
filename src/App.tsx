import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { AnimatePresence, motion } from "framer-motion";
import { Header } from "./components/Header";
import { NearbyDevices } from "./components/NearbyDevices";
import { DropZone } from "./components/DropZone";
import { TransferToast } from "./components/TransferToast";
import { IncomingModal } from "./components/IncomingModal";
import { SettingsModal } from "./components/SettingsModal";
import { HistoryDrawer } from "./components/HistoryDrawer";
import { AirDropSheet } from "./components/AirDropSheet";
import { useZhareStore } from "./stores/useZhareStore";
import {
  HistoryItem,
  IncomingTransfer,
  NearbyDevice,
  ReceivedTextToast,
  StagedItem,
  TransferProgress,
} from "./types/zhare";

export default function App() {
  const {
    init,
    windowMode,
    setDevices,
    setActiveTransfer,
    setIncomingTransfer,
    setReceivedText,
    setHistory,
    setStagedFromCli,
    setWindowMode,
    setWindowModeLocal,
    addPaths,
    setDragOver,
    statusBanner,
  } = useZhareStore();

  useEffect(() => {
    init();

    const unlisteners: Array<() => void> = [];

    const setupListeners = async () => {
      unlisteners.push(
        await listen<NearbyDevice[]>("devices-updated", (e) => {
          setDevices(e.payload);
        })
      );

      unlisteners.push(
        await listen<TransferProgress>("transfer-progress", (e) => {
          setActiveTransfer(e.payload);
        })
      );

      unlisteners.push(
        await listen<IncomingTransfer>("incoming-transfer", (e) => {
          // Handled cleanly by the top-right AirDrop banner window without opening main app
          void e;
        })
      );

      unlisteners.push(
        await listen<string>("incoming-expired", () => {
          setIncomingTransfer(null);
        })
      );

      unlisteners.push(
        await listen<ReceivedTextToast>("text-received", (e) => {
          setReceivedText(e.payload);
        })
      );

      unlisteners.push(
        await listen<HistoryItem[]>("history-updated", (e) => {
          setHistory(e.payload);
        })
      );

      unlisteners.push(
        await listen<StagedItem[]>("cli-files", (e) => {
          setStagedFromCli(e.payload);
        })
      );

      unlisteners.push(
        await listen<"full" | "sheet">("switch-window-mode", (e) => {
          setWindowModeLocal(e.payload);
        })
      );

      // Native Tauri OS drag-and-drop (handles arbitrarily large files & folders)
      unlisteners.push(
        await getCurrentWebview().onDragDropEvent((event) => {
          if (event.payload.type === "over" || event.payload.type === "enter") {
            setDragOver(true);
          } else if (event.payload.type === "drop") {
            setDragOver(false);
            if (event.payload.paths.length > 0) {
              addPaths(event.payload.paths);
            }
          } else {
            setDragOver(false);
          }
        })
      );
    };

    setupListeners();
    return () => {
      unlisteners.forEach((fn) => fn());
    };
  }, []);

  if (windowMode === "sheet") {
    return (
      <>
        <AirDropSheet />
        <IncomingModal />
      </>
    );
  }

  return (
    <div className="h-screen w-screen flex flex-col rounded-[18px] bg-[#0B0D11] border border-white/[0.11] text-[#F2F4F8] overflow-hidden relative">
      <Header />

      <AnimatePresence>
        {statusBanner && (
          <motion.div
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -8 }}
            className="mx-5 mt-2.5 px-3 py-1.5 rounded-xl bg-[#0A84FF]/15 border border-[#0A84FF]/30 text-[12px] text-[#8FD0FF] text-center shrink-0"
          >
            {statusBanner}
          </motion.div>
        )}
      </AnimatePresence>

      <NearbyDevices />
      <DropZone />
      <TransferToast />

      <IncomingModal />
      <SettingsModal />
      <HistoryDrawer />
    </div>
  );
}
