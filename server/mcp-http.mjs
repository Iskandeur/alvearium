// The ticket tools over HTTP (MCP "Streamable HTTP" transport), on the server that is already running:
// `POST /api/mcp`. Same tools and same answers as the stdio program (mcp/server.mjs), without one more
// process per session.
//
// No right is added: each tool call is sent back to this server's own API with the caller's own
// `Authorization` header, so every rule of the API (roles, agent tokens, limits) applies as it is.
// Stateless: no MCP session id, no server-to-client stream (GET answers 405, which the spec allows).
//
// Optional headers, all plain text, that say what the stdio program read from its environment:
//   x-session-board-actor        who acts (default: the agent of the token, else `claude`)
//   x-session-board-actor-name   its display name (URI-encoded)
//   x-session-board-thread       the thread of the session (SESSION_BOARD_THREAD)
//   x-session-board-session      the session id, when the client knows it
//   x-session-board-repo         owner/name, for clients with no hooks
//   x-session-board-machine      machine label
import { handleMessage } from '../mcp/server.mjs';
import { normalizeActorId, normalizeThread, repoFromRemote } from '../lib/core.mjs';
import { HttpBackend } from '../lib/runtime.mjs';

export const MCP_PATH = '/api/mcp';
/** Messages accepted in one JSON-RPC batch. */
export const MAX_BATCH = 20;
/** Without a thread, a session is recognised by its actor only when it is the only one seen lately. */
const SESSION_WINDOW_MS = 24 * 3600 * 1000;

const text = (req, name, max = 200) => String(req.headers[name] ?? '').trim().slice(0, max);

/** The actor written on tickets: never the human, whose own words come from the page or the CLI. */
export function mcpActor(req, auth) {
  const asked = normalizeActorId(text(req, 'x-session-board-actor'));
  if (auth.kind === 'agent') return asked && (asked === auth.actor || asked.startsWith(auth.actor + '/')) ? asked : auth.actor;
  return asked && asked !== 'user' && asked !== 'hook' && asked !== auth.member ? asked : 'claude';
}

/** Session, repository and machine of the caller: its headers, else what its hooks told the board. */
export function mcpContext(req, auth, store, now = Date.now()) {
  const actor = mcpActor(req, auth);
  const sid = text(req, 'x-session-board-session', 128);
  const caller = auth.kind === 'agent' ? `agent:${auth.actor}` : auth.kind === 'member' ? `member:${auth.member}` : 'user';
  const row = store.sessionOfCaller({ caller, id: /^[\w.:-]{1,128}$/.test(sid) ? sid : null, thread: normalizeThread(text(req, 'x-session-board-thread')), actor, since: now - SESSION_WINDOW_MS });
  const repo = text(req, 'x-session-board-repo');
  return {
    actor,
    session_id: row?.id ?? null,
    repo: (repo && (/^[\w.-]+\/[\w.-]+$/.test(repo) ? repo : repoFromRemote(repo))) || row?.repo || null,
    branch: row?.branch ?? null,
    cwd: row?.cwd ?? null,
    machine: text(req, 'x-session-board-machine', 60) || row?.machine || 'mcp-http',
    origin: row?.origin ?? 'terminal',
  };
}

/** This server, as seen from itself: the address the request came in on. */
function selfUrl(req) {
  const a = String(req.socket.localAddress || '127.0.0.1').replace(/^::ffff:/, '');
  return `http://${a.includes(':') ? `[${a}]` : a}:${req.socket.localPort}`;
}

/** Answer one request on MCP_PATH, already authenticated. */
export async function mcpRoute(req, res, { auth, store, send, jsonBody, maxBody }) {
  // A page session (cookie) has no business here, and refusing it leaves nothing to forge from another site.
  if (auth.via === 'cookie') return send(res, 403, { error: 'the MCP entry takes a Bearer token, not the page session' });
  if (req.method !== 'POST') {
    res.setHeader('allow', 'POST');
    return send(res, 405, { error: 'POST only: this MCP entry keeps no stream open' });
  }
  let body;
  try {
    body = await jsonBody(req, maxBody);
  } catch (e) {
    return send(res, e.status || 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: e.message } });
  }
  const batch = Array.isArray(body) ? body : [body];
  if (!batch.length || batch.length > MAX_BATCH) return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32600, message: `a batch holds 1 to ${MAX_BATCH} messages` } });
  let context;
  let backend;
  const deps = {
    context: () => (context ??= mcpContext(req, auth, store)),
    backend: async () => {
      if (backend) return backend;
      let name = '';
      try {
        name = decodeURIComponent(text(req, 'x-session-board-actor-name'));
      } catch {}
      const token = String(req.headers.authorization).slice(7).trim();
      return (backend = new HttpBackend({ url: selfUrl(req), token, env: {} }, { actor: deps.context().actor, actorName: name, fetchImpl: fetch }));
    },
  };
  const out = [];
  for (const m of batch) {
    const r = await handleMessage(m, deps);
    if (r) out.push(r);
  }
  if (!out.length) {
    res.writeHead(202, { 'cache-control': 'no-store' });
    return res.end();
  }
  return send(res, 200, Array.isArray(body) ? out : out[0]);
}
