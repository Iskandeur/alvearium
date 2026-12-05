#!/usr/bin/env node
// Observer for the `Interrupt` hook (Claude Code 2.1.335 or later). Its input is not documented, so this
// only appends what arrives on stdin, untouched, as one JSON line {ts, payload} to
// <data dir>/interrupts.jsonl. It prints nothing, sends nothing, decides nothing and always exits 0.
// Older Claude Code versions do not know the event and never run it.
import { appendFileSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const MAX_FILE_BYTES = 1024 * 1024; // then interrupts.jsonl becomes interrupts.jsonl.1 (one kept)
const MAX_PAYLOAD_BYTES = 64 * 1024;
const STDIN_WAIT_MS = 1000;

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    const done = () => {
      clearTimeout(timer);
      process.stdin.destroy();
      resolve(Buffer.concat(chunks).subarray(0, MAX_PAYLOAD_BYTES).toString('utf8'));
    };
    const timer = setTimeout(done, STDIN_WAIT_MS);
    process.stdin.on('data', (c) => {
      chunks.push(c);
      size += c.length;
      if (size >= MAX_PAYLOAD_BYTES) done();
    });
    process.stdin.on('end', done);
    process.stdin.on('error', done);
  });
}

try {
  const payload = await readStdin();
  const dir = process.env.SESSION_BOARD_DIR || join(homedir(), '.claude', 'session-board');
  const file = join(dir, 'interrupts.jsonl');
  const line = JSON.stringify({ ts: new Date().toISOString(), payload }) + '\n';
  mkdirSync(dir, { recursive: true });
  let current = 0;
  try {
    current = statSync(file).size;
  } catch {}
  if (current > 0 && current + Buffer.byteLength(line) > MAX_FILE_BYTES) renameSync(file, file + '.1');
  appendFileSync(file, line, { mode: 0o600 });
} catch {
  // An observer never gets in the way of the turn.
}
