import { app, BrowserWindow, clipboard, dialog, ipcMain } from 'electron';
import fs from 'node:fs/promises';
import path from 'node:path';
import { detectNetworkAddresses } from './network';
import { ScryfallService } from './scryfall';
import { DraftServer } from './server';

let mainWindow: BrowserWindow | null = null;
let draftServer: DraftServer | null = null;

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: '#0e1116',
    title: 'Commander Draft',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  mainWindow.setMenuBarVisibility(false);

  const devUrl = process.env.ELECTRON_DEV_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '../../dist/index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function registerIpcHandlers(): void {
  ipcMain.handle('network:get-addresses', async () => {
    return detectNetworkAddresses();
  });

  ipcMain.handle('host:start', async (_event, args: { port?: number }) => {
    if (draftServer) {
      await draftServer.stop();
      draftServer = null;
    }

    const port = typeof args?.port === 'number' && args.port > 0 ? args.port : 4242;
    const scryfall = new ScryfallService(app.getPath('userData'));
    draftServer = new DraftServer({
      port,
      host: '0.0.0.0',
      scryfallService: scryfall,
    });

    const boundPort = await draftServer.start();
    const addresses = await detectNetworkAddresses();
    return {
      port: boundPort,
      tailscaleIp: addresses.tailscaleIp,
      lanIps: addresses.lanIps,
    };
  });

  ipcMain.handle('host:stop', async () => {
    if (draftServer) {
      await draftServer.stop();
      draftServer = null;
    }
  });

  ipcMain.handle('dialog:open-card-list', async () => {
    if (!mainWindow) return null;
    const result = await dialog.showOpenDialog(mainWindow, {
      title: 'Import Commander Draft Card List',
      properties: ['openFile'],
      filters: [
        { name: 'Card Lists', extensions: ['txt', 'dec', 'cod', 'csv'] },
        { name: 'All Files', extensions: ['*'] },
      ],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const filePath = result.filePaths[0];
    const content = await fs.readFile(filePath, 'utf8');
    return { content, filename: path.basename(filePath) };
  });

  ipcMain.handle(
    'dialog:save-deck',
    async (
      _event,
      opts: { defaultName: string; content: string; extension: 'cod' | 'dec' | 'txt' },
    ) => {
      if (!mainWindow) return null;
      const filterName =
        opts.extension === 'cod'
          ? 'Cockatrice Deck (.cod)'
          : opts.extension === 'dec'
            ? 'Deck List (.dec)'
            : 'Text File (.txt)';

      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Export Deck',
        defaultPath: `${opts.defaultName}.${opts.extension}`,
        filters: [{ name: filterName, extensions: [opts.extension] }],
      });

      if (result.canceled || !result.filePath) return null;
      await fs.writeFile(result.filePath, opts.content, 'utf8');
      return result.filePath;
    },
  );

  ipcMain.handle('clipboard:write', async (_event, text: string) => {
    clipboard.writeText(text);
  });
}

app.whenReady().then(() => {
  registerIpcHandlers();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (draftServer) {
    void draftServer.stop();
    draftServer = null;
  }
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', (event) => {
  if (draftServer) {
    event.preventDefault();
    const srv = draftServer;
    draftServer = null;
    void srv.stop().finally(() => {
      app.quit();
    });
  }
});
