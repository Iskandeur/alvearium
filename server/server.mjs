#!/usr/bin/env node
// session-board server: receives hook events, stores tickets, serves the API and one web page.
// Zero dependencies. Storage: node:sqlite (Node ≥ 22.13), one file `board.db` in the data directory.
//
// Env:
//   SESSION_BOARD_TOKEN       bearer token (or SESSION_BOARD_TOKEN_FILE: path to a file holding it)
//   SESSION_BOARD_AGENT_TOKENS_FILE  agent tokens, one `<actor> <token>` per line
//                                    (default <SESSION_BOARD_DATA>/agent-tokens; absent = none)
//   SESSION_BOARD_DATA        directory for board.db                (default ./data)
//   PORT                      listen port                           (default 8793)
//   HOST                      listen address                        (default 0.0.0.0)
//   BOARD_KEY_PREFIX          ticket key prefix, 2 to 8 letters    (default ALV; SB on a board from before 0.5.3)
//   SESSION_BOARD_TRUST_PROXY=1  rate limits key on CF-Connecting-IP / X-Forwarded-For (only behind a proxy you run)
//   SESSION_BOARD_ACTIONS_FILE   ticket actions, a JSON array (server/actions.mjs); unreadable = no start
//
// Routes (all /api/* need `Authorization: Bearer <token>`, the main token or an agent token; a
// request made with an agent token acts as that agent and never as the user, see `authOf`):
//   POST /api/event                 hook event (v0.1 payload, still the only thing hooks send);
//                                   the reply carries `server_version` (vendored copies compare it)
//   GET  /api/version               { version, settings: { missing } } of this server (server/settings.json)
//   GET  /api/changelog             { version, releases: [{ version, date, items }] }, newest first: the
//                                   page's "What's new" (server/changelog.json, written for users)
//   GET  /api/board                 v0.1 board (sessions in columns) + `tickets.counts`
//   POST /api/dismiss               v0.1: { sessionId } → the session's review ticket is done
//   GET  /api/tickets               list: ?session&repo&branch&machine&origin&status&assignee&kind
//                                   &label&source&priority&parent&q&created_after…&archived&sort&limit&offset
//   GET  /api/tickets/board         same filters, grouped in board columns
//   GET  /api/tickets/next          open, unblocked work, by priority → rank → age (same filters + actor)
//   POST /api/tickets/:key/move     { after | before }: manual order (drag and drop)
//   GET  /api/stream                Server-Sent Events: one `change` per change, `:` heartbeat every 15 s
//   GET  /api/actors                who acts on the board (humans, agents, subagents, system)
//   POST /api/tickets               create
//   GET  /api/tickets/:key          one ticket with history and sub-tickets
//   POST|PATCH /api/tickets/:key    update (status, title, body, labels, …, optional `comment`)
//   POST /api/tickets/:key/comments { text }  (a comment or a body above MAX_TEXT_CHARS = 64 000
//                                   characters is refused with 413 and a message, never cut)
//   POST /api/tickets/:key/answer   { answer: option|yes|no|done|later|decline|undo, choice, days }: a button of the
//                                   "Waiting on you" lane = a comment from you + a reversible move
//   GET  /api/unread                tickets where someone answered you since you last opened them: { count, tickets }
//   POST /api/tickets/:key/seen     you opened it: its replies are read (stored per reader, on every device)
//   GET  /api/facets                values to filter on (repos, sessions, machines, labels, kinds)
//   GET  /api/sessions              sessions, most recent first (?repo)
//   GET  /api/sessions/taggable     sessions seen in the last 30 min, each with its @session/… handle
//   POST /api/import                { board, machine, sessions, tickets }: a machine's local board.db,
//                                   idempotent per (board, ticket id); the plugin sends it once
//   DELETE /api/sessions/:id        a session and its tickets (cleanup, tests)
//   GET  /api/roi                   lane scores posted by the installation: { summary, at, actor, stale, scores }
//   PUT  /api/roi                   owner, or an agent in BOARD_JOB_ACTORS: { summary?, scores: [{ key, score, note?, badge? }] },
//                                   replaces the snapshot (lib/roi.mjs); a snapshot older than 6 h is ignored
//   GET  /api/closures              what became of each actor's closures per week (?weeks=8): { rows, lines, read_as }, no score
//   GET  /api/actions               ticket actions declared by this installation (owner, admin; empty for others)
//   POST /api/mcp                   the ticket tools for MCP clients over HTTP (server/mcp-http.mjs), Bearer token only;
//                                   BOARD_MCP_HTTP=0 closes it
//   POST /api/tickets/:key/actions/:id  owner, admin: run one (the server calls its webhook, see server/actions.mjs)
import { createServer } from 'node:http';
import { pwaRoute } from './pwa.mjs';
import { timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MAX_TEXT_CHARS, VERSION, compareVersions, normalizeActorId, parseFilters, sanitizeEvent } from '../lib/core.mjs';
import { openStore } from '../lib/store.mjs';
import { loadManifest, settingsReport, warnLines } from '../lib/settings.mjs';
import { trustedActor } from '../lib/triage.mjs';
import { AVATAR_MAX_BYTES, checkAvatar } from '../lib/avatar.mjs';
import { ATTACHMENT_MAX_BYTES, INLINE_TYPES, attachmentMaxBytes, checkAttachment, contentDisposition, humanSize } from '../lib/attachment.mjs';
import { FIGURES_SLOT, figuresForPage } from '../lib/figures.mjs';
import '../lib/roi.mjs';
import { CLOSURES_FIGURE, WEEK_MS, closureRows, describeClosureRow, weekOf } from '../lib/closures.mjs';
import { inviteRoutes } from './invites.mjs';
import { actionRoutes, loadActions } from './actions.mjs';
import { MCP_PATH, mcpRoute } from './mcp-http.mjs';
import { Accounts, GRANTABLE_ROLES, OWNER_ID, SESSION_TTL_MS, can } from '../lib/accounts.mjs';
import { isEntryPoint } from '../lib/core.mjs';
import { normalizePr, startHoldClock } from '../lib/hold.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const MAX_BODY = 64 * 1024;
// Creating or updating a ticket may carry a body and a comment of MAX_TEXT_CHARS each. The real limit
// is in characters, checked by the store after parsing with a clear 413 ("comment too long: …"); this
// byte bound only has to let every legal text through. Worst case, JSON spends 6 bytes on one
// character (a control character is written \u00XX; a lone surrogate too), so: body + comment at 6
// bytes each, plus MAX_BODY for the other fields. Only the ticket write routes take it; every other
// route keeps MAX_BODY.
export const MAX_TICKET_REQUEST = 2 * MAX_TEXT_CHARS * 6 + MAX_BODY;
// Past its limit a request is still read, and dropped, for this many bytes, so that a sender slightly
// over gets the 413 and its message; beyond that the connection is cut. Fixed and small for every
// route (an import's 4 MiB limit must not mean reading 16 MiB more).
export const DRAIN_AFTER_LIMIT = 256 * 1024;
const MAX_IMPORT_BODY = 4 * 1024 * 1024;

