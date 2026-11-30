'use strict';

const path = require('path');
const fs = require('fs');

class Store {
  constructor() {
    const { app } = require('electron');
    this.file = path.join(app.getPath('userData'), 'config.json');
    try {
      this.data = JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch {
      this.data = {
        language: 'ar',
        theme: 'dark',
        updateUrl: 'https://smartk-ai.com/api/kb/manifest.json',
        updateIntervalMinutes: 60,
        llm: { baseUrl: '', apiKey: '', model: 'gpt-4o-mini' }
      };
    }
  }

  get(key, fallback) {
    return key in this.data ? this.data[key] : fallback;
  }

  /* v1.6.57 (performance): writes are coalesced — every settings change used to rewrite
     the whole config file synchronously (and window moves / resizes did it dozens of times
     a second), blocking the main process. Pending writes are flushed on quit. */
  set(key, value) {
    this.data[key] = value;
    this.schedule();
  }

  setMany(patch) {
    Object.assign(this.data, patch);
    this.schedule();
  }

  schedule() {
    if (this._t) return;
    this._t = setTimeout(() => { this._t = null; this.flush(); }, 400);
  }

  flushNow() {
    if (this._t) { clearTimeout(this._t); this._t = null; }
    this.flush();
  }

  getAll() {
    return this.data;
  }

  flush() {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(this.data), 'utf8');
      fs.renameSync(tmp, this.file);
    } catch { /* ignore */ }
  }
}

module.exports = { Store };
