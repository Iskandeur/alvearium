// The ticket tools over HTTP (server/mcp-http.mjs): same tools and same rights as the API, nothing more.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import './tmp-cleanup.mjs';
import { openStore } from '../lib/store.mjs';
import { localRefusal } from '../lib/runtime.mjs';
import { createApp } from '../server/server.mjs';

const OWNER = 'o'.repeat(32);
const AGENT = 'a'.repeat(32);
const OTHER = 'b'.repeat(32);
let store;
const servers = [];
async function start(opts = {}) {
  const s = createServer(createApp({ token: OWNER, agents: [{ actor: 'bot', token: AGENT }, { actor: 'other', token: OTHER }], store, page: '<html></html>', ...opts }));
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  servers.push(s);
  return `http://127.0.0.1:${s.address().port}`;
}
let base;
before(async () => {
  store = await openStore(join(mkdtempSync(join(tmpdir(), 'mcp-http-')), 'board.db'));
  base = await start();
});
after(() => {
  for (const s of servers) s.close(), s.closeAllConnections();
  store.close();
});
const post = (body, { token = AGENT, headers = {}, url = base, path = '/api/mcp' } = {}) =>
  fetch(url + path, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: JSON.stringify(body) });
const tool = async (name, args, opts) => (await (await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, opts)).json()).result;
const keyOf = (r) => r.content[0].text.match(/[A-Z]+-\d+/)[0];
const event = (id, session = {}, token = AGENT, state = 'working') =>
  post({ v: 1, at: Date.now(), session: { sessionId: id, cwd: '/w', repo: 'o/r', branch: 'main', host: 'box', surface: 'terminal', ...session }, transition: { state, detail: '' } }, { token, path: '/api/event' });

