const fs = require('fs');
const path = require('path');

const rootDir = path.join(__dirname, '..');
const archivesDir = path.join(rootDir, 'archives');
const dataDir = path.join(rootDir, 'data');
const logFile = path.join(archivesDir, 'backup_manifest.json');

function runBackup() {
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupId = `backup-${timestamp}`;
  const backupFolder = path.join(archivesDir, backupId);

  if (!fs.existsSync(backupFolder)) {
    fs.mkdirSync(backupFolder, { recursive: true });
  }

  const dataBackupDir = path.join(backupFolder, 'data');
  fs.mkdirSync(dataBackupDir, { recursive: true });
  if (fs.existsSync(dataDir)) {
    fs.readdirSync(dataDir).forEach(file => {
      const src = path.join(dataDir, file);
      if (fs.statSync(src).isFile()) {
        fs.copyFileSync(src, path.join(dataBackupDir, file));
      }
    });
  }

  const backupRecord = {
    id: backupId,
    timestamp: new Date().toISOString(),
    formattedDate: new Date().toLocaleString(),
    backupPath: backupFolder,
    status: 'SUCCESS',
    filesCount: fs.readdirSync(dataBackupDir).length
  };

  let manifest = [];
  if (fs.existsSync(logFile)) {
    try {
      manifest = JSON.parse(fs.readFileSync(logFile, 'utf8'));
    } catch {
      manifest = [];
    }
  }
  manifest.unshift(backupRecord);
  fs.writeFileSync(logFile, JSON.stringify(manifest.slice(0, 100), null, 2), 'utf8');
  return backupRecord;
}

if (require.main === module) {
  const res = runBackup();
  console.log(`[ARCHIVER] Backup ${res.id} completed (${res.filesCount} files).`);
}

module.exports = { runBackup, logFile };
