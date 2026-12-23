/// <reference types="vite/client" />

import { NetworkAddresses } from '@shared/types';

export interface DesktopAPI {
  getNetworkAddresses: () => Promise<NetworkAddresses>;
  startHostServer: (
    port: number,
  ) => Promise<{ port: number; tailscaleIp: string | null; lanIps: string[] }>;
  stopHostServer: () => Promise<void>;
  openCardListFile: () => Promise<{ content: string; filename: string } | null>;
  saveDeckFile: (opts: {
    defaultName: string;
    content: string;
    extension: 'cod' | 'dec' | 'txt';
  }) => Promise<string | null>;
  copyToClipboard: (text: string) => Promise<void>;
}

declare global {
  interface Window {
    desktopAPI?: DesktopAPI;
  }
}

export {};