export function readToken(env = process.env) {
  if (env.SESSION_BOARD_TOKEN) return env.SESSION_BOARD_TOKEN.trim();
  if (env.SESSION_BOARD_TOKEN_FILE) return readFileSync(env.SESSION_BOARD_TOKEN_FILE, 'utf8').trim();
  return '';
}

export function bearerOk(header, token) {
  if (!token || typeof header !== 'string' || !header.startsWith('Bearer ')) return false;
  const a = Buffer.from(header.slice(7).trim());
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Actor ids an agent token can never be bound to: they mean the person, or the hooks. */
const RESERVED_AGENT_ACTORS = ['user', 'hook'];

/**
 * Agent tokens, for agents and bots that run sessions unattended (a daemon, CI). One per line:
 * `<actor> <token>`; blank lines and `#` comments are skipped. The actor is the agent's root id:
 * what it writes is attributed to it, or to one of its sub-actors (`agent-a` → `agent-a/job-42`), never
 * to `user`. Throws on a line it cannot read: a typo must not leave an agent with the main token.
 */
export function parseAgentTokens(text) {
  const out = [];
  for (const [i, raw] of String(text ?? '').split(/\r?\n/).entries()) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const [actorRaw, token, extra] = line.split(/\s+/);
    const actor = normalizeActorId(actorRaw);
    if (!actor || !token || extra !== undefined) throw new Error(`agent tokens, line ${i + 1}: expected "<actor> <token>"`);
    if (RESERVED_AGENT_ACTORS.includes(actor)) throw new Error(`agent tokens, line ${i + 1}: "${actor}" cannot be an agent`);
    if (token.length < 24) throw new Error(`agent tokens, line ${i + 1}: the token must be at least 24 characters`);
    if (out.some((a) => a.token === token)) throw new Error(`agent tokens, line ${i + 1}: this token is already listed`);
    out.push({ actor, token });
  }
  return out;
}

/** The agent tokens file: SESSION_BOARD_AGENT_TOKENS_FILE, else `agent-tokens` in the data directory. */
export function readAgentTokens(env = process.env, dataDir = env.SESSION_BOARD_DATA || join(process.cwd(), 'data')) {
  const explicit = env.SESSION_BOARD_AGENT_TOKENS_FILE?.trim();
  const path = explicit || join(dataDir, 'agent-tokens');
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (e) {
    if (!explicit && e?.code === 'ENOENT') return [];
    throw new Error(`cannot read the agent tokens (${path}): ${e?.code || e?.message || e}`);
  }
  return parseAgentTokens(text);
}

/**
 * Who is calling: `{ kind: 'agent', actor }` for an agent token, `{ kind: 'user' }` for the main
 * token, null otherwise. Agent tokens are checked first: whatever the configuration, a request that
 * carries one is never the user.
 */
export function authOf(header, { token, agents = [] }) {
  for (const a of agents) if (bearerOk(header, a.token)) return { kind: 'agent', actor: a.actor };
  return bearerOk(header, token) ? { kind: 'user' } : null;
}

/** An actor id an agent may use: its root, or a sub-actor under it (`agent-a/job-42`); else the root. */
export function scopeActor(requested, root) {
  const id = normalizeActorId(requested);
  return id && (id === root || id.startsWith(root + '/')) ? id : root;
}

/** A display name that reads as the person (`You`, `user`) is dropped: names never impersonate. */
export function agentDisplayName(name) {
  const n = String(name ?? '').trim();
  return n && !/^(you|user)$/i.test(n) ? n : null;
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  });
  res.end(typeof body === 'string' ? body : JSON.stringify(body));
}

function readBody(req, max = MAX_BODY) {
  return readRaw(req, max).then((b) => b.toString('utf8'));
}

/** Bytes of request bodies this process has read (tests prove with it that a refusal reads little or nothing). */
export const bodyStats = { read: 0 };

/**
 * A request refused before its body is read (no credential, bad CSRF, too many failures) closes the
 * connection after the answer: otherwise Node would read and discard the whole unread body to keep the
 * connection alive, up to the 814 KiB of a ticket route for a sender nobody knows.
 */
function refuseUnread(req, res, status, body) {
  if (Number(req.headers['content-length']) > 0 || req.headers['transfer-encoding']) res.setHeader('connection', 'close');
  return send(res, status, body);
}

