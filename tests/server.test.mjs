// Static server smoke test. Runs a temp copy in a folder whose path has a space,
// so it also catches URL/path handling regressions on any platform.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, cp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { once } from 'node:events';

function sparePort() {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const port = probe.address().port;
      probe.close(() => resolve(port));
    });
  });
}

test('static server serves the app and src files from a path with spaces', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pnz server '));
  let child = null;
  try {
    await cp(new URL('../server.mjs', import.meta.url), join(dir, 'server.mjs'));
    await cp(new URL('../index.html', import.meta.url), join(dir, 'index.html'));
    await cp(new URL('../src', import.meta.url), join(dir, 'src'), { recursive: true });
    const port = await sparePort();
    child = spawn(process.execPath, ['server.mjs'], {
      cwd: dir,
      env: { ...process.env, PORT: String(port) },
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let log = '';
    child.stdout.on('data', d => { log += d; });
    child.stderr.on('data', d => { log += d; });
    let ready = false;
    for (let i = 0; i < 40 && !ready; i++) {
      try {
        const probe = await fetch(`http://127.0.0.1:${port}/`);
        if (probe.status === 200) ready = true;
      } catch { /* server still starting */ }
      if (!ready) await new Promise(r => setTimeout(r, 50));
    }
    assert.equal(ready, true, 'server did not start: ' + log);

    const home = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(home.status, 200);
    const html = await home.text();
    assert.match(html, /<title>Protoneuronz Next<\/title>/);
    assert.match(html, /What's on your mind\?/);
    assert.match(html, /src="\.\/src\/ui\.js"/);

    for (const path of ['/src/ui.js', '/src/styles.css', '/%73rc/ui.js']) {
      const res = await fetch(`http://127.0.0.1:${port}${path}`);
      assert.equal(res.status, 200, path);
      assert.ok((await res.text()).length > 100, path);
    }
    const missing = await fetch(`http://127.0.0.1:${port}/not-a-real-file.js`);
    assert.equal(missing.status, 404);
    const traversal = await fetch(`http://127.0.0.1:${port}/%2e%2e/%2e%2e/etc/passwd`);
    assert.equal(traversal.status, 404);
  } finally {
    if (child) {
      child.kill('SIGTERM');
      await Promise.race([once(child, 'exit'), new Promise(r => setTimeout(r, 1000))]);
    }
    await rm(dir, { recursive: true, force: true });
  }
});
