// The `Interrupt` observer: whatever arrives on stdin is logged as one line, nothing is printed, exit 0.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SCRIPT = join(ROOT, 'hooks', 'interrupt.mjs');

const run = (dir, input) => spawnSync(process.execPath, [SCRIPT], { input, env: { ...process.env, SESSION_BOARD_DIR: dir }, encoding: 'utf8', timeout: 10_000 });
const lines = (file) => readFileSync(file, 'utf8').trimEnd().split('\n').map((l) => JSON.parse(l));
const fresh = () => mkdtempSync(join(tmpdir(), 'alv-interrupt-'));

test('interrupt hook: valid, invalid and empty stdin each give one line, no output, exit 0', () => {
  const dir = join(fresh(), 'not-there-yet');
  const inputs = ['{"hook_event_name":"Interrupt","session_id":"s1"}', 'not json {\n"', ''];
  for (const input of inputs) {
    const r = run(dir, input);
    assert.equal(r.status, 0);
    assert.equal(r.stdout, '');
    assert.equal(r.stderr, '');
  }
  const got = lines(join(dir, 'interrupts.jsonl'));
  assert.deepEqual(got.map((l) => l.payload), inputs);
  for (const l of got) assert.ok(!Number.isNaN(Date.parse(l.ts)));
});

test('interrupt hook: past 1 MB the log rotates to .1, and a huge payload is cut', () => {
  const dir = fresh();
  const file = join(dir, 'interrupts.jsonl');
  const old = 'x'.repeat(1024 * 1024 - 10) + '\n';
  writeFileSync(file, old);
  assert.equal(run(dir, 'after').status, 0);
  assert.equal(readFileSync(file + '.1', 'utf8'), old);
  assert.deepEqual(lines(file).map((l) => l.payload), ['after']);
  assert.equal(run(dir, 'y'.repeat(300_000)).status, 0);
  assert.equal(lines(file)[1].payload.length, 64 * 1024);
  assert.ok(statSync(file).size < 1024 * 1024);
});

test('interrupt hook: a log that cannot be written is silent and still exits 0', () => {
  const dir = join(fresh(), 'a-file');
  writeFileSync(dir, '');
  const r = run(dir, '{}');
  assert.equal(r.status, 0);
  assert.equal(r.stdout + r.stderr, '');
  assert.ok(!existsSync(join(dir, 'interrupts.jsonl')));
});

test('hooks.json runs the observer on Interrupt, synchronously, with a short timeout', () => {
  const { hooks } = JSON.parse(readFileSync(join(ROOT, 'hooks', 'hooks.json'), 'utf8'));
  assert.deepEqual(hooks.Interrupt, [{ matcher: '', hooks: [{ type: 'command', command: 'node "${CLAUDE_PLUGIN_ROOT}/hooks/interrupt.mjs"', timeout: 3 }] }]);
});
