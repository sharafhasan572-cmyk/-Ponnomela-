import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

function parseArg(flag: string): string | undefined {
  const prefix = `${flag}=`;
  const eq = process.argv.find((arg) => arg.startsWith(prefix));
  if (eq) return eq.slice(prefix.length).trim();
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1].trim();
  return undefined;
}

function pass(step: string, detail: string) {
  console.log(`[PASS] ${step}: ${detail}`);
}

function fail(step: string, detail: string): never {
  console.error(`[FAIL] ${step}: ${detail}`);
  process.exit(1);
}

function main() {
  const customDir = parseArg('--dir');
  const targetDir = path.resolve(customDir || process.env.DATA_DIR?.trim() || '/app/data');
  const dbPath = path.join(targetDir, 'ponnomela.db');

  console.log(`[Ponnomela Volume DB Probe] Target DATA_DIR=${targetDir}`);

  // 1. Verify persistent mount point when running against /app/data
  if (fs.existsSync('/proc/mounts')) {
    const mountEntry = fs
      .readFileSync('/proc/mounts', 'utf8')
      .split('\n')
      .map((line) => line.trim().split(/\s+/))
      .find((parts) => parts.length >= 3 && parts[1] === targetDir);

    if (mountEntry) {
      pass('Volume Mount', `${targetDir} mounted from ${mountEntry[0]} (${mountEntry[2]})`);
    } else if (process.env.NODE_ENV === 'production' && !customDir) {
      fail('Volume Mount', `No dedicated mount found at ${targetDir} in /proc/mounts.`);
    } else {
      console.log(`[WARN] Volume Mount: No separate mount entry at ${targetDir} in /proc/mounts (local/sandbox environment)`);
    }
  }

  // 2. Verify directory existence & POSIX write permissions
  if (!fs.existsSync(targetDir)) {
    fail('Directory Access', `Directory "${targetDir}" does not exist. Mount /app/data or pass --dir.`);
  }
  try {
    fs.accessSync(targetDir, fs.constants.R_OK | fs.constants.W_OK);
  } catch (err: any) {
    fail('Directory Access', `Directory "${targetDir}" is not readable/writable (${err?.message || err})`);
  }
  pass('Directory Access', `${targetDir} is readable and writable (uid=${process.getuid?.() ?? 'n/a'})`);

  // 3. Perform committed dummy write + readback + cleanup on <DATA_DIR>/ponnomela.db
  let db: Database.Database | null = null;
  const probeId = `probe_${process.pid}_${crypto.randomUUID()}`;
  const probePayload = `ponnomela-volume-write-${Date.now()}`;

  try {
    db = new Database(dbPath);
    db.pragma('journal_mode = WAL');
    db.pragma('busy_timeout = 5000');

    db.exec(`
      CREATE TABLE IF NOT EXISTS _ponnomela_volume_probe (
        id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `);

    db.prepare('INSERT INTO _ponnomela_volume_probe (id, payload) VALUES (?, ?)').run(probeId, probePayload);

    // Force fresh readback of the persisted row
    const row = db
      .prepare('SELECT id, payload FROM _ponnomela_volume_probe WHERE id = ?')
      .get(probeId) as { id: string; payload: string } | undefined;

    if (!row || row.payload !== probePayload) {
      fail('Database Write Probe', `Readback verification failed in ${dbPath}`);
    }
    pass('Database Write Probe', `Committed & verified dummy write (${probeId}) in ${dbPath}`);

    // Clean up temporary probe row and table
    db.prepare('DELETE FROM _ponnomela_volume_probe WHERE id = ?').run(probeId);
    const remaining = (
      db.prepare('SELECT COUNT(*) AS c FROM _ponnomela_volume_probe').get() as { c: number }
    ).c;
    if (remaining === 0) {
      db.exec('DROP TABLE IF EXISTS _ponnomela_volume_probe');
    }
    pass('Database Cleanup', `Removed temporary probe record & table cleanly from ${dbPath}`);
  } catch (err: any) {
    fail('Database Write Probe', `${err?.message || err}`);
  } finally {
    try {
      db?.close();
    } catch {
      // ignore close errors
    }
  }

  console.log('[Ponnomela Volume DB Probe] Database connectivity & persistent write check PASSED.');
}

main();
