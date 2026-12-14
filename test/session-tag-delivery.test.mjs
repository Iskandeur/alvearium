// 0.9.38: a session's tags go to the caller that opened the session, stay due until the hook says it
// wrote them, and never involve an invited member's sessions.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { classify } from '../lib/core.mjs';
import { handleHook, localDbPath, rememberMentionAck } from '../lib/runtime.mjs';
import { openStore } from '../lib/store.mjs';
import { Accounts } from '../lib/accounts.mjs';
import { createApp } from '../server/server.mjs';

const MAIN = 'm'.repeat(32);
const AGENT = 'a'.repeat(32);
const OWNER_SID = '1a2b3c4d-0000-4000-8000-000000000001';
const AGENT_SID = '2b3c4d5e-0000-4000-8000-000000000002';
const MEMBER_SID = '3c4d5e6f-0000-4000-8000-000000000003';

async function setup() {
  let t = Date.now() - 600_000;
  const store = await openStore(':memory:', { now: () => (t += 1000) });
  const accounts = new Accounts(store);
  const member = accounts.createMember({ name: 'Bo', role: 'member' }, 'user');
  const tok = { owner: MAIN, agent: AGENT, member: accounts.issueToken(member.id).token };
  const server = createServer(createApp({ token: MAIN, agents: [{ actor: 'bot', token: AGENT }], store, accounts, page: '<html></html>' }));
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const headers = (who) => ({ authorization: `Bearer ${tok[who]}`, 'content-type': 'application/json' });
  const event = async (who, sessionId, extra = {}) => {
    const res = await fetch(`${base}/api/event`, {
      method: 'POST',
      headers: headers(who),
      body: JSON.stringify({ v: 1, session: { sessionId, repo: 'acme/api' }, transition: classify('UserPromptSubmit', { prompt: 'go' }), at: Date.now(), ...extra }),
    });
    assert.equal(res.status, 202);
    return res.json();
  };
  const taggable = async (who) => (await (await fetch(`${base}/api/sessions/taggable`, { headers: headers(who) })).json()).sessions;
  const tag = (handle, text = 'please look') => {
    const k = store.createTicket({ title: 'T', assignee: 'user' }, { actor: 'user' });
    store.comment(k.key, `@session/${handle} ${text}`, { actor: 'user' });
    return k.key;
  };
  return { store, event, taggable, tag, close: () => (server.close(), store.close()) };
}

test('over HTTP: another token that knows a session id cannot take its tags', async () => {
  const s = await setup();
  try {
    await s.event('owner', OWNER_SID);
    const key = s.tag('1a2b3c4d');
    assert.equal((await s.event('agent', OWNER_SID, { mentions: true })).mentions, undefined, 'an agent token: nothing');
    assert.equal((await s.event('member', OWNER_SID, { mentions: true })).mentions, undefined, 'a member token: nothing');
    const mine = await s.event('owner', OWNER_SID, { mentions: true });
    assert.equal(mine.mentions.length, 1, 'still due to the session that was tagged');
    assert.equal(mine.mentions[0].key, key);
  } finally {
    s.close();
  }
});

test('over HTTP: an agent token with mentions: true receives the tags of its own session', async () => {
  const s = await setup();
  try {
    await s.event('agent', AGENT_SID);
    s.tag('2b3c4d5e', 'run the migration');
    assert.equal((await s.event('owner', AGENT_SID, { mentions: true })).mentions, undefined, 'not the owner token either: the agent opened it');
    const reply = await s.event('agent', AGENT_SID, { mentions: true });
    assert.equal(reply.mentions.length, 1);
    assert.match(reply.mentions[0].text, /run the migration/);
    assert.deepEqual((await s.event('agent', AGENT_SID, { mentions: true })).mentions, [], 'an older hook: handed once');
  } finally {
    s.close();
  }
});

test('over HTTP: an invited member is never handed tags, and member sessions are not taggable', async () => {
  const s = await setup();
  try {
    await s.event('member', MEMBER_SID);
    await s.event('owner', OWNER_SID);
    assert.equal(s.store.sessionByHandle('session/3c4d5e6f'), null, 'a member session has no handle');
    s.tag('3c4d5e6f');
    assert.equal((await s.event('member', MEMBER_SID, { mentions: true })).mentions, undefined, 'refused to a member');
    assert.equal(s.store.takeSessionMentions(MEMBER_SID).length, 0, 'nothing was queued for it');
    assert.deepEqual((await s.taggable('owner')).map((x) => x.id), [OWNER_SID], "the owner lists its sessions, not the member's");
    assert.deepEqual(await s.taggable('member'), [], "a member does not see the owner's sessions");
    assert.deepEqual(await s.taggable('agent'), [], 'nor does an agent token');
  } finally {
    s.close();
  }
});

test('over HTTP: with mentions_ack, a tag stays due until acknowledged, at most 3 hand-outs', async () => {
  const s = await setup();
  try {
    await s.event('owner', OWNER_SID);
    s.tag('1a2b3c4d', 'first');
    const one = await s.event('owner', OWNER_SID, { mentions: true, mentions_ack: [] });
    assert.equal(one.mentions.length, 1);
    const id = one.mentions[0].id;
    assert.ok(Number.isSafeInteger(id));
    assert.equal((await s.event('owner', OWNER_SID, { mentions: true, mentions_ack: [] })).mentions[0].id, id, 'not acknowledged: handed again');
    await s.event('agent', OWNER_SID, { mentions_ack: [id] });
    assert.equal((await s.event('owner', OWNER_SID, { mentions: true, mentions_ack: [id] })).mentions.length, 0, "another token's ack is ignored, the session's own counts");
    s.tag('1a2b3c4d', 'second');
    for (let i = 0; i < 3; i++) assert.equal((await s.event('owner', OWNER_SID, { mentions: true, mentions_ack: [] })).mentions.length, 1);
    assert.deepEqual((await s.event('owner', OWNER_SID, { mentions: true, mentions_ack: [] })).mentions, [], 'given up after 3 hand-outs');
  } finally {
    s.close();
  }
});

test('local board: the hook acknowledges what it wrote; a tag it did not write comes back', async () => {
  const env = { SESSION_BOARD_DIR: mkdtempSync(join(tmpdir(), 'sb-tag-ack-')) };
  const base = { session_id: OWNER_SID, cwd: '/w/api' };
  await handleHook('UserPromptSubmit', { ...base, prompt: 'start' }, { env });
  const store = await openStore(localDbPath(env));
  const t = store.createTicket({ title: 'Check', assignee: 'user' }, { actor: 'user' });
  store.comment(t.key, '@session/1a2b3c4d please check', { actor: 'user' });
  store.close();
  const take = async (n) => {
    const out = {};
    await handleHook('UserPromptSubmit', { ...base, prompt: `turn ${n}` }, { env, now: Date.now() + n * 60_000, out });
    return out.mentions;
  };
  const first = await take(1);
  assert.equal(first.length, 1, 'handed; the hook was stopped before writing it');
  const again = await take(2);
  assert.equal(again.length, 1, 'handed again');
  assert.ok(rememberMentionAck(OWNER_SID, again, env));
  assert.deepEqual(await take(3), [], 'acknowledged by the next event');
});
