'use strict';

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('daaix', {
  settingsGet: () => ipcRenderer.invoke('settings:get'),
  settingsSet: (patch) => ipcRenderer.invoke('settings:set', patch),
  pickFile: (name, exts) => ipcRenderer.invoke('fs:readLocalFile', name, exts),
  convertToMarkdown: (payload) => ipcRenderer.invoke('convert:toMarkdown', payload),
  notesSave: (note) => ipcRenderer.invoke('notes:save', note),
  notesLoad: () => ipcRenderer.invoke('notes:load'),
  notesDelete: (id) => ipcRenderer.invoke('notes:delete', id),
  kbSaveDownloaded: (kb) => ipcRenderer.invoke('kb:saveDownloaded', kb),
  kbDeleteDownloaded: (kbId) => ipcRenderer.invoke('kb:deleteDownloaded', kbId),
  kbLoadDownloaded: () => ipcRenderer.invoke('kb:loadDownloaded'),
  kbCheckUpdates: () => ipcRenderer.invoke('kb:checkUpdates'),
  kbFetchRemote: (url) => ipcRenderer.invoke('kb:fetchRemote', url),
  netPost: (url, apiKey, body) => ipcRenderer.invoke('net:post', url, apiKey, body),
  netGetText: (url) => ipcRenderer.invoke('net:getText', url),
  importFolder: () => ipcRenderer.invoke('fs:importFolder'),
  rescanFolder: (dir, kbId) => ipcRenderer.invoke('fs:rescanFolder', dir, kbId),
  githubSync: (opts) => ipcRenderer.invoke('kb:githubSync', opts),
  githubForget: (repo) => ipcRenderer.invoke('kb:githubForget', repo),
  convertFolder: (opts) => ipcRenderer.invoke('fs:convertFolder', opts),
  skillImport: () => ipcRenderer.invoke('skills:import'),
  projectsSave: (name, projectMd, agentsMd) => ipcRenderer.invoke('projects:save', name, projectMd, agentsMd),
  projectsList: () => ipcRenderer.invoke('projects:list'),
  projectsLoad: (name) => ipcRenderer.invoke('projects:load', name),
  projectsDelete: (name) => ipcRenderer.invoke('projects:delete', name),
  skillExport: (name, markdown) => ipcRenderer.invoke('skills:export', name, markdown),
  llmChat: (req) => ipcRenderer.invoke('llm:chat', req),
  llmClearKey: (id) => ipcRenderer.invoke('llm:clearKey', id),
  llmKeychain: () => ipcRenderer.invoke('llm:keychain'),
  appVersion: () => ipcRenderer.invoke('app:version'),
  openExternal: (url) => ipcRenderer.invoke('app:openExternal', url),
  onUpdateAvailable: (cb) => ipcRenderer.on('kb:update-available', (_e, data) => cb(data)),
  onKbProgress: (cb) => ipcRenderer.on('kb:progress', (_e, d) => cb(d))
});
