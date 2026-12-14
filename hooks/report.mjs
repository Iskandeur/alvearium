#!/usr/bin/env node
// session-board hook entry point: `node report.mjs <HookEventName>`, payload on stdin.
// Contract: never block the session, never fail. Always exit 0, swallow every error.
import { existsSync } from 'node:fs';
import { VERSION } from '../lib/core.mjs';
import { applyAgentFlag, handleHook, linkedContext, mentionsContext, oldPluginNotice, pluginUpdateNotice, rememberMentionAck, staleCopyNotice } from '../lib/runtime.mjs';

const MAX_STDIN = 2 * 1024 * 1024;
const HARD_DEADLINE_MS = 4000;

setTimeout(() => process.exit(0), HARD_DEADLINE_MS).unref();

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('');
    let data = '';
    const done = () => resolve(data);
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => {
      if (data.length < MAX_STDIN) data += chunk;
    });
    process.stdin.on('end', done);
    process.stdin.on('error', done);
    setTimeout(done, 1500).unref();
  });
}

// `--cloud-only`: used by the copy committed into a repo's .claude/settings.json, so a machine that
// also has the plugin installed does not report the same session twice.
if (process.argv.includes('--cloud-only') && process.env.CLAUDE_CODE_REMOTE !== 'true') process.exit(0);

// `SESSION_BOARD=off claude`: keep one session off the board without touching the install.
if (['off', '0', 'false'].includes(String(process.env.SESSION_BOARD || '').toLowerCase())) process.exit(0);

// `--codex`: run by OpenAI Codex CLI's hooks (scripts/codex-setup.mjs), whose payloads have the same
// shape: the session is the `codex` agent's unless SESSION_BOARD_ACTOR says otherwise.
applyAgentFlag(process.argv, process.env);
const codex = process.argv.includes('--codex');

try {
  const raw = await readStdin();
  let input = {};
  try {
    input = JSON.parse(raw || '{}');
  } catch {}
  const event = process.argv[2] || input.hook_event_name;
  const started = Date.now();
  const out = {};
  const status = await handleHook(event, input, { out });
  // Comments that tagged this session on the board (@session/…), and the new comments on the ticket it was
  // opened on (SESSION_BOARD_TICKET): added to the turn the human just started.
  if (event === 'UserPromptSubmit' && (out.mentions?.length || out.linked?.length)) {
    const additionalContext = [mentionsContext(out.mentions), linkedContext(out.linked)].filter(Boolean).join('\n\n');
    if (additionalContext) {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'UserPromptSubmit', additionalContext } }) + '\n');
      // Written: the next event acknowledges these tags; until then the board keeps them due.
      try {
        rememberMentionAck(input.session_id, out.mentions);
      } catch {}
    }
  }
  if (process.env.SESSION_BOARD_DEBUG === '1') {
    const { loadConfig, routeOf } = await import('../lib/runtime.mjs');
    const cfg = loadConfig();
    const where = cfg.remote ? ` · ${cfg.url} via ${routeOf(cfg.url)}` : ' · local board';
    process.stderr.write(`alvearium: ${event} → ${status}${where}${out.error ? `\n  ${out.error}` : ''}\n`);
    if (status === 'ignored' && !input.session_id) process.stderr.write('  (no session_id on stdin: a hook run by hand needs a payload; use scripts/doctor.mjs to test the connection)\n');
  }
  // Storage changes (local board left behind, server switched): at most once per start, never in the
  // cloud copy (which has no local board, and no lib/sync.mjs), never when the server is unreachable.
  // The cloud copy, instead: one line when the server is newer than the copy committed in the repo.
  if (event === 'SessionStart' && process.argv.includes('--cloud-only')) {
    // ENVIRONMENT: written next to the copy by scripts/cloud-apply.mjs (environment setup script, uncommitted)
    const fromEnvironment = existsSync(new URL('../ENVIRONMENT', import.meta.url));
    const text = staleCopyNotice(VERSION, out.serverVersion, process.env, { fromEnvironment });
    if (text) process.stdout.write(JSON.stringify({ systemMessage: text }) + '\n');
  }
  // Not under Codex: those notices name Claude Code commands (plugin updates, the local board's move).
  if (event === 'SessionStart' && !codex && !process.argv.includes('--cloud-only') && !['send-failed', 'backoff'].includes(status)) {
    try {
      const { sessionStartNotice } = await import('../lib/sync.mjs');
      const lines = [
        await sessionStartNotice({ deadlineMs: Math.max(800, 3500 - (Date.now() - started)) }),
        pluginUpdateNotice(VERSION, out.serverVersion),
        oldPluginNotice(process.env, { cwd: input.cwd || process.cwd() }),
      ];
      const text = lines.filter(Boolean).join('\n');
      if (text) process.stdout.write(JSON.stringify({ systemMessage: text }) + '\n');
    } catch (err) {
      if (process.env.SESSION_BOARD_DEBUG === '1') process.stderr.write(`alvearium sync: ${err?.message || err}\n`);
    }
  }
} catch (err) {
  if (process.env.SESSION_BOARD_DEBUG === '1') process.stderr.write(`alvearium: ${err?.message || err}\n`);
}
// No process.exit() here: on Windows, exiting while libuv handles (stdin pipe, fetch socket) are
// still closing aborts with `Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), src\win\async.c`
// (reported 02/10 on SessionEnd and Stop). Close what we opened and let the loop drain; the unref'd
// HARD_DEADLINE timer above stays as the last resort.
process.exitCode = 0;
process.stdin.destroy();
