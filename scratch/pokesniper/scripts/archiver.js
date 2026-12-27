/**
 * Zero-Token Local Snapshot Archiver for PokéSniper (retains latest 25 snapshots)
 */
const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');
const ARCHIVES_DIR = path.join(ROOT_DIR, 'archives');
const MANIFEST_FILE = path.join(ARCHIVES_DIR, 'backup_manifest.json');
const MAX_SNAPSHOTS = 25;

function runBackup(reason = 'auto') {
  try {
    if (!fs.existsSync(DATA_DIR)) return null;
    if (!fs.existsSync(ARCHIVES_DIR)) fs.mkdirSync(ARCHIVES_DIR, { recursive: true });

    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const snapName = `backup-${stamp}`;
    const snapDir = path.join(ARCHIVES_DIR, snapName, 'data');
    fs.mkdirSync(snapDir, { recursive: true });

    const files = fs.readdirSync(DATA_DIR).filter(f => f.endsWith('.json'));
    for (const file of files) {
      fs.copyFileSync(path.join(DATA_DIR, file), path.join(snapDir, file));
    }

    let manifest = [];
    if (fs.existsSync(MANIFEST_FILE)) {
      try { manifest = JSON.parse(fs.readFileSync(MANIFEST_FILE, 'utf8')); } catch {}
    }
    manifest.unshift({
      id: snapName,
      reason,
      filesCount: files.length,
      createdAt: new Date().toISOString()
    });

    while (manifest.length > MAX_SNAPSHOTS) {
      const old = manifest.pop();
      const oldPath = path.join(ARCHIVES_DIR, old.id);
      if (fs.existsSync(oldPath)) {
        fs.rmSync(oldPath, { recursive: true, force: true });
      }
    }

    fs.writeFileSync(MANIFEST_FILE, JSON.stringify(manifest, null, 2), 'utf8');
    return snapName;
  } catch (err) {
    console.warn('[ARCHIVER] Backup skipped:', err.message);
    return null;
  }
}

module.exports = { runBackup };
