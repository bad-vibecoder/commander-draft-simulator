import { contextBridge, ipcRenderer } from 'electron';
import { NetworkAddresses } from '../shared/types';

export interface DesktopAPI {
  getNetworkAddresses: () => Promise<NetworkAddresses>;
  startHostServer: (port: number) => Promise<{ port: number; tailscaleIp: string | null; lanIps: string[] }>;
  stopHostServer: () => Promise<void>;
  openCardListFile: () => Promise<{ content: string; filename: string } | null>;
  saveDeckFile: (opts: {
    defaultName: string;
    content: string;
    extension: 'cod' | 'dec' | 'txt';
  }) => Promise<string | null>;
  copyToClipboard: (text: string) => Promise<void>;
}

const api: DesktopAPI = {
  getNetworkAddresses: () => ipcRenderer.invoke('network:get-addresses'),
  startHostServer: (port: number) => ipcRenderer.invoke('host:start', { port }),
  stopHostServer: () => ipcRenderer.invoke('host:stop'),
  openCardListFile: () => ipcRenderer.invoke('dialog:open-card-list'),
  saveDeckFile: (opts) => ipcRenderer.invoke('dialog:save-deck', opts),
  copyToClipboard: (text: string) => ipcRenderer.invoke('clipboard:write', text),
};

contextBridge.exposeInMainWorld('desktopAPI', api);
