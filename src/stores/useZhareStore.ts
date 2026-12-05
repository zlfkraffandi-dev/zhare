import { create } from "zustand";
import { invoke } from "@tauri-apps/api/core";
import {
  AppInfo,
  HistoryItem,
  IncomingTransfer,
  NearbyDevice,
  ReceivedTextToast,
  StagedItem,
  TransferProgress,
} from "../types/zhare";

interface ZhareState {
  appInfo: AppInfo | null;
  devices: NearbyDevice[];
  stagedItems: StagedItem[];
  stagedText: string;
  isTextMode: boolean;
  isScanning: boolean;
  isDragOver: boolean;
  activeTransfer: TransferProgress | null;
  incomingTransfer: IncomingTransfer | null;
  receivedText: ReceivedTextToast | null;
  history: HistoryItem[];
  showSettings: boolean;
  showHistory: boolean;
  statusBanner: string | null;
  windowMode: "full" | "sheet";

  init: () => Promise<void>;
  setWindowMode: (mode: "full" | "sheet" | "hide") => Promise<void>;
  setWindowModeLocal: (mode: "full" | "sheet") => void;
  setStagedFromCli: (items: StagedItem[]) => void;
  refreshDevices: () => Promise<void>;
  probeIp: (ip: string) => Promise<void>;
  addPaths: (paths: string[]) => Promise<void>;
  appendStagedItems: (items: StagedItem[]) => void;
  removeStagedItem: (id: string) => void;
  clearStaged: () => void;
  setStagedText: (text: string) => void;
  setTextMode: (on: boolean) => void;
  setDragOver: (over: boolean) => void;
  sendToDevice: (fingerprint: string, overridePaths?: string[]) => Promise<void>;
  cancelActiveTransfer: () => Promise<void>;
  dismissTransfer: () => void;
  respondIncoming: (accept: boolean, addFavorite: boolean) => Promise<void>;
  toggleFavorite: (fingerprint: string) => Promise<void>;
  updateSettings: (patch: {
    alias?: string;
    downloadDir?: string;
    visibility?: "everyone" | "favorites" | "off";
    quickSaveFavorites?: boolean;
    autoAccept?: boolean;
  }) => Promise<void>;
  openFolder: (path: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  setShowSettings: (show: boolean) => void;
  setShowHistory: (show: boolean) => void;
  setDevices: (devices: NearbyDevice[]) => void;
  setActiveTransfer: (transfer: TransferProgress | null) => void;
  setIncomingTransfer: (incoming: IncomingTransfer | null) => void;
  setReceivedText: (toast: ReceivedTextToast | null) => void;
  setHistory: (items: HistoryItem[]) => void;
  setBanner: (msg: string | null) => void;
}

export const useZhareStore = create<ZhareState>((set, get) => ({
  appInfo: null,
  devices: [],
  stagedItems: [],
  stagedText: "",
  isTextMode: false,
  isScanning: false,
  isDragOver: false,
  activeTransfer: null,
  incomingTransfer: null,
  receivedText: null,
  history: [],
  showSettings: false,
  showHistory: false,
  statusBanner: null,
  windowMode: "full",

  init: async () => {
    try {
      const [info, devices, history, cliItems] = await Promise.all([
        invoke<AppInfo>("get_app_info"),
        invoke<NearbyDevice[]>("get_devices"),
        invoke<HistoryItem[]>("get_history"),
        invoke<StagedItem[]>("take_pending_cli_paths"),
      ]);
      const hasCli = cliItems.length > 0;
      set({
        appInfo: info,
        devices,
        history,
        stagedItems: hasCli ? cliItems : get().stagedItems,
        windowMode: hasCli ? "sheet" : get().windowMode,
      });
      await get().refreshDevices();
    } catch (err) {
      console.error("Failed to init Zhare:", err);
    }
  },

  setWindowMode: async (mode: "full" | "sheet" | "hide") => {
    if (mode !== "hide") {
      set({ windowMode: mode });
    }
    try {
      await invoke("set_window_mode", { mode });
    } catch (err) {
      console.error("set_window_mode error:", err);
    }
  },

  setWindowModeLocal: (mode: "full" | "sheet") => set({ windowMode: mode }),

  setStagedFromCli: (items: StagedItem[]) => {
    set({
      stagedItems: items,
      stagedText: "",
      isTextMode: false,
      activeTransfer: null,
      windowMode: "sheet",
    });
  },

  refreshDevices: async () => {
    set({ isScanning: true });
    try {
      const devices = await invoke<NearbyDevice[]>("scan_devices");
      set({ devices });
    } catch (err) {
      console.error("Scan error:", err);
    } finally {
      setTimeout(() => set({ isScanning: false }), 700);
    }
  },

  probeIp: async (ip: string) => {
    const trimmed = ip.trim();
    if (!trimmed) return;
    set({ isScanning: true, statusBanner: null });
    try {
      const dev = await invoke<NearbyDevice>("probe_device_ip", { ip: trimmed });
      const devices = await invoke<NearbyDevice[]>("get_devices");
      set({ devices, statusBanner: `Found ${dev.alias} (${dev.ip})` });
      setTimeout(() => set({ statusBanner: null }), 3000);
    } catch (err) {
      set({ statusBanner: `No device at ${trimmed}` });
      setTimeout(() => set({ statusBanner: null }), 3500);
    } finally {
      set({ isScanning: false });
    }
  },

  addPaths: async (paths: string[]) => {
    if (!paths.length) return;
    try {
      const items = await invoke<StagedItem[]>("stage_paths", { paths });
      get().appendStagedItems(items);
    } catch (err) {
      console.error("Failed to stage paths:", err);
    }
  },

  appendStagedItems: (items: StagedItem[]) => {
    set((state) => {
      const existingPaths = new Set(state.stagedItems.map((i) => i.path));
      const fresh = items.filter((i) => !existingPaths.has(i.path));
      const clearDone =
        state.activeTransfer?.status === "completed" ||
        state.activeTransfer?.status === "cancelled" ||
        state.activeTransfer?.status === "declined" ||
        state.activeTransfer?.status === "error";
      return {
        stagedItems: [...state.stagedItems, ...fresh],
        isTextMode: false,
        activeTransfer: clearDone ? null : state.activeTransfer,
      };
    });
  },

  removeStagedItem: (id: string) => {
    set((state) => ({
      stagedItems: state.stagedItems.filter((i) => i.id !== id),
    }));
  },

  clearStaged: () => set({ stagedItems: [], stagedText: "", isTextMode: false }),

  setStagedText: (text: string) => set({ stagedText: text }),

  setTextMode: (on: boolean) => set({ isTextMode: on }),

  setDragOver: (over: boolean) => set({ isDragOver: over }),

  sendToDevice: async (fingerprint: string, overridePaths?: string[]) => {
    const state = get();
    const paths = overridePaths ?? state.stagedItems.map((i) => i.path);
    const textMessage =
      !overridePaths && state.isTextMode && state.stagedText.trim().length > 0
        ? state.stagedText.trim()
        : null;

    if (paths.length === 0 && !textMessage) return;

    try {
      await invoke("send_to_device", {
        fingerprint,
        paths,
        textMessage,
      });
      if (!overridePaths) {
        set({ stagedItems: [], stagedText: "", isTextMode: false });
      }
    } catch (err) {
      set({ statusBanner: String(err) });
      setTimeout(() => set({ statusBanner: null }), 4000);
    }
  },

  cancelActiveTransfer: async () => {
    const active = get().activeTransfer;
    if (!active) return;
    try {
      await invoke("cancel_transfer", { transferId: active.transferId });
    } catch (err) {
      console.error("Cancel error:", err);
    }
  },

  dismissTransfer: () => set({ activeTransfer: null }),

  respondIncoming: async (accept: boolean, addFavorite: boolean) => {
    const inc = get().incomingTransfer;
    if (!inc) return;
    set({ incomingTransfer: null });
    try {
      await invoke("respond_incoming", {
        sessionId: inc.sessionId,
        accept,
        addFavorite,
      });
    } catch (err) {
      console.error("Respond incoming error:", err);
    }
  },

  toggleFavorite: async (fingerprint: string) => {
    try {
      const devices = await invoke<NearbyDevice[]>("toggle_favorite", { fingerprint });
      const info = await invoke<AppInfo>("get_app_info");
      set({ devices, appInfo: info });
    } catch (err) {
      console.error("Toggle favorite error:", err);
    }
  },

  updateSettings: async (patch) => {
    try {
      const info = await invoke<AppInfo>("update_settings", patch);
      set({ appInfo: info });
    } catch (err) {
      console.error("Update settings error:", err);
    }
  },

  openFolder: async (path: string) => {
    try {
      await invoke("open_folder", { path });
    } catch (err) {
      console.error("Open folder error:", err);
    }
  },

  clearHistory: async () => {
    try {
      await invoke("clear_history");
      set({ history: [] });
    } catch (err) {
      console.error("Clear history error:", err);
    }
  },

  setShowSettings: (show) => set({ showSettings: show }),
  setShowHistory: (show) => set({ showHistory: show }),
  setDevices: (devices) => set({ devices }),
  setActiveTransfer: (activeTransfer) => set({ activeTransfer }),
  setIncomingTransfer: (incomingTransfer) => set({ incomingTransfer }),
  setReceivedText: (receivedText) => set({ receivedText }),
  setHistory: (history) => set({ history }),
  setBanner: (statusBanner) => set({ statusBanner }),
}));