export function readRaw(req, max = MAX_BODY) {
  return new Promise((resolve, reject) => {
    let size = 0;
    let over = false;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      bodyStats.read += c.length;
      if (over) {
        // Read and drop the rest, so that the client gets the 413 and its message instead of a reset
        // connection (until 0.5.9 the socket was destroyed at once and the answer never arrived); a
        // sender that keeps going more than DRAIN_AFTER_LIMIT past the limit is cut off.
        if (size > max + DRAIN_AFTER_LIMIT) {
          req.removeAllListeners('data');
          req.destroy();
        }
        return;
      }
      if (size > max) {
        over = true;
        chunks.length = 0;
        reject(Object.assign(new Error('too large'), { status: 413 }));
      } else chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

async function jsonBody(req, max = MAX_BODY) {
  try {
    const v = JSON.parse((await readBody(req, max)) || '{}');
    if (!v || typeof v !== 'object') throw new Error('bad');
    return v;
  } catch (e) {
    throw Object.assign(new Error(e.status === 413 ? `request too large (max ${Math.floor(max / 1024)} KiB)` : 'bad body'), { status: e.status || 400 });
  }
}

/**
 * Who made a change. With the main token: the `x-session-board-actor` header (the MCP server sends
 * `claude`, or the SESSION_BOARD_ACTOR of its session), optionally named by
 * `x-session-board-actor-name`; the page, the CLI and anything without the header is the user.
 * With an agent token: the token's actor, or a sub-actor under it named by the header; never `user`,
 * `claude` or `hook`, whatever the header says.
 */
export function actorOfAuth(req, store, auth = { kind: 'user' }, accounts = null) {
  const header = req.headers['x-session-board-actor'];
  let id;
  if (auth.kind === 'agent') id = scopeActor(header, auth.actor);
  else if (auth.kind === 'member') {
    // A member's own Claude is `<member>/claude`; anything else it names stays under the member.
    const h = normalizeActorId(header);
    if (!h || h === 'user' || h === auth.member) return auth.member;
    id = h === 'claude' ? `${auth.member}/claude` : scopeActor(h, auth.member);
    if (id === auth.member) return auth.member;
    store.touchActor({ id, type: 'agent', name: h === 'claude' ? 'Claude' : null, parent: auth.member });
    return id;
  } else {
    id = normalizeActorId(header);
    if (!id || id === 'user') return 'user';
    if (id === 'claude' || id === 'hook') return id;
    // A header never names another human: what the owner's token does is the owner's.
    if (accounts?.getMember(id)) return 'user';
  }
  if (id === 'claude') return id;
  let name = null;
  try {
    name = agentDisplayName(decodeURIComponent(String(req.headers['x-session-board-actor-name'] || '')));
  } catch {}
  store.touchActor({ id, type: 'agent', name });
  return id;
}

/** An event sent with an agent or member token: its session belongs to that agent or member. */
function scopeEvent(evt, auth) {
  if (auth.kind === 'member') {
    const raw = normalizeActorId(evt.identity.actor);
    const actor = !raw || raw === 'claude' || raw === 'user' ? `${auth.member}/claude` : scopeActor(raw, auth.member);
    // 0.9.4: what this session asks (permissions, questions, review) waits on the member, not on the owner.
    return { ...evt, identity: { ...evt.identity, actor, human: auth.member, actorName: agentDisplayName(evt.identity.actorName) ?? (actor.endsWith('/claude') ? 'Claude' : undefined) } };
  }
  // Only a member token names the session's human: never the payload.
  if (auth.kind !== 'agent') return { ...evt, identity: { ...evt.identity, human: undefined } };
  const actor = scopeActor(evt.identity.actor, auth.actor);
  return { ...evt, identity: { ...evt.identity, actor, human: undefined, actorName: agentDisplayName(evt.identity.actorName) ?? undefined } };
}

const forbidden = (res, what, auth) =>
  send(res, 403, { error: auth?.kind === 'agent' || !auth ? `an agent token cannot ${what}` : `the ${auth.role} role cannot ${what}` });

/**
 * Who may change an actor's name or picture: owner and admin any; an agent itself and its
 * sub-actors; any human itself and its sub-actors (its own Claude). Never another human.
 */
export function canEditActor(auth, id) {
  const sid = String(id);
  if (auth.kind === 'agent') return sid === auth.actor || sid.startsWith(auth.actor + '/');
  if (can(auth, 'editAnyActor')) return true;
  const self = auth.member || 'user';
  return sid === self || sid.startsWith(self + '/');
}

/** Lane scores (0.5.12): 500 items of a key, a score and a 200-character note fit well within this. */
export const MAX_ROI_REQUEST = 512 * 1024;

/** May this caller post lane scores? The owner, or an agent token whose actor BOARD_JOB_ACTORS names. */
export function mayPostRoi(auth, jobActors = []) {
  if (!auth) return false;
  if (auth.kind === 'agent') return trustedActor(auth.actor, jobActors);
  return auth.role === 'owner';
}

/** The role of a caller: the main token is the owner, an agent token is `agent`. */
export function withRole(auth) {
  if (!auth) return null;
  if (auth.role) return auth;
  if (auth.kind === 'agent') return { ...auth, role: 'agent' };
  return { ...auth, role: 'owner', member: OWNER_ID };
}

export const SESSION_COOKIE = 'alv_session';

export function parseCookies(header) {
  const out = {};
  for (const part of String(header || '').split(';')) {
    const i = part.indexOf('=');
    if (i < 1) continue;
    const k = part.slice(0, i).trim();
    if (!(k in out)) out[k] = part.slice(i + 1).trim();
  }
  return out;
}

export function sessionCookie(value, maxAgeS) {
  return `${SESSION_COOKIE}=${value}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${maxAgeS}`;
}

/**
 * Failed-attempt limiter, per client address: after `max` failures in `windowMs`, further failures
 * answer 429 instead of 401. A valid credential is never slowed down (nobody locks the owner out by
 * spamming wrong tokens from behind the same proxy); guessing a 32-byte token is hopeless anyway,
 * this only keeps the logs and the CPU quiet.
 */
export class Limiter {
  constructor({ max = 30, windowMs = 5 * 60 * 1000, now = () => Date.now() } = {}) {
    this.max = max;
    this.windowMs = windowMs;
    this.now = now;
    this.hits = new Map();
  }
  hit(key) {
    const t = this.now();
    let e = this.hits.get(key);
    if (!e || e.reset <= t) {
      e = { n: 0, reset: t + this.windowMs };
      this.hits.set(key, e);
    }
    e.n++;
    if (this.hits.size > 10000) for (const [k, v] of this.hits) if (v.reset <= t) this.hits.delete(k);
    return e.n > this.max;
  }
  blocked(key) {
    const e = this.hits.get(key);
    return !!e && e.reset > this.now() && e.n >= this.max;
  }
}

export function clientKey(req, trustProxy = false) {
  if (trustProxy) {
    const h = req.headers['cf-connecting-ip'] || String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
    if (h) return h.slice(0, 64);
  }
  return req.socket?.remoteAddress || '?';
}

/**
 * An avatar, as stored: its own sniffed type, never sniffed again by the browser, no script ever
 * (CSP sandbox), cached by etag (the page asks with `?v=<etag>`, so a new picture is a new URL).
 */
function sendAvatar(req, res, av, name = 'avatar') {
  if (!av) return send(res, 404, { error: `no ${name}` });
  const etag = `"${av.etag}"`;
  const headers = {
    'content-type': av.mime,
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
    'content-disposition': `inline; filename="${name}"`,
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'cache-control': 'private, max-age=86400',
    etag,
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, { ...headers, 'content-length': av.data.length });
  res.end(req.method === 'HEAD' ? undefined : av.data);
}

/**
 * Serve an attached file (0.5.18). Only INLINE_TYPES are shown in the browser; everything else, HTML and
 * SVG first, goes out as a download. Always nosniff and a sandbox CSP, so even a file the browser opens
 * can run nothing.
 */
function sendAttachment(req, res, file) {
  if (!file) return send(res, 404, { error: 'no file' });
  const inline = INLINE_TYPES.has(file.mime);
  const etag = `"${file.etag}"`;
  const headers = {
    'content-type': inline ? file.mime : 'application/octet-stream',
    'x-content-type-options': 'nosniff',
    'content-security-policy': "default-src 'none'; sandbox",
    'content-disposition': contentDisposition(inline ? 'inline' : 'attachment', file.name || (file.mime.startsWith('image/') ? 'picture' : 'file')),
    'cross-origin-resource-policy': 'same-origin',
    'referrer-policy': 'no-referrer',
    'cache-control': 'private, max-age=86400',
    etag,
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  res.writeHead(200, { ...headers, 'content-length': file.data.length });
  res.end(req.method === 'HEAD' ? undefined : file.data);
}

/**
 * The release notes the page shows ("What's new", 0.5.13), from server/changelog.json: releases newest
 * first, each { version, date, items }. Only well-formed entries are kept (an `x.y.z` version, 1 to 5
 * items of text); a missing or broken file gives an empty list and the page simply shows no note.
 */
export function cleanChangelog(raw) {
  const list = Array.isArray(raw?.releases) ? raw.releases : [];
  const out = [];
  for (const r of list) {
    if (!r || typeof r.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(r.version)) continue;
    const items = (Array.isArray(r.items) ? r.items : []).filter((x) => typeof x === 'string' && x.trim()).map((x) => x.trim().slice(0, 300)).slice(0, 5);
    if (!items.length) continue;
    out.push({ version: r.version, date: typeof r.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(r.date) ? r.date : null, items });
  }
  return out.sort((a, b) => compareVersions(b.version, a.version));
}
export function loadChangelog(path = join(HERE, 'changelog.json')) {
  try {
    return cleanChangelog(JSON.parse(readFileSync(path, 'utf8')));
  } catch {
    return [];
  }
}

/** What the page and the CLI need to know about the caller. */
function meOf(auth, accounts) {
  if (auth.kind === 'agent') return { id: auth.actor, kind: 'agent', role: 'agent', name: accounts.displayName(auth.actor) };
  const id = auth.member || OWNER_ID;
  return { id, kind: 'human', role: auth.role, name: accounts.displayName(id), via: auth.via || 'token', humans: accounts.activeHumans(), ...(auth.via === 'cookie' ? { csrf: auth.csrf } : {}) };
}

/**
 * Accounts routes: who am I, the page session, members, personal tokens, the audit log.
 * Returns true when it answered.
 */
async function accountRoutes(req, res, url, { store, accounts, auth, cutStreams }) {
  const path = url.pathname;
  const m = req.method;
  const by = auth.kind === 'agent' ? auth.actor : auth.member || OWNER_ID;
  const human = auth.kind !== 'agent';

  if (path === '/api/me' && m === 'GET') return send(res, 200, meOf(auth, accounts)), true;

  if (path === '/api/session' && m === 'POST') {
    // Trade a token for an httpOnly cookie, so the page never keeps a token in its storage.
    if (!human) return forbidden(res, 'open a page session', auth), true;
    if (auth.via !== 'bearer' && auth.via !== 'token') return send(res, 400, { error: 'send the token as a Bearer header' }), true;
    const s = accounts.issueToken(auth.member || OWNER_ID, { kind: 'session', ttlMs: SESSION_TTL_MS });
    res.setHeader('set-cookie', sessionCookie(s.token, Math.floor(SESSION_TTL_MS / 1000)));
    return send(res, 200, { ...meOf({ ...auth, via: 'cookie', csrf: s.csrf }, accounts) }), true;
  }
  if (path === '/api/logout' && m === 'POST') {
    if (auth.tokenKind === 'session') {
      accounts.revokeToken(auth.tokenId, by);
      cutStreams((a) => a.tokenId === auth.tokenId);
    }
    res.setHeader('set-cookie', sessionCookie('', 0));
    return send(res, 200, { ok: true }), true;
  }

  if (path === '/api/members' && m === 'GET') {
    if (!human) return forbidden(res, 'list members', auth), true;
    return send(res, 200, { members: accounts.listMembers({ withTokens: can(auth, 'manageMembers') }), roles: GRANTABLE_ROLES, me: meOf(auth, accounts) }), true;
  }
  const mm = path.match(/^\/api\/members\/([\w-]{1,64})$/);
  if (mm) {
    const id = mm[1];
    const target = accounts.getMember(id);
    if (!target || target.revoked_at) return send(res, 404, { error: 'member not found' }), true;
    if (m === 'PATCH' || m === 'POST') {
      if (!human) return forbidden(res, 'change members', auth), true;
      const body = await jsonBody(req);
      const self = id === (auth.member || OWNER_ID);
      if (body.role !== undefined) {
        if (!can(auth, 'manageMembers')) return forbidden(res, 'change roles', auth), true;
        if (target.role === 'owner') return forbidden(res, "change the owner's role", auth), true;
        accounts.setRole(id, String(body.role), by);
      }
      if (body.name !== undefined) {
        if (!self && !can(auth, 'manageMembers')) return forbidden(res, "rename someone else", auth), true;
        if (target.role === 'owner' && auth.role !== 'owner') return forbidden(res, 'rename the owner', auth), true;
        accounts.renameMember(id, body.name, by);
      }
      return send(res, 200, { member: accounts.listMembers({ withTokens: can(auth, 'manageMembers') }).find((x) => x.id === id) }), true;
    }
    if (m === 'DELETE') {
      if (!can(auth, 'manageMembers')) return forbidden(res, 'revoke members', auth), true;
      if (target.role === 'owner') return forbidden(res, 'revoke the owner', auth), true;
      accounts.revokeMember(id, by);
      cutStreams((a) => a.member === id);
      return send(res, 200, { ok: true }), true;
    }
    return send(res, 405, { error: 'method not allowed' }), true;
  }

  if (path === '/api/tokens') {
    if (!can(auth, 'ownTokens')) return forbidden(res, 'manage personal tokens', auth), true;
    const me = auth.member || OWNER_ID;
    if (m === 'GET') return send(res, 200, { tokens: accounts.listTokens(me).map((t) => ({ ...t, current: t.id === auth.tokenId })) }), true;
    if (m === 'POST') {
      const body = await jsonBody(req);
      if (accounts.listTokens(me).filter((t) => t.kind === 'api').length >= 20) return send(res, 409, { error: 'at most 20 personal tokens: revoke one first' }), true;
      const t = accounts.issueToken(me, { kind: 'api', label: body.label ?? null });
      return send(res, 201, { id: t.id, token: t.token, label: t.label, note: 'shown once: copy it now' }), true;
    }
    return send(res, 405, { error: 'method not allowed' }), true;
  }
  const tkm = path.match(/^\/api\/tokens\/(tk_[a-f0-9]{1,32})$/);
  if (tkm) {
    if (m !== 'DELETE') return send(res, 405, { error: 'method not allowed' }), true;
    if (!human) return forbidden(res, 'revoke tokens', auth), true;
    const t = accounts.getToken(tkm[1]);
    const mine = t && t.member_id === (auth.member || OWNER_ID);
    // Someone else's token: an admin may revoke it, except the owner's.
    const owners = t && t.member_id === OWNER_ID;
    if (!t || t.revoked_at || (!mine && !(can(auth, 'manageMembers') && (!owners || auth.role === 'owner')))) return send(res, 404, { error: 'token not found' }), true;
    accounts.revokeToken(t.id, by);
    cutStreams((a) => a.tokenId === t.id);
    if (t.id === auth.tokenId && auth.via === 'cookie') res.setHeader('set-cookie', sessionCookie('', 0));
    return send(res, 200, { ok: true }), true;
  }
  if (path === '/api/audit' && m === 'GET') {
    if (!can(auth, 'audit')) return forbidden(res, 'read the audit log', auth), true;
    return send(res, 200, { audit: accounts.listAudit(url.searchParams.get('limit')) }), true;
  }
  return false;
}

export const HEARTBEAT_MS = 15000;

/**
 * GET /api/stream: Server-Sent Events, one `change` event per committed change (ticket created or
 * updated, comment, dependency, reorder, session activity) with a minimal payload, a `:` heartbeat
 * every 15 s, and headers that keep proxies from buffering. The client reloads what it shows.
 */
function stream(req, res, store, heartbeatMs, streams, auth) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
    'x-content-type-options': 'nosniff',
  });
  res.flushHeaders?.();
  // 2 KB of comment first: some proxies hold the first bytes of a response until they have enough.
  res.write(`: ${' '.repeat(2048)}\nretry: 3000\n\nevent: hello\ndata: ${JSON.stringify({ version: store.version, at: Date.now(), server: VERSION })}\n\n`);
  const off = store.onChange((c) => res.write(`id: ${c.version}\nevent: change\ndata: ${JSON.stringify(c)}\n\n`));
  const beat = setInterval(() => res.write(`: hb ${Date.now()}\n\n`), heartbeatMs);
  const entry = { auth, res };
  streams?.add(entry);
  const stop = () => {
    clearInterval(beat);
    off();
    streams?.delete(entry);
  };
  req.on('close', stop);
  res.on('error', stop);
}

/**
 * 0.5.20: every view says when its data was last confirmed ("updated 2 min ago", exact time on hover) and
 * turns amber past this many seconds. The page refreshes at least once a minute, so twice that by default.
 */
export const STALE_AFTER_S = 120;
/** BOARD_STALE_AFTER_SECONDS: a whole number of seconds from 30 to 86400; anything else keeps the default. */
export function staleAfterSeconds(raw) {
  const n = Number(String(raw ?? '').trim());
  return Number.isInteger(n) && n >= 30 && n <= 86400 ? n : STALE_AFTER_S;
}

export function createApp({ token, agents = [], store, page, changelog = loadChangelog(), heartbeatMs = HEARTBEAT_MS, accounts = new Accounts(store), limiter = new Limiter(), trustProxy = false, extraRoutes = inviteRoutes(), ticketActions = null, settings = { missing: [] }, attachmentMax = ATTACHMENT_MAX_BYTES, staleAfter = STALE_AFTER_S, captureAssignee = 'claude', mcpHttp = true }) {
  const streams = new Set();
  /** 0.9.30: the page with the figure cards (lib/figures.mjs) in its slot; a page without the slot is served as it is. */
  const pageHtml = String(page).replace(FIGURES_SLOT, () => `/*FIGURES*/${figuresForPage()}`);
  /** End the live streams of whoever matches (a revoked member, a revoked session). */
  const cutStreams = (match) => {
    for (const s of [...streams]) {
      if (!match(s.auth)) continue;
      streams.delete(s);
      try {
        s.res.end();
      } catch {}
    }
  };

  /** Bearer first (main token, agent token, personal token); else the page's session cookie. */
  function resolveAuth(req) {
    const header = req.headers.authorization;
    if (header) {
      const legacy = authOf(header, { token, agents });
      if (legacy) return { ...withRole(legacy), via: 'token' };
      if (!header.startsWith('Bearer ')) return null;
      const l = accounts.lookup(header.slice(7).trim(), 'api') || accounts.lookup(header.slice(7).trim(), 'session');
      return l ? memberAuth(l, 'bearer') : null;
    }
    const c = parseCookies(req.headers.cookie)[SESSION_COOKIE];
    if (c) {
      const l = accounts.lookup(c, 'session');
      if (l) return memberAuth(l, 'cookie');
    }
    return null;
  }
  function memberAuth(l, via) {
    const owner = l.member === OWNER_ID;
    return { kind: owner ? 'user' : 'member', role: owner ? 'owner' : l.role, member: l.member, tokenId: l.tokenId, tokenKind: l.tokenKind, via, csrf: l.csrf };
  }

  const ctx = { store, accounts, limiter, cutStreams, send, jsonBody, forbidden, trustProxy, sessionCookie, actorOfAuth };

  return async (req, res) => {
    try {
      const url = new URL(req.url, 'http://local');
      const path = url.pathname;
      if (path === '/healthz') return send(res, 200, { ok: true });
      // Install-as-an-app files: public (no token), they hold only the logo and a name.
      if (pwaRoute(req, res, path)) return;
      if (path === '/' && req.method === 'GET') {
        // Not framed by another site: Members has buttons worth clickjacking (revoke, invite).
        res.setHeader('content-security-policy', "frame-ancestors 'self'");
        res.setHeader('x-frame-options', 'SAMEORIGIN');
        return send(res, 200, pageHtml, 'text/html; charset=utf-8');
      }
      if (!path.startsWith('/api/')) return send(res, 404, { error: 'not found' });
      const m = req.method;
      // Routes that run before authentication (accepting an invitation).
      if (extraRoutes?.public && (await extraRoutes.public(req, res, url, ctx))) return;
      const key = clientKey(req, trustProxy);
      const auth = resolveAuth(req);
      // Authentication (and CSRF below) is settled before any route reads a body.
      if (!auth) {
        const over = limiter.hit(key);
        return refuseUnread(req, res, over ? 429 : 401, { error: over ? 'too many failed attempts, wait a few minutes' : 'unauthorized' });
      }
      // The cookie rides along with any request the browser makes: a change needs the CSRF token
      // too, and a cross-site request is refused outright. Bearer requests are not exposed.
      if (auth.via === 'cookie' && m !== 'GET' && m !== 'HEAD') {
        const site = req.headers['sec-fetch-site'];
        if ((site && site !== 'same-origin') || !accounts.csrfOk(auth.csrf, req.headers['x-csrf-token'])) return refuseUnread(req, res, 403, { error: 'missing or bad CSRF token' });
      }
      const actorOf = (r, s) => actorOfAuth(r, s, auth, accounts);
      /** `?unread=1`: only the tickets with a reply the caller has not read. */
      // `me` is who "assignee:me" names in a search (0.10.0): the owner, or the invited member reading.
      const withUnread = (f) => ({ ...f, me: auth.kind === 'member' ? auth.member : 'user', ...(url.searchParams.get('unread') === '1' ? { unread: actorOf(req, store) } : {}) });
      const mustWrite = () => (can(auth, 'write') ? false : (forbidden(res, 'change the board', auth), true));
      if (path === MCP_PATH && mcpHttp) return await mcpRoute(req, res, { auth, store, send, jsonBody, maxBody: MAX_TICKET_REQUEST });
      if (extraRoutes?.private && (await extraRoutes.private(req, res, url, { ...ctx, auth, actorOf }))) return;
      if (ticketActions?.private && (await ticketActions.private(req, res, url, { ...ctx, auth, actorOf }))) return;
      if ((await accountRoutes(req, res, url, { ...ctx, auth, streams }))) return;

      if (path === '/api/event' && m === 'POST') {
        if (mustWrite()) return;
        let body;
        try {
          body = await jsonBody(req);
        } catch (e) {
          return send(res, e.status, { error: e.message });
        }
        const evt = sanitizeEvent(body);
        if (!evt) return send(res, 400, { error: 'invalid event' });
        // An invited member's session is never linked to a ticket: the board's comments stay off its turns.
        if (auth.kind === 'member') delete evt.identity.ticket;
        const rec = store.ingest(scopeEvent(evt, auth));
        // 0.9.38: the session belongs to whoever sent its first event; only that caller acknowledges or
        // receives its tags.
        const caller = auth.kind === 'agent' ? `agent:${auth.actor}` : auth.kind === 'member' ? `member:${auth.member}` : 'user';
        const own = store.claimSession(evt.identity.sessionId, caller) === caller;
        // `mentions_ack` (0.9.38 hooks): the tags the hook wrote into a turn. An array, even empty, also
        // says the hook acknowledges: a tag stays due until then.
        const acks = Array.isArray(body.mentions_ack) ? body.mentions_ack : null;
        if (acks && own) store.ackSessionMentions(evt.identity.sessionId, acks);
        // `mentions: true` (sent by the prompt hook from 0.9.0): the owner's comments that tag this session,
        // and (0.9.2) every new comment on the ticket the session was opened on, from any author.
        // Never to an invited member: the owner's words are not an instruction for someone else's Claude.
        const asked = body.mentions === true && auth.kind !== 'member' && own;
        const mentions = asked ? store.takeSessionMentions(evt.identity.sessionId, undefined, { ack: !!acks }) : undefined;
        const linked = asked ? store.takeLinkedComments(evt.identity.sessionId) : undefined;
        return send(res, 202, { ok: true, state: rec.state, server_version: VERSION, ...(mentions ? { mentions } : {}), ...(linked?.length ? { linked } : {}) });
      }
      if (path === '/api/version' && m === 'GET') return send(res, 200, { version: VERSION, settings, attachments: { max_bytes: attachmentMax }, freshness: { stale_after_s: staleAfter }, capture: { assignee: captureAssignee } });
      if (path === '/api/changelog' && m === 'GET') return send(res, 200, { version: VERSION, releases: changelog });
      if (path === '/api/import' && m === 'POST') {
        // An import replays a history with its own authors: only the main token may write one.
        if (!can(auth, 'import')) return forbidden(res, 'import a board', auth);
        const body = await jsonBody(req, MAX_IMPORT_BODY);
        const out = store.importTickets(body);
        if (out.imported || out.sessions) console.log(`alvearium: imported ${out.imported} ticket(s), ${out.sessions} session(s) from ${String(body.machine || 'a local board').slice(0, 80)}`);
        return send(res, 200, out);
      }
      if (path === '/api/board' && m === 'GET') return send(res, 200, store.legacyBoard());
      if (path === '/api/dismiss' && m === 'POST') {
        if (mustWrite()) return;
        const body = await jsonBody(req);
        return send(res, store.dismissSession(String(body?.sessionId ?? ''), undefined, actorOf(req, store)) ? 200 : 404, { ok: true });
      }
      if (path === '/api/tickets' && m === 'GET') return send(res, 200, store.listTickets(withUnread(parseFilters(url.searchParams))));
      if (path === '/api/stream' && m === 'GET') return stream(req, res, store, heartbeatMs, streams, auth);
      if (path === '/api/tickets/board' && m === 'GET') {
        const f = withUnread(parseFilters(url.searchParams));
        // 0.9.25: `limit` caps each column (Done keeps its 30 at most): the page's count line asks `limit=1` and got
        // every card of every column (700 KB) for five numbers. Without `limit`, the columns are as before.
        const cap = url.searchParams.get('limit') ? { perColumn: f.limit, doneShown: Math.min(f.limit, 30) } : {};
        return send(res, 200, store.ticketBoard(f, { me: auth.kind === 'member' ? auth.member : 'user', ...cap }));
      }
      if (path === '/api/roi') {
        // 0.5.12: lane scores (lib/roi.mjs). Anyone who reads the board reads them; only the owner, or an
        // agent named in BOARD_JOB_ACTORS, posts them (the same trust as the `blocks-job` label).
        if (m === 'GET') return send(res, 200, store.getRoi());
        if (m !== 'PUT') return send(res, 405, { error: 'method not allowed' });
        if (!mayPostRoi(auth, store.jobActors)) return forbidden(res, 'post lane scores', auth);
        return send(res, 200, store.setRoi(await jsonBody(req, MAX_ROI_REQUEST), { actor: actorOf(req, store) }));
      }
      if (path === '/api/tickets/next' && m === 'GET') {
        const f = { ...parseFilters(url.searchParams), me: auth.kind === 'member' ? auth.member : 'user' };
        if (!url.searchParams.get('limit')) f.limit = 50;
        return send(res, 200, store.nextTickets(f));
      }
      if (path === '/api/tickets' && m === 'POST') return mustWrite() || send(res, 201, store.createTicket(await jsonBody(req, MAX_TICKET_REQUEST), { actor: actorOf(req, store) }));
      if (path === '/api/actors' && m === 'GET') {
        // `complete`: the listing holds every actor of the board (it is capped on a busy one), so a
        // client may take an absence as proof (board_feedback checks its configured assignee with it).
        const actors = store.listActors();
        return send(res, 200, { actors, complete: actors.length >= store.countActors() });
      }
      const avm = path.match(/^\/api\/actors\/(.{1,200})\/avatar$/);
      if (avm) {
        let id;
        try {
          id = decodeURIComponent(avm[1]);
        } catch {
          return send(res, 400, { error: 'bad actor id' });
        }
        if (m === 'GET' || m === 'HEAD') return sendAvatar(req, res, store.getAvatar(id));
        if (m !== 'PUT' && m !== 'DELETE') return send(res, 405, { error: 'method not allowed' });
        if (!canEditActor(auth, id)) return forbidden(res, "change another actor's picture", auth);
        if (!store.getActor(id)) return send(res, 404, { error: 'actor not found' });
        if (m === 'DELETE') {
          store.deleteAvatar(id);
          return send(res, 200, { ok: true, avatar: null });
        }
        if (Number(req.headers['content-length']) > AVATAR_MAX_BYTES) {
          res.setHeader('connection', 'close');
          return send(res, 413, { error: `image too large (max ${AVATAR_MAX_BYTES / 1024} KiB)` });
        }
        let img;
        try {
          img = await readRaw(req, AVATAR_MAX_BYTES);
        } catch (e) {
          return send(res, e.status || 400, { error: e.status === 413 ? `image too large (max ${AVATAR_MAX_BYTES / 1024} KiB)` : 'bad body' });
        }
        const info = checkAvatar(img);
        const etag = store.setAvatar(id, { mime: info.mime, data: img }, actorOf(req, store));
        return send(res, 200, { ok: true, avatar: etag, mime: info.mime, width: info.width, height: info.height });
      }
      const am = path.match(/^\/api\/actors\/(.{1,200})$/);
      if (am && (m === 'PATCH' || m === 'POST')) {
        // Renaming is a user action; an agent may only rename itself or one of its sub-actors.
        let id;
        try {
          id = decodeURIComponent(am[1]);
        } catch {
          return send(res, 400, { error: 'bad actor id' });
        }
        if (!canEditActor(auth, id)) return forbidden(res, 'rename this actor', auth);
        const body = await jsonBody(req);
        if (accounts.getMember(id)) {
          // A person's name: the same checks as the Members page (unique, never "You").
          const out = accounts.renameMember(id, body?.name, auth.member || OWNER_ID);
          return send(res, 200, { actor: { ...store.getActor(id), name: out.name } });
        }
        const out = store.renameActor(id, body?.name ?? null, store.clock());
        return send(res, out ? 200 : 404, { actor: out });
      }
      if (path === '/api/facets' && m === 'GET') return send(res, 200, store.facets());
      // Only the owner tags sessions: anyone else gets an empty list, not the owner's recent sessions.
      if (path === '/api/sessions/taggable' && m === 'GET') return send(res, 200, { sessions: auth.kind === 'user' ? store.taggableSessions() : [] });
      if (path === '/api/sessions' && m === 'GET') {
        const lim = Math.min(Number(url.searchParams.get('limit')) || 100, 500);
        return send(res, 200, store.listSessions({ repo: url.searchParams.get('repo') || undefined, limit: lim }));
      }
      const sm = path.match(/^\/api\/sessions\/([\w.:-]{1,128})$/);
      if (sm && m === 'DELETE') {
        if (!can(auth, 'deleteSession')) return forbidden(res, 'delete a session', auth);
        const out = store.deleteSession(sm[1]);
        return send(res, out.session || out.tickets ? 200 : 404, out);
      }
      // 0.9.31: what became of each actor's closures, per week (lib/closures.mjs). Read only, anyone who reads the board.
      if (path === '/api/closures') {
        if (m !== 'GET') return send(res, 405, { error: 'method not allowed' });
        const now = store.clock();
        const weeks = Math.min(Math.max(Math.trunc(Number(url.searchParams.get('weeks'))) || 8, 1), 104);
        const out = closureRows(store.statusEvents(Date.parse(`${weekOf(now - (weeks - 1) * WEEK_MS)}T00:00:00Z`)), { now, weeks });
        return send(res, 200, { ...out, lines: out.rows.map(describeClosureRow), figure: CLOSURES_FIGURE });
      }
      // 0.5.15: replies this reader has not read yet, and "I opened it" (any reader, viewers too).
      if (path === '/api/unread' && m === 'GET') {
        const tickets = store.unreadReplies(actorOf(req, store));
        // 0.9.6: `open` leaves out closed tickets, a reply there asks nothing (the page shows this number).
        return send(res, 200, { count: tickets.length, open: tickets.filter((t) => t.status !== 'done' && t.status !== 'cancelled').length, tickets });
      }
      const seenM = path.match(/^\/api\/tickets\/([\w-]{1,64})\/seen$/);
      if (seenM) {
        if (m !== 'POST') return send(res, 405, { error: 'method not allowed' });
        return send(res, 200, store.markSeen(seenM[1], actorOf(req, store)));
      }
      const attm = path.match(/^\/api\/attachments\/(\d{1,12})$/);
      if (attm) {
        if (m !== 'GET' && m !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
        // Every reader sees every ticket, so a file in a ticket's history is theirs to read; a file still
        // waiting for its comment (or its ticket) is only its uploader's.
        const file = store.getAttachment(attm[1]);
        return sendAttachment(req, res, file && (file.claimed || file.by === actorOf(req, store)) ? file : null);
      }
      // 0.5.18: any file, ?name= its original name; /api/attachments without a ticket for the new ticket form.
      const upm = path === '/api/attachments' ? [path, null] : path.match(/^\/api\/tickets\/([\w-]{1,64})\/attachments$/);
      if (upm) {
        if (m !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (mustWrite()) return;
        const tooBig = `file too large (max ${humanSize(attachmentMax)})`;
        if (Number(req.headers['content-length']) > attachmentMax) {
          res.setHeader('connection', 'close');
          return send(res, 413, { error: tooBig });
        }
        let buf;
        try {
          buf = await readRaw(req, attachmentMax);
        } catch (e) {
          return send(res, e.status || 400, { error: e.status === 413 ? tooBig : 'bad body' });
        }
        const info = checkAttachment(buf, { name: url.searchParams.get('name') || '', maxBytes: attachmentMax });
        const out = store.addAttachment(upm[1], { mime: info.mime, data: buf, width: info.width, height: info.height, name: info.name }, actorOf(req, store));
        return send(res, 201, { ok: true, ...out });
      }
      // 0.6.0: a pull request moved (a webhook relay, a CI step): { pr: "owner/repo#n", state: merged | closed | open }.
      if (path === '/api/holds/pr') {
        if (m !== 'POST') return send(res, 405, { error: 'method not allowed' });
        if (mustWrite()) return;
        const body = await jsonBody(req);
        const pr = normalizePr(body.pr);
        if (!pr) return send(res, 400, { error: 'pr must read owner/repo#number' });
        return send(res, 200, store.signalPr(pr, String(body.state || 'merged')));
      }
      const tm = path.match(/^\/api\/tickets\/([\w-]{1,64})(\/comments|\/move|\/answer|\/hold|\/hold\/fire)?$/);
      if (tm) {
        const key = tm[1];
        if (m !== 'GET' && mustWrite()) return;
        if (tm[2] === '/move') {
          if (m !== 'POST') return send(res, 405, { error: 'method not allowed' });
          const body = await jsonBody(req);
          return send(res, 200, store.moveTicket(key, { after: body.after || null, before: body.before || null }, { actor: actorOf(req, store) }));
        }
        if (tm[2] === '/hold/fire') {
          // 0.8.0: the external state a hold waits for is seen: { proof }. The hold's next step runs at once.
          if (m !== 'POST') return send(res, 405, { error: 'method not allowed' });
          return send(res, 200, store.fireHoldExternal(key, await jsonBody(req), { actor: actorOf(req, store) }));
        }
        if (tm[2] === '/hold') {
          // 0.6.0: put on hold { condition, then?, note? }, or lift the hold by hand (DELETE).
          if (m === 'POST') return send(res, 200, store.hold(key, await jsonBody(req), { actor: actorOf(req, store) }));
          if (m === 'DELETE') return send(res, 200, store.unhold(key, { actor: actorOf(req, store) }));
          return send(res, 405, { error: 'method not allowed' });
        }
        if (tm[2] === '/answer') {
          if (m !== 'POST') return send(res, 405, { error: 'method not allowed' });
          return send(res, 200, store.answerTicket(key, await jsonBody(req), { actor: actorOf(req, store) }));
        }
        if (tm[2]) {
          if (m !== 'POST') return send(res, 405, { error: 'method not allowed' });
          const body = await jsonBody(req, MAX_TICKET_REQUEST);
          // 0.9.14: a replay of the same comment within a few seconds answers 200 with the same ticket, adds nothing.
          const out = store.comment(key, String(body.text ?? ''), { actor: actorOf(req, store), to: body.to, attachments: body.attachments });
          return send(res, out.duplicate ? 200 : 201, out);
        }
        if (m === 'GET') {
          const t = store.getTicket(key);
          return t ? send(res, 200, t) : send(res, 404, { error: 'ticket not found' });
        }
        if (m === 'POST' || m === 'PATCH') return send(res, 200, store.updateTicket(key, await jsonBody(req, MAX_TICKET_REQUEST), { actor: actorOf(req, store) }));
        return send(res, 405, { error: 'method not allowed' });
      }
      return send(res, 404, { error: 'not found' });
    } catch (e) {
      if (res.headersSent) return;
      if (e && e.status && e.status < 500) return send(res, e.status, { error: e.message });
      send(res, 500, { error: 'internal' });
    }
  };
}

if (isEntryPoint(import.meta.url)) {
  const token = readToken();
  if (token.length < 24) {
    console.error('alvearium: set SESSION_BOARD_TOKEN (or SESSION_BOARD_TOKEN_FILE), at least 24 characters.');
    process.exit(1);
  }
  const dataDir = process.env.SESSION_BOARD_DATA || join(process.cwd(), 'data');
  let agents;
  try {
    agents = readAgentTokens(process.env, dataDir);
  } catch (e) {
    console.error(`alvearium: ${e.message}`);
    process.exit(1);
  }
  if (agents.some((a) => a.token === token)) {
    console.error('alvearium: an agent token must differ from SESSION_BOARD_TOKEN.');
    process.exit(1);
  }
  if (agents.length) console.log(`alvearium: ${agents.length} agent token(s): ${agents.map((a) => a.actor).join(', ')}`);
  let actions;
  try {
    actions = loadActions(process.env);
  } catch (e) {
    console.error(`alvearium: ${e.message}`);
    process.exit(1);
  }
  if (actions.length) console.log(`alvearium: ${actions.length} ticket action(s): ${actions.map((a) => a.id).join(', ')}`);
  const store = await openStore(join(dataDir, 'board.db'), { keyPrefix: process.env.BOARD_KEY_PREFIX, jobActors: String(process.env.BOARD_JOB_ACTORS || '').split(',').map((x) => x.trim()).filter(Boolean), defaultRouter: process.env.BOARD_DEFAULT_ROUTER, projectLabel: process.env.BOARD_PROJECT_LABEL, holdMaxBounces: process.env.BOARD_HOLD_MAX_BOUNCES });
  if (store.defaultRouter) console.log(`alvearium: a comment of yours with no @mention hands the ticket to ${store.defaultRouter}`);
  console.log(`alvearium: ticket keys ${store.prefix}-n (any prefix resolves: SB-12 and ALV-12 are the same ticket)`);
  const migrated = store.migrateBoardJson(join(dataDir, 'board.json'));
  if (migrated) console.log(`alvearium: imported ${migrated} session(s) from board.json (kept as board.json.migrated)`);
  const page = readFileSync(join(HERE, 'page.html'), 'utf8');
  const settings = settingsReport(loadManifest(HERE));
  for (const l of warnLines(settings)) console.warn(l);
  const server = createServer(createApp({ token, agents, store, page, settings, trustProxy: process.env.SESSION_BOARD_TRUST_PROXY === '1', ticketActions: actionRoutes({ actions }), attachmentMax: attachmentMaxBytes(process.env.BOARD_ATTACHMENT_MAX_MB), staleAfter: staleAfterSeconds(process.env.BOARD_STALE_AFTER_SECONDS), captureAssignee: String(process.env.BOARD_CAPTURE_ASSIGNEE || '').trim() || 'claude', mcpHttp: process.env.BOARD_MCP_HTTP !== '0' }));
  const port = Number(process.env.PORT || 8793);
  server.listen(port, process.env.HOST || '0.0.0.0', () => console.log(`alvearium listening on :${port}`));
  const stop = () => {
    store.close();
    process.exit(0);
  };
  // 0.6.0: the clock of holds (a time reached) and the poll of the pull requests they wait on.
  const holdClock = startHoldClock(store, { pollSeconds: process.env.BOARD_HOLD_POLL_SECONDS, githubToken: process.env.BOARD_GITHUB_TOKEN, prRelay: process.env.BOARD_PR_RELAY, log: (l) => console.log(`alvearium: ${l}`) });
  process.on('exit', () => holdClock.stop());
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}
