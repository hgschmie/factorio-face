// Sandboxed preload: exposes the narrow FaceApi and nothing else. Bundled to CommonJS; it may only import electron and ipc.ts.
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { ASSET_HOST_CATALOG, ASSET_SCHEME, CHANNELS, type AppSettingsState, type FaceApi, type GameDataRun, type MenuCommand } from "./ipc.ts";

const api: FaceApi = {
  platform: process.platform,
  catalogAssetUrl: `${ASSET_SCHEME}://${ASSET_HOST_CATALOG}/`,
  newProject: () => ipcRenderer.invoke(CHANNELS.newProject),
  openProject: () => ipcRenderer.invoke(CHANNELS.openProject),
  loadProject: (path) => ipcRenderer.invoke(CHANNELS.loadProject, path),
  openLastProject: () => ipcRenderer.invoke(CHANNELS.openLastProject),
  openExample: (file) => ipcRenderer.invoke(CHANNELS.openExample, file),
  saveProject: (request) => ipcRenderer.invoke(CHANNELS.saveProject, request),
  saveProjectAs: (data) => ipcRenderer.invoke(CHANNELS.saveProjectAs, data),
  getRecentProjects: () => ipcRenderer.invoke(CHANNELS.getRecentProjects),
  clearRecentProjects: () => ipcRenderer.invoke(CHANNELS.clearRecentProjects),
  confirmUnsavedChanges: () => ipcRenderer.invoke(CHANNELS.confirmUnsavedChanges),
  importBlueprintFile: () => ipcRenderer.invoke(CHANNELS.importBlueprintFile),
  exportBlueprintFile: (request) => ipcRenderer.invoke(CHANNELS.exportBlueprintFile, request),
  paste: () => ipcRenderer.invoke(CHANNELS.paste),
  getAppSettings: () => ipcRenderer.invoke(CHANNELS.getAppSettings),
  chooseGameFolder: () => ipcRenderer.invoke(CHANNELS.chooseGameFolder),
  resetGameFolder: () => ipcRenderer.invoke(CHANNELS.resetGameFolder),
  onAppSettingsChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, state: AppSettingsState): void => listener(state);
    ipcRenderer.on(CHANNELS.appSettingsChanged, handler);
    return () => ipcRenderer.removeListener(CHANNELS.appSettingsChanged, handler);
  },
  getHiddenItems: () => ipcRenderer.invoke(CHANNELS.getHiddenItems),
  setHiddenItems: (items) => ipcRenderer.invoke(CHANNELS.setHiddenItems, items),
  getGameData: () => ipcRenderer.invoke(CHANNELS.getGameData),
  getGameDataStatus: () => ipcRenderer.invoke(CHANNELS.getGameDataStatus),
  readGameData: () => ipcRenderer.invoke(CHANNELS.readGameData),
  cancelGameDataRead: () => ipcRenderer.invoke(CHANNELS.cancelGameDataRead),
  discardGameData: () => ipcRenderer.invoke(CHANNELS.discardGameData),
  applyGameData: () => ipcRenderer.invoke(CHANNELS.applyGameData),
  onGameDataRunChanged: (listener) => {
    const handler = (_event: IpcRendererEvent, run: GameDataRun): void => listener(run);
    ipcRenderer.on(CHANNELS.gameDataRunChanged, handler);
    return () => ipcRenderer.removeListener(CHANNELS.gameDataRunChanged, handler);
  },
  setDirty: (dirty) => ipcRenderer.send(CHANNELS.setDirty, dirty === true),
  setKeptItem: (kind) => ipcRenderer.send(CHANNELS.setKeptItem, kind === "book" || kind === "blueprint" ? kind : null),
  onMenuCommand: (listener) => {
    const handler = (_event: IpcRendererEvent, command: MenuCommand): void => listener(command);
    ipcRenderer.on(CHANNELS.menuCommand, handler);
    return () => ipcRenderer.removeListener(CHANNELS.menuCommand, handler);
  },
  onSaveBeforeClose: (handler) => {
    const listener = (): void => {
      handler()
        .catch(() => false)
        .then((saved) => ipcRenderer.send(CHANNELS.saveBeforeCloseResult, saved === true));
    };
    ipcRenderer.on(CHANNELS.saveBeforeClose, listener);
    return () => ipcRenderer.removeListener(CHANNELS.saveBeforeClose, listener);
  },
};

contextBridge.exposeInMainWorld("face", api);
