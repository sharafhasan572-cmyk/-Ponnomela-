import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';

function parseArg(flag: string): string | undefined {
  const prefix = `${flag}=`;
  const eq = process.argv.find((a) => a.startsWith(prefix));
  if (eq) return eq.slice(prefix.length).trim();
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1].trim();
  return undefined;
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function pass(step: string, detail: string) {
  console.log(`[PASS] ${step}: ${detail}`);
}

function fail(step: string, detail: string): never {
  console.error(`[FAIL] ${step}: ${detail}`);
  process.exit(1);
}

async function isHealthy(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl}/api/health`);
    if (!res.ok) return false;
    const body = (await res.json()) as { ok?: boolean };
    return Boolean(body.ok);
  } catch {
    return false;
  }
}

async function main() {
  const customUrl = parseArg('--url') || process.env.SMOKE_TEST_URL?.trim();
  const customDir = parseArg('--dir');
  const targetDir = path.resolve(customDir || process.env.DATA_DIR?.trim() || '/app/data');
  const logFile = parseArg('--log-file');
  const keepTestOrder = hasFlag('--keep-order');
  const port = Number(parseArg('--port') || process.env.PORT || 8080);

  let baseUrl = customUrl ? customUrl.replace(/\/+$/, '') : `http://127.0.0.1:${port}`;
  let spawnedProc: ReturnType<typeof spawn> | null = null;
  let capturedStdout = '';
  let capturedStderr = '';

  const dbFile = path.join(targetDir, 'ponnomela.db');

  console.log(`[Ponnomela Smoke Test] Target DATA_DIR=${targetDir}`);

  try {
    // 1. Ensure target volume directory is accessible/writable
    if (!fs.existsSync(targetDir)) {
      fail('Volume Check', `Directory "${targetDir}" does not exist. Mount /app/data or pass --dir.`);
    }
    fs.accessSync(targetDir, fs.constants.R_OK | fs.constants.W_OK);
    pass('Volume Check', `${targetDir} is readable and writable`);

    // 2. Connect to running server or spawn an ephemeral production instance against targetDir
    if (customUrl) {
      if (!(await isHealthy(baseUrl))) {
        fail('Server Health', `Server at ${baseUrl} is not healthy.`);
      }
      pass('Server Health', `${baseUrl}/api/health returned 200`);
    } else if (!customDir && (await isHealthy(baseUrl))) {
      pass('Server Health', `Connected to running server at ${baseUrl}`);
    } else {
      const smokePort = 3095;
      baseUrl = `http://127.0.0.1:${smokePort}`;
      const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
      if (!fs.existsSync(tsxBin)) {
        fail('Server Spawn', `tsx binary not found at ${tsxBin}`);
      }

      console.log(`[Ponnomela Smoke Test] Starting ephemeral production server on ${baseUrl}...`);
      spawnedProc = spawn(tsxBin, ['server.ts'], {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(smokePort),
          DATA_DIR: targetDir,
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      spawnedProc.stdout?.on('data', (chunk) => {
        capturedStdout += chunk.toString();
      });
      spawnedProc.stderr?.on('data', (chunk) => {
        capturedStderr += chunk.toString();
      });

      let ready = false;
      for (let i = 0; i < 30; i++) {
        if (await isHealthy(baseUrl)) {
          ready = true;
          break;
        }
        await new Promise((r) => setTimeout(r, 300));
      }
      if (!ready) {
        fail('Server Spawn', `Ephemeral server failed to become healthy. stderr=${capturedStderr}`);
      }
      pass('Server Health', `Ephemeral production server healthy at ${baseUrl}`);
    }

    // 3. Pick a real in-stock approved product
    const prodRes = await fetch(`${baseUrl}/api/products`);
    if (!prodRes.ok) {
      fail('Catalog Fetch', `GET /api/products returned ${prodRes.status}`);
    }
    const prodJson = (await prodRes.json()) as {
      products?: Array<{ id: number; title_en: string; stock: number; discount_price?: number; regular_price: number }>;
    };
    const product = (prodJson.products || []).find((p) => Number(p.stock) >= 1);
    if (!product) {
      fail('Catalog Fetch', 'No approved in-stock product found to test checkout.');
    }
    pass('Catalog Fetch', `Selected product #${product.id} (${product.title_en}, stock=${product.stock})`);

    // 4. Submit mock COD order to POST /api/orders
    const smokeMobile = '01711000000';
    const orderPayload = {
      items: [{ productId: product.id, quantity: 1 }],
      customer_name: 'Smoke Test Verification',
      mobile: smokeMobile,
      division: 'Dhaka',
      district: 'Dhaka',
      upazila: 'Dhanmondi',
      address_line: 'House 10, Road 4, Dhanmondi, Dhaka',
      instructions: 'Automated deployment smoke test order',
      payment_method: 'cod',
    };

    const orderRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'Ponnomela-Web',
      },
      body: JSON.stringify(orderPayload),
    });

    const orderData = (await orderRes.json()) as {
      order?: { id: string; total_amount: number; status: string; items: Array<{ product_id: number; quantity: number }> };
      error?: string;
    };

    if (orderRes.status !== 201 || !orderData.order?.id) {
      fail('Checkout Submission', `Expected 201, got ${orderRes.status}: ${orderData.error || JSON.stringify(orderData)}`);
    }
    const createdOrderId = orderData.order.id;
    pass(
      'Checkout Submission',
      `POST /api/orders -> 201 (orderId=${createdOrderId}, total=৳${orderData.order.total_amount})`
    );

    // 5. Verify request was properly logged
    const expectedLogNeedle = `orderId=${createdOrderId}`;
    if (spawnedProc) {
      await new Promise((r) => setTimeout(r, 150));
      if (!capturedStdout.includes(expectedLogNeedle)) {
        fail('Request Logging', `Expected "${expectedLogNeedle}" in server stdout logs.`);
      }
      pass('Request Logging', `Verified stdout log contains "${expectedLogNeedle}"`);
    } else if (logFile) {
      if (!fs.existsSync(logFile)) {
        fail('Request Logging', `Specified log file "${logFile}" does not exist.`);
      }
      const logContent = fs.readFileSync(logFile, 'utf8');
      if (!logContent.includes(expectedLogNeedle)) {
        fail('Request Logging', `Expected "${expectedLogNeedle}" in ${logFile}`);
      }
      pass('Request Logging', `Verified ${logFile} contains "${expectedLogNeedle}"`);
    } else {
      console.log(`[INFO] Request Logging: Pass --log-file=<path> to verify external server logs (stdout logs "${expectedLogNeedle}").`);
    }

    // 6. Verify SQLite database write inside the mounted volume (DATA_DIR/ponnomela.db)
    if (!fs.existsSync(dbFile)) {
      fail('Volume DB Write', `Expected SQLite file "${dbFile}" does not exist.`);
    }

    const verifyDb = new Database(dbFile, { readonly: true });
    const dbOrder = verifyDb
      .prepare('SELECT id, total_amount, status FROM orders WHERE id = ?')
      .get(createdOrderId) as { id: string; total_amount: number; status: string } | undefined;
    const dbItemCount = (
      verifyDb.prepare('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ?').get(createdOrderId) as { c: number }
    ).c;
    const updatedProduct = verifyDb
      .prepare('SELECT stock FROM products WHERE id = ?')
      .get(product.id) as { stock: number } | undefined;
    verifyDb.close();

    if (!dbOrder || dbItemCount < 1) {
      fail('Volume DB Write', `Order ${createdOrderId} not persisted in ${dbFile}`);
    }
    if (!updatedProduct || updatedProduct.stock !== product.stock - 1) {
      fail(
        'Volume DB Write',
        `Expected product #${product.id} stock to decrement from ${product.stock} to ${product.stock - 1}, got ${updatedProduct?.stock}`
      );
    }
    pass(
      'Volume DB Write',
      `Verified order ${createdOrderId} & item row persisted in ${dbFile} (stock decremented ${product.stock} -> ${updatedProduct.stock})`
    );

    // 7. Verify order tracking endpoint & clean up smoke-test order so store state stays clean
    const trackRes = await fetch(
      `${baseUrl}/api/orders/track/${encodeURIComponent(createdOrderId)}?mobile=${encodeURIComponent(smokeMobile)}`
    );
    if (!trackRes.ok) {
      fail('Order Tracking Verification', `GET /api/orders/track/${createdOrderId} returned ${trackRes.status}`);
    }
    pass('Order Tracking Verification', `Order ${createdOrderId} readable via API`);

    if (!keepTestOrder) {
      const cancelRes = await fetch(`${baseUrl}/api/orders/${encodeURIComponent(createdOrderId)}/cancel`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'Ponnomela-Web',
        },
        body: JSON.stringify({ mobile: smokeMobile }),
      });
      if (!cancelRes.ok) {
        fail('Cleanup Cancellation', `Unable to cancel smoke test order ${createdOrderId} (${cancelRes.status})`);
      }

      // Remove synthetic smoke test row from mounted SQLite DB so Owner Dashboard remains pristine
      const cleanupDb = new Database(dbFile);
      cleanupDb.prepare('DELETE FROM order_items WHERE order_id = ?').run(createdOrderId);
      cleanupDb.prepare('DELETE FROM orders WHERE id = ?').run(createdOrderId);
      const restored = cleanupDb.prepare('SELECT stock FROM products WHERE id = ?').get(product.id) as { stock: number };
      cleanupDb.close();

      if (restored.stock !== product.stock) {
        fail('Cleanup Restoration', `Expected stock restored to ${product.stock}, got ${restored.stock}`);
      }
      pass('Cleanup', `Cancelled & removed smoke-test order ${createdOrderId}; restored stock to ${restored.stock}`);
    }

    console.log('[Ponnomela Smoke Test] All checkout, logging, and volume persistence checks PASSED.');
  } finally {
    if (spawnedProc && !spawnedProc.killed) {
      spawnedProc.kill('SIGTERM');
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, 4000);
        spawnedProc?.once('exit', () => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
  }
}

main().catch((err) => {
  console.error('[Ponnomela Smoke Test ERROR]', err);
  process.exit(1);
});