test('handshake, tool list, notification, GET', async () => {
  const init = await (await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18' } })).json();
  assert.equal(init.result.serverInfo.name, 'alvearium');
  const list = await (await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' })).json();
  assert.equal(list.result.tools.length, 10);
  assert.ok(list.result.tools.some((t) => t.name === 'board_feedback'));
  assert.equal((await post({ jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.equal((await fetch(base + '/api/mcp', { headers: { authorization: `Bearer ${AGENT}` } })).status, 405);
});

test('no token, a wrong token or a page session: refused', async () => {
  const msg = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  assert.equal((await post(msg, { token: null })).status, 401);
  assert.equal((await post(msg, { token: 'x'.repeat(32) })).status, 401);
  const s = await post({}, { token: OWNER, path: '/api/session' });
  const cookie = s.headers.get('set-cookie').split(';')[0];
  const { csrf } = await s.json();
  assert.equal((await post(msg, { token: null, headers: { cookie, 'x-csrf-token': csrf } })).status, 403);
});

test('BOARD_MCP_HTTP=0 closes the entry', async () => {
  const url = await start({ mcpHttp: false });
  assert.equal((await post({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, { url })).status, 404);
});

test('an agent token writes as itself or a sub-actor, never as the human or another agent', async () => {
  for (const [asked, got] of [['bot/job-1', 'bot/job-1'], ['user', 'bot'], ['other', 'bot'], ['', 'bot']]) {
    const k = keyOf(await tool('ticket_create', { title: `as ${asked}` }, { headers: { 'x-session-board-actor': asked } }));
    assert.equal(store.getTicket(k).created_by, got, asked);
  }
  // The owner's token used by a program: the program, not the person.
  assert.equal(store.getTicket(keyOf(await tool('ticket_create', { title: 't' }, { token: OWNER, headers: { 'x-session-board-actor': 'user' } }))).created_by, 'claude');
  assert.equal(store.getTicket(keyOf(await tool('ticket_create', { title: 't' }, { token: OWNER, headers: { 'x-session-board-actor': 'opencode' } }))).created_by, 'opencode');
});

test('feedback in, answer out: what two different tools need to talk', async () => {
  const k = keyOf(await tool('board_feedback', { title: 'slow list', type: 'friction' }, { token: OWNER, headers: { 'x-session-board-actor': 'opencode', 'x-session-board-repo': 'git@github.com:o/r.git', 'x-session-board-machine': 'pc' } }));
  const t = store.getTicket(k);
  assert.equal(t.kind, 'feedback');
  assert.equal(t.repo, 'o/r');
  assert.match(t.body, /machine: pc/);
  await tool('ticket_comment', { key: k, text: 'fixed', to: 'opencode' });
  assert.match((await tool('ticket_get', { key: k }, { token: OWNER })).content[0].text, /fixed/);
});

test('the session of the caller is found by thread, by a lone actor, never guessed nor borrowed', async () => {
  await event('s-1', { actor: 'bot/job-1', thread: 'job:1' });
  await event('s-2', { actor: 'bot', thread: 'chat:1' });
  await event('s-3', { actor: 'bot', thread: 'chat:2' });
  const mine = async (headers, opts = {}) => store.getTicket(keyOf(await tool('ticket_create', { title: 'x' }, { headers, ...opts }))).session?.id ?? null;
  assert.equal(await mine({ 'x-session-board-actor': 'bot', 'x-session-board-thread': 'chat:1' }), 's-2');
  assert.equal(await mine({ 'x-session-board-actor': 'bot/job-1' }), 's-1');
  assert.equal(await mine({ 'x-session-board-actor': 'bot' }), null, 'two sessions fit');
  assert.equal(await mine({ 'x-session-board-thread': 'chat:1' }, { token: OTHER }), null, "another agent's thread");
  assert.equal(await mine({ 'x-session-board-session': 's-2' }, { token: OTHER }), null, "another agent's session");
  await event('s-1', { actor: 'bot/job-1', thread: 'job:1' }, AGENT, 'closed');
  assert.equal(await mine({ 'x-session-board-actor': 'bot/job-1' }), null, 'closed');
});

test('a batch answers in order and is bounded', async () => {
  const ping = (id) => ({ jsonrpc: '2.0', id, method: 'ping' });
  assert.deepEqual((await (await post([ping(1), ping(2)])).json()).map((r) => r.id), [1, 2]);
  assert.equal((await post(Array.from({ length: 21 }, (_, i) => ping(i)))).status, 400);
});

test('the http variant of the plugin follows the main one', () => {
  const read = (p) => JSON.parse(readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'));
  const [main, http] = [read('.claude-plugin/plugin.json'), read('http/.claude-plugin/plugin.json')];
  assert.equal(http.name, main.name, 'the tools keep their names');
  assert.equal(http.version, main.version);
  assert.equal(http.mcpServers.tickets.type, 'http');
  const same = JSON.stringify(read('http/hooks/hooks.json').hooks).replaceAll('/../hooks/', '/hooks/');
  assert.equal(same, JSON.stringify(read('hooks/hooks.json').hooks), 'same hooks');
});

test('localRefusal: a missing token is said, the chosen local board still works', () => {
  const dir = { SESSION_BOARD_DIR: mkdtempSync(join(tmpdir(), 'norefuse-')) };
  const url = { SESSION_BOARD_URL: 'https://b.example' };
  assert.match(localRefusal({ ...dir, ...url }), /token is missing/);
  assert.match(localRefusal({ ...dir, SESSION_BOARD_TOKEN: 't' }), /not the server address/);
  assert.match(localRefusal({ ...dir }), /no board server is configured/);
  assert.match(localRefusal({ ...dir, CLAUDE_PLUGIN_OPTION_SERVER_URL: 'https://b.example' }), /token is missing/);
  assert.equal(localRefusal({ ...dir, CLAUDE_PLUGIN_OPTION_SERVER_URL: '' }), '', 'plugin, local on purpose');
  assert.equal(localRefusal({ ...dir }, { codex: true }), '');
  assert.equal(localRefusal({ ...dir, SESSION_BOARD_LOCAL: '1' }), '');
  assert.equal(localRefusal({ ...dir, ...url, SESSION_BOARD_TOKEN: 't' }), '');
});
