import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const REQUIRED_TABLES = [
  'users',
  'sessions',
  'password_reset_tokens',
  'addresses',
  'categories',
  'vendors',
  'products',
  'reviews',
  'wishlist',
  'coupons',
  'orders',
  'order_items',
  'banners',
  'settings',
  'newsletter_subscribers',
] as const;

function parseArg(flag: string): string | undefined {
  const prefix = `${flag}=`;
  const eqMatch = process.argv.find((arg) => arg.startsWith(prefix));
  if (eqMatch) return eqMatch.slice(prefix.length).trim();
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1].trim();
  return undefined;
}

function logPass(label: string, detail: string) {
  console.log(`[PASS] ${label}: ${detail}`);
}

function logFail(label: string, detail: string) {
  console.error(`[FAIL] ${label}: ${detail}`);
}

function verifyWriteProbe(dir: string, label: string) {
  const probeName = `.ponnomela_probe_${process.pid}_${crypto.randomBytes(6).toString('hex')}`;
  const probePath = path.join(dir, probeName);
  const expected = `ponnomela-probe-${Date.now()}`;

  fs.accessSync(dir, fs.constants.R_OK | fs.constants.W_OK);
  fs.writeFileSync(probePath, expected, 'utf8');
  const actual = fs.readFileSync(probePath, 'utf8');
  fs.unlinkSync(probePath);

  if (actual !== expected) {
    throw new Error(`Read-back mismatch on write probe inside ${dir}`);
  }
  logPass(label, `Read/write/delete probe succeeded in ${dir} (uid=${process.getuid?.() ?? 'n/a'})`);
}

async function main() {
  const customDirArg = parseArg('--dir');
  const targetDir = path.resolve(
    customDirArg || process.env.DATA_DIR?.trim() || '/app/data'
  );
  const healthUrl = parseArg('--health-url') || process.env.VALIDATE_HEALTH_URL?.trim();

  console.log(`[Ponnomela Validate] Checking production readiness for DATA_DIR=${targetDir}`);

  let failed = false;

  // 1. Verify persistent mount point and directory writability
  try {
    if (fs.existsSync('/proc/mounts')) {
      const mounts = fs.readFileSync('/proc/mounts', 'utf8').split('\n');
      const mountEntry = mounts
        .map((line) => line.trim().split(/\s+/))
        .find((parts) => parts.length >= 3 && parts[1] === targetDir);

      if (mountEntry) {
        logPass('Mount Point', `${targetDir} mounted from ${mountEntry[0]} (${mountEntry[2]})`);
      } else if (process.env.NODE_ENV === 'production' && !customDirArg) {
        throw new Error(
          `No dedicated mount point found at "${targetDir}" in /proc/mounts. Attach a persistent volume at /app/data.`
        );
      } else {
        console.log(`[WARN] Mount Point: No separate /proc/mounts entry for "${targetDir}" (local test mode)`);
      }
    }

    if (!fs.existsSync(targetDir)) {
      throw new Error(`Directory "${targetDir}" does not exist. Ensure the persistent volume is mounted.`);
    }
    const stat = fs.statSync(targetDir);
    if (!stat.isDirectory()) {
      throw new Error(`"${targetDir}" exists but is not a directory.`);
    }
    verifyWriteProbe(targetDir, 'Data Volume Writable');

    const uploadsDir = path.join(targetDir, 'uploads');
    if (!fs.existsSync(uploadsDir)) {
      fs.mkdirSync(uploadsDir, { recursive: true });
    }
    verifyWriteProbe(uploadsDir, 'Uploads Volume Writable');
  } catch (err: any) {
    failed = true;
    logFail(
      'Volume Writability',
      `${err?.message || err}. Confirm persistent volume mount and chown 1000:1000 permissions.`
    );
  }

  // 2. Initialize and verify SQLite schema inside targetDir via server/db.ts
  if (!failed) {
    let dbModule: typeof import('../server/db.ts') | null = null;
    try {
      process.env.DATA_DIR = targetDir;
      dbModule = await import('../server/db.ts');
      dbModule.initDatabase();

      const expectedDbPath = path.join(targetDir, 'ponnomela.db');
      if (path.resolve(dbModule.dbPath) !== path.resolve(expectedDbPath)) {
        throw new Error(`Expected dbPath "${expectedDbPath}", got "${dbModule.dbPath}"`);
      }
      if (!fs.existsSync(expectedDbPath)) {
        throw new Error(`Database file "${expectedDbPath}" was not created.`);
      }
      logPass('SQLite Path', `Initialized ${expectedDbPath}`);

      const journalMode = String(dbModule.db.pragma('journal_mode', { simple: true })).toLowerCase();
      const foreignKeys = Number(dbModule.db.pragma('foreign_keys', { simple: true }));
      if (journalMode !== 'wal') {
        throw new Error(`Expected SQLite journal_mode=wal, got "${journalMode}"`);
      }
      if (foreignKeys !== 1) {
        throw new Error(`Expected SQLite foreign_keys=1, got "${foreignKeys}"`);
      }
      logPass('SQLite Pragmas', `journal_mode=${journalMode}, foreign_keys=${foreignKeys}`);

      const tableRows = dbModule.db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
        .all() as Array<{ name: string }>;
      const existingTables = new Set(tableRows.map((r) => r.name));
      const missingTables = REQUIRED_TABLES.filter((t) => !existingTables.has(t));

      if (missingTables.length > 0) {
        throw new Error(`Missing required schema tables: ${missingTables.join(', ')}`);
      }
      logPass('Database Schema', `All ${REQUIRED_TABLES.length} tables verified`);

      const catCount = (dbModule.db.prepare('SELECT COUNT(*) as c FROM categories').get() as { c: number }).c;
      const settingsCount = (dbModule.db.prepare('SELECT COUNT(*) as c FROM settings').get() as { c: number }).c;
      const productCount = (dbModule.db.prepare('SELECT COUNT(*) as c FROM products').get() as { c: number }).c;
      const orderCount = (dbModule.db.prepare('SELECT COUNT(*) as c FROM orders').get() as { c: number }).c;

      if (catCount === 0 || settingsCount === 0) {
        throw new Error(`Seed data incomplete (categories=${catCount}, settings=${settingsCount})`);
      }
      logPass(
        'Seed & Store Data',
        `categories=${catCount}, settings=${settingsCount}, products=${productCount}, orders=${orderCount}`
      );
    } catch (err: any) {
      failed = true;
      logFail('Database Initialization', err?.message || String(err));
    } finally {
      try {
        dbModule?.db.close();
      } catch {
        // ignore close errors
      }
    }
  }

  // 3. Optional live HTTP health endpoint verification
  if (!failed && healthUrl) {
    try {
      const res = await fetch(healthUrl);
      const body = (await res.json()) as { ok?: boolean; status?: string; database?: string };
      if (!res.ok || !body.ok) {
        throw new Error(`HTTP ${res.status}: ${JSON.stringify(body)}`);
      }
      logPass('HTTP Health Check', `${healthUrl} -> ${JSON.stringify(body)}`);
    } catch (err: any) {
      failed = true;
      logFail('HTTP Health Check', err?.message || String(err));
    }
  }

  if (failed) {
    console.error('[Ponnomela Validate] Readiness check FAILED.');
    process.exit(1);
  }

  console.log('[Ponnomela Validate] All persistence and schema readiness checks PASSED.');
}

main();
