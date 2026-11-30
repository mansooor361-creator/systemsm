'use strict';

/* v1.6.54: small JSON collections kept in userData/daaix-data — the records of studies and
   projects, and the agent-training set (gold examples, evaluation items and runs, glossary).
   Only whitelisted names are accepted, writes are atomic (tmp + rename) and size-capped. */

const path = require('path');

const NAMES = ['records', 'training', 'vectors'];
const MAX_BYTES = 60 * 1024 * 1024;

function makeCollections(dir, fs) {
  const file = (name) => path.join(dir, name + '.json');
  const valid = (name) => typeof name === 'string' && NAMES.includes(name);
  return {
    read(name) {
      if (!valid(name)) return null;
      try { return JSON.parse(fs.readFileSync(file(name), 'utf8')); } catch { return null; }
    },
    write(name, data) {
      if (!valid(name) || data == null || typeof data !== 'object') return false;
      let text;
      try { text = JSON.stringify(data); } catch { return false; }
      if (Buffer.byteLength(text, 'utf8') > MAX_BYTES) return false;
      try {
        fs.mkdirSync(dir, { recursive: true });
        const tmp = file(name) + '.tmp';
        fs.writeFileSync(tmp, text, 'utf8');
        fs.renameSync(tmp, file(name));
        return true;
      } catch { return false; }
    }
  };
}

module.exports = { makeCollections, NAMES, MAX_BYTES };
