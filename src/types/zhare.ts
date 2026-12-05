export interface AppSettings {
  alias: string;
  downloadDir: string;
  visibility: "everyone" | "favorites" | "off";
  quickSaveFavorites: boolean;
  autoAccept: boolean;
  favorites: string[];
}

export interface AppInfo {
  alias: string;
  deviceModel: string;
  deviceType: string;
  fingerprint: string;
  port: number;
  localIps: string[];
  settings: AppSettings;
  platform: "windows" | "macos" | "linux";
}

export interface NearbyDevice {
  alias: string;
  version: string;
  deviceModel: string;
  deviceType: string;
  fingerprint: string;
  ip: string;
  port: number;
  protocol: string;
  lastSeen: number;
  isFavorite: boolean;
}

export interface StagedItem {
  id: string;
  path: string;
  name: string;
  size: number;
  isDir: boolean;
  fileCount: number;
  mimeType: string;
  thumbnail?: string | null;
}

export interface IncomingFileSummary {
  id: string;
  fileName: string;
  size: number;
  fileType: string;
  preview?: string | null;
}

export interface IncomingTransfer {
  sessionId: string;
  senderAlias: string;
  senderModel: string;
  senderType: string;
  senderFingerprint: string;
  senderIp: string;
  isFavorite: boolean;
  files: IncomingFileSummary[];
  totalSize: number;
}

export interface TransferProgress {
  transferId: string;
  direction: "send" | "receive";
  peerAlias: string;
  peerFingerprint: string;
  status: "waiting" | "transferring" | "completed" | "declined" | "cancelled" | "error";
  currentFile: string;
  filesDone: number;
  filesTotal: number;
  bytesTransferred: number;
  totalBytes: number;
  speedBps: number;
  errorMessage?: string | null;
  savedDir?: string | null;
  savedFilePath?: string | null;
  thumbnail?: string | null;
  fileSummary?: string | null;
}

export interface HistoryItem {
  id: string;
  direction: "send" | "receive";
  peerAlias: string;
  fileNames: string[];
  fileCount: number;
  totalSize: number;
  timestamp: number;
  status: string;
  savedDir?: string | null;
  textPreview?: string | null;
}

export interface ReceivedTextToast {
  id: string;
  senderAlias: string;
  text: string;
}

export function formatBytes(bytes: number): string {
  if (bytes === 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  const k = 1024;
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), units.length - 1);
  const val = bytes / Math.pow(k, i);
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatSpeed(bps: number): string {
  if (bps <= 0) return "0 MB/s";
  return `${formatBytes(bps)}/s`;
}

export function formatRelativeTime(unixSec: number): string {
  const diff = Math.max(0, Math.floor(Date.now() / 1000) - unixSec);
  if (diff < 60) return "Just now";
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}
