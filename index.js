/**
 * MaiBot bridge — DSH host side.
 *
 * Responsibilities:
 *  - persist a small bridge state file inside the DSH profile;
 *  - expose same-origin HTTP routes used by the settings page and the chat dialog;
 *  - talk to the MaiBot plugin's HTTP bridge (default 127.0.0.1:8799);
 *  - store the synchronized MaiBot persona / learnings / long-term memory as a
 *    compact context capsule and inject it only into the conversation the user
 *    explicitly selected (never into other conversations);
 *  - keep a per-conversation rolling digest of the DSH <-> MaiBot dialog so long
 *    chats stay small and conversations never leak into each other.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const VERSION = '0.3.0'
const PREFIX = '/maibot-bridge/api'
const MAX_HISTORY = 200
const KEEP_RECENT = 12
const AUTO_COMPRESS_AT = 30
const DIGEST_LIMIT = 3600
const CAPSULE_LIMIT = 6000

const DEFAULTS = {
  port: 8799,
  token: '',
  onebotUrl: 'http://127.0.0.1:3000',
  onebotToken: '',
  enabled: false,
  targetSessionId: '',
  nickname: '',
  lastTestAt: 0,
  lastSyncAt: 0,
  sessions: {},
}

function profileDir() {
  return process.env.DSH_PROFILE_DIR
    || path.join(process.env.DSH_HOME || path.join(os.homedir(), '.dsh'), 'profiles', 'web')
}

function dataDir() {
  return path.join(profileDir(), 'maibot-bridge')
}

function statePath() {
  return path.join(dataDir(), 'state.json')
}

function normalizeSession(raw) {
  const history = Array.isArray(raw?.history)
    ? raw.history
      .filter((item) => item && typeof item === 'object' && typeof item.text === 'string')
      .map((item) => ({
        role: item.role === 'user' ? 'user' : 'bot',
        text: cleanText(item.text, 4000),
        at: typeof item.at === 'string' ? item.at : new Date().toISOString(),
      }))
      .slice(-MAX_HISTORY)
    : []
  return {
    history,
    digest: typeof raw?.digest === 'string' ? raw.digest : '',
  }
}

function readState() {
  try {
    const raw = JSON.parse(fs.readFileSync(statePath(), 'utf8'))
    const state = { ...DEFAULTS, ...raw }
    state.port = clampPort(state.port, 8799)
    state.token = typeof state.token === 'string' ? state.token : ''
    state.onebotUrl = typeof state.onebotUrl === 'string' && state.onebotUrl.trim()
      ? state.onebotUrl.trim()
      : DEFAULTS.onebotUrl
    state.onebotToken = typeof state.onebotToken === 'string' ? state.onebotToken : ''
    state.enabled = Boolean(state.enabled)
    state.targetSessionId = typeof state.targetSessionId === 'string' ? state.targetSessionId : ''
    state.nickname = typeof state.nickname === 'string' ? state.nickname : ''
    state.sessions = {}
    if (raw.sessions && typeof raw.sessions === 'object') {
      for (const [sid, session] of Object.entries(raw.sessions)) {
        const key = cleanSessionId(sid)
        if (key) state.sessions[key] = normalizeSession(session)
      }
    }
    // 旧版本把对话摘要/历史存在顶层，并且全局注入所有会话。
    // 迁移时只保留为 legacy 备份，绝不再注入任何会话。
    const legacy = {}
    if (typeof raw.digest === 'string' && raw.digest) legacy.digest = raw.digest
    if (Array.isArray(raw.history) && raw.history.length) legacy.history = raw.history
    if (Object.keys(legacy).length) state.legacy = { ...(raw.legacy || {}), ...legacy }
    delete state.applyAll
    delete state.history
    delete state.digest
    delete state.memoryHash
    return state
  } catch {
    return { ...structuredClone(DEFAULTS) }
  }
}

function writeState(state) {
  fs.mkdirSync(dataDir(), { recursive: true })
  const tmp = `${statePath()}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8')
  fs.renameSync(tmp, statePath())
}

function clampPort(value, fallback = 8799) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 && n < 65536 ? n : fallback
}

function json(res, code, body) {
  res.statusCode = code
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.end(JSON.stringify(body))
}

function readBody(req, limit = 1 << 20) {
  return new Promise((resolve, reject) => {
    let buf = ''
    req.on('data', (chunk) => {
      buf += chunk
      if (buf.length > limit) {
        reject(new Error('request body too large'))
        req.destroy()
      }
    })
    req.on('end', () => resolve(buf))
    req.on('error', reject)
  })
}

function isTrusted(req) {
  const addr = req.socket?.remoteAddress || ''
  const bare = addr.replace(/^::ffff:/, '')
  return bare === '127.0.0.1' || bare === '::1'
}

async function readJson(req) {
  const raw = await readBody(req)
  if (!raw) return {}
  return JSON.parse(raw)
}

function cleanText(value, max = 2000) {
  return String(value ?? '').replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n').trim().slice(0, max)
}

function compactLine(value, max = 180) {
  return cleanText(value, max).replace(/\s+/g, ' ')
}

function cleanSessionId(value) {
  return typeof value === 'string' ? value.trim().slice(0, 200) : ''
}

function getSession(state, sid) {
  const key = cleanSessionId(sid)
  if (!key) return null
  if (!state.sessions[key] || typeof state.sessions[key] !== 'object') {
    state.sessions[key] = { history: [], digest: '' }
  }
  const session = state.sessions[key]
  if (!Array.isArray(session.history)) session.history = []
  if (typeof session.digest !== 'string') session.digest = ''
  return session
}

function normalizeMemory(profile) {
  if (!profile || typeof profile !== 'object') throw new Error('MaiBot profile response is invalid')
  const strings = (value, max = 80) => Array.isArray(value)
    ? value.map((x) => compactLine(x, 400)).filter(Boolean).slice(0, max)
    : []
  return {
    fetchedAt: new Date().toISOString(),
    nickname: compactLine(profile.nickname, 120) || 'MaiBot',
    userName: compactLine(profile.user_name, 120) || '',
    personality: cleanText(profile.personality, 4000),
    learnings: strings(profile.learnings),
    longTerm: strings(profile.long_term || profile.longTerm),
    stats: profile.stats && typeof profile.stats === 'object' ? profile.stats : {},
  }
}

/** Build the compressed memory capsule injected into DSH prompts. */
function buildCapsule(memory, digest = '') {
  if (!memory) return ''
  const sections = []
  sections.push('# MaiBot 人格与共享记忆')
  sections.push(`MaiBot 名字：${memory.nickname}${memory.userName ? `；主人称呼：${memory.userName}` : ''}`)
  if (memory.personality) {
    sections.push('', '## 人格', memory.personality)
  }
  if (memory.learnings?.length) {
    sections.push('', '## 从 MaiBot 学习到的内容', memory.learnings.map((x) => `- ${x}`).join('\n'))
  }
  if (memory.longTerm?.length) {
    sections.push('', '## MaiBot 长期记忆', memory.longTerm.map((x) => `- ${x}`).join('\n'))
  }
  if (digest) {
    sections.push('', '## 与 MaiBot 的对话滚动摘要', digest)
  }
  sections.push('', '以上内容从 MaiBot 同步，仅作背景参考；若与当前用户指示冲突，以当前指示为准。')
  const text = sections.join('\n').trim()
  return text.length > CAPSULE_LIMIT ? `${text.slice(0, CAPSULE_LIMIT)}\n…（已压缩）` : text
}

/** Deterministic rolling digest for one conversation: no extra LLM call. */
function compressSession(session, nickname, force = false) {
  const threshold = force ? KEEP_RECENT : AUTO_COMPRESS_AT
  if (session.history.length <= threshold) return 0
  const before = session.history.length
  const keep = session.history.slice(-KEEP_RECENT)
  const old = session.history.slice(0, -KEEP_RECENT)
  const lines = []
  const seen = new Set()
  for (const message of old) {
    const speaker = message.role === 'user' ? '用户' : (nickname || 'MaiBot')
    const body = compactLine(message.text, 220)
    if (!body) continue
    const line = `- ${speaker}：${body}`
    if (seen.has(line)) continue
    seen.add(line)
    lines.push(line)
  }
  let block = lines.join('\n')
  if (block.length > 2600) block = block.slice(-2600)
  const merged = [session.digest, block].filter(Boolean).join('\n')
  session.digest = merged.length > DIGEST_LIMIT ? merged.slice(-DIGEST_LIMIT) : merged
  session.history = keep
  return before - keep.length
}

function pushHistory(session, nickname, role, text) {
  session.history.push({ role, text: cleanText(text, 4000), at: new Date().toISOString() })
  if (session.history.length > MAX_HISTORY) {
    session.history = session.history.slice(-MAX_HISTORY)
  }
  compressSession(session, nickname, false)
}

/**
 * 清理旧版本遗留的宿主级注册：路由和系统提示上下文。旧版用
 * ctx.on('dispose')（cordis 没有该事件）做清理，插件重载后残留下来。
 * 只删除本插件自己的名字/路径，不碰其它插件。
 */
function purgeStale(webServer, systemPrompt, log) {
  try {
    const exact = webServer?.exact
    if (exact && typeof exact.delete === 'function' && typeof exact.keys === 'function') {
      for (const key of [...exact.keys()]) {
        if (typeof key === 'string' && (key === PREFIX || key.startsWith(`${PREFIX}/`))) exact.delete(key)
      }
    }
  } catch (error) {
    log('stale route purge failed', String(error?.message ?? error))
  }

  try {
    const layers = systemPrompt?.layers
    const cleanLayer = (layer) => {
      const data = layer?.contexts?.data
      if (data && typeof data.delete === 'function') data.delete('maibot-bridge')
      const variables = layer?.variables?.data
      if (variables && typeof variables.delete === 'function') variables.delete('maibot-bridge')
    }
    cleanLayer(layers?.global)
    if (layers?.scoped && typeof layers.scoped.values === 'function') {
      for (const layer of layers.scoped.values()) cleanLayer(layer)
    }
  } catch (error) {
    log('stale prompt purge failed', String(error?.message ?? error))
  }
}

export function apply(ctx) {
  const webServer = ctx.get?.('webServer') || ctx.webServer
  const systemPrompt = ctx.get?.('systemPrompt') || ctx.systemPrompt
  const log = (...args) => {
    try { ctx.logger?.info?.('[maibot-bridge]', ...args) } catch { /* noop */ }
  }

  // 旧版本用 ctx.on('dispose') 清理（cordis 没有这个事件），插件卸载/重载失败后
  // 会把路由、系统提示上下文留在宿主里。这里在重新注册前清掉本插件自己的残留。
  purgeStale(webServer, systemPrompt, log)

  let state = readState()
  let memory = null
  let connected = null
  const disposers = []
  const cleanup = () => {
    for (const dispose of disposers.splice(0)) {
      try { dispose() } catch { /* noop */ }
    }
  }
  if (typeof ctx.effect === 'function') ctx.effect(() => cleanup, 'maibot-bridge cleanup')
  else ctx.on?.('dispose', cleanup)

  const memoryPath = () => path.join(dataDir(), 'memory.json')
  const memoryMdPath = () => path.join(dataDir(), 'memory.md')

  function loadMemory() {
    try { memory = JSON.parse(fs.readFileSync(memoryPath(), 'utf8')) } catch { memory = null }
  }

  function saveMemory(next) {
    memory = next
    fs.mkdirSync(dataDir(), { recursive: true })
    fs.writeFileSync(memoryPath(), JSON.stringify(memory, null, 2), 'utf8')
    fs.writeFileSync(memoryMdPath(), buildCapsule(memory), 'utf8')
  }

  function displayNickname() {
    return state.nickname || memory?.nickname || 'MaiBot'
  }

  function historyPayload(sid) {
    const key = cleanSessionId(sid)
    const session = key ? state.sessions[key] : null
    return {
      sessionId: key,
      messages: session?.history || [],
      digest: session?.digest || '',
      nickname: displayNickname(),
    }
  }

  function sessionMeta(sid) {
    const key = cleanSessionId(sid)
    const session = key ? state.sessions[key] : null
    return {
      sessionId: key,
      historyLength: session?.history?.length || 0,
      digestLength: session?.digest?.length || 0,
    }
  }

  function resolveSessionId(req, body = {}) {
    let sid = cleanSessionId(body.sessionId)
    if (!sid) {
      try {
        const params = new URL(req.url || '/', 'http://127.0.0.1').searchParams
        sid = cleanSessionId(params.get('sid') || params.get('sessionId') || '')
      } catch { /* noop */ }
    }
    return sid
  }

  function publicConfig() {
    return {
      port: state.port,
      token: state.token,
      onebotUrl: state.onebotUrl,
      onebotToken: state.onebotToken,
      enabled: state.enabled,
      targetSessionId: state.targetSessionId,
      nickname: displayNickname(),
    }
  }

  function saveConfigPatch(patch) {
    const next = { ...state }
    if (patch.port !== undefined) next.port = clampPort(patch.port, state.port)
    if (patch.token !== undefined) next.token = String(patch.token ?? '')
    if (patch.onebotUrl !== undefined && typeof patch.onebotUrl === 'string') {
      next.onebotUrl = patch.onebotUrl.trim() || DEFAULTS.onebotUrl
    }
    if (patch.onebotToken !== undefined) next.onebotToken = String(patch.onebotToken ?? '')
    if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled)
    if (patch.targetSessionId !== undefined) next.targetSessionId = cleanSessionId(String(patch.targetSessionId ?? ''))
    if (patch.nickname !== undefined && typeof patch.nickname === 'string') next.nickname = patch.nickname.slice(0, 120)
    state = next
    writeState(state)
  }

  function authHeaders() {
    const headers = { accept: 'application/json' }
    if (state.token) headers['X-Maibot-Bridge-Token'] = state.token
    return headers
  }

  async function fetchMaiBot(pathname, options = {}, timeoutMs = 120_000) {
    const url = `http://127.0.0.1:${state.port}${pathname}`
    const response = await fetch(url, {
      ...options,
      headers: { ...authHeaders(), ...(options.headers || {}) },
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = await response.text()
    let payload = null
    try { payload = JSON.parse(text) } catch { payload = null }
    if (!response.ok || !payload || payload.ok === false) {
      const message = payload?.error || `HTTP ${response.status}: ${text.slice(0, 200)}`
      throw new Error(message)
    }
    return payload
  }

  async function onebotRequest(endpoint, payload, timeoutMs = 15_000) {
    const base = String(state.onebotUrl || DEFAULTS.onebotUrl).replace(/\/+$/, '')
    const headers = { 'content-type': 'application/json', accept: 'application/json' }
    if (state.onebotToken) headers.authorization = `Bearer ${state.onebotToken}`
    const response = await fetch(`${base}/${endpoint}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(timeoutMs),
    })
    const text = await response.text()
    let data = null
    try { data = JSON.parse(text) } catch { data = null }
    if (!response.ok || !data || data.status !== 'ok' || data.retcode !== 0) {
      const detail = data?.message || data?.wording || text
      throw new Error(`OneBot ${endpoint} 失败：HTTP ${response.status} ${String(detail).slice(0, 200)}`)
    }
    return data
  }

  function qqId(value) {
    const raw = String(value ?? '').trim()
    if (!raw) return ''
    return /^\d+$/.test(raw) ? Number(raw) : raw
  }

  /** Send a QQ text message directly through the local SnowLuma OneBot HTTP API. */
  async function sendQQMessage({ userId, groupId, message }) {
    const text = cleanText(message, 4000)
    if (!text) throw new Error('消息不能为空')
    const uid = qqId(userId)
    const gid = qqId(groupId)
    if (uid && gid) throw new Error('user_id 与 group_id 只能填一个')
    if (!uid && !gid) throw new Error('需要 user_id（私聊）或 group_id（群聊）')
    const kind = gid ? 'group' : 'private'
    const payload = gid
      ? { group_id: gid, message: [{ type: 'text', data: { text } }] }
      : { user_id: uid, message: [{ type: 'text', data: { text } }] }
    const data = await onebotRequest(gid ? 'send_group_msg' : 'send_private_msg', payload)
    return {
      ok: true,
      kind,
      target: String(gid || uid),
      message_id: String(data.data?.message_id ?? ''),
    }
  }

  /** Send a QQ text message through MaiBot's own session and outbound pipeline. */
  async function sendMessageThroughMaiBot({ userId, groupId, message }) {
    const text = cleanText(message, 2000)
    if (!text) throw new Error('消息不能为空')
    const uid = String(userId ?? '').trim()
    const gid = String(groupId ?? '').trim()
    if (uid && gid) throw new Error('user_id 与 group_id 只能填一个')
    if (!uid && !gid) throw new Error('需要 user_id（私聊）或 group_id（群聊）')
    const target = gid || uid
    if (!/^\d+$/.test(target)) throw new Error('user_id/group_id 必须是数字')
    const payload = await fetchMaiBot('/maibot-bridge/send', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(gid ? { group_id: gid, message: text } : { user_id: uid, message: text }),
    }, 30_000)
    return {
      ok: true,
      kind: gid ? 'group' : 'private',
      target,
      message_id: String(payload.message_id ?? ''),
      stream_id: String(payload.stream_id ?? ''),
    }
  }

  async function testMaiBot() {
    const started = Date.now()
    const payload = await fetchMaiBot('/maibot-bridge/ping', {}, 5000)
    const latencyMs = Date.now() - started
    connected = true
    if (payload.nickname) saveConfigPatch({ nickname: payload.nickname })
    state.lastTestAt = Date.now()
    writeState(state)
    return {
      ok: true,
      app: payload.app || 'maibot',
      nickname: payload.nickname || '',
      version: payload.version || '',
      latencyMs,
    }
  }

  async function syncFromMaiBot() {
    const payload = await fetchMaiBot('/maibot-bridge/profile', {}, 20_000)
    const next = normalizeMemory(payload)
    saveMemory(next)
    state.lastSyncAt = Date.now()
    state.nickname = next.nickname
    writeState(state)
    return next
  }

  // 只在用户明确选中的那一个会话里注入；其他会话（包括本会话）完全不注入。
  if (systemPrompt) {
    try {
      const provider = (asm) => {
        if (!state.enabled || !memory) return ''
        const sid = asm?.session?.id
        if (!sid || sid !== state.targetSessionId) return ''
        const session = state.sessions[sid]
        return buildCapsule(memory, session?.digest || '')
      }
      if (typeof systemPrompt.context === 'function') {
        const off = systemPrompt.context({
          name: 'maibot-bridge',
          order: 230,
          text: provider,
          interpolate: false,
        })
        if (typeof off === 'function') disposers.push(off)
      } else if (typeof systemPrompt.section === 'function') {
        const off = systemPrompt.section({
          name: 'maibot-bridge',
          order: 20300,
          text: (asm) => provider(asm),
          interpolate: false,
        })
        if (typeof off === 'function') disposers.push(off)
      }
    } catch (error) {
      log('prompt injection failed', String(error?.message ?? error))
    }
  }

  if (webServer && typeof webServer.register === 'function') {
    const route = (pathname, handler) => {
      const off = webServer.register({
        kind: 'exact',
        path: pathname,
        auth: 'anonymous',
        handler: async (req, res) => {
          if (!isTrusted(req)) {
            json(res, 403, { ok: false, error: 'untrusted request origin' })
            return
          }
          try {
            await handler(req, res)
          } catch (error) {
            log(pathname, String(error?.stack || error?.message || error))
            if (!res.headersSent) json(res, 500, { ok: false, error: String(error?.message ?? error) })
          }
        },
      })
      if (typeof off === 'function') disposers.push(off)
    }

    // 再次兜底：如果别的残留实例在 purge 之后才注册，覆盖前删掉同路径旧路由。
    for (const pathname of [
      `${PREFIX}/ping`, `${PREFIX}/config`, `${PREFIX}/test`, `${PREFIX}/sync`,
      `${PREFIX}/memory`, `${PREFIX}/history`, `${PREFIX}/compress`, `${PREFIX}/chat`,
      `${PREFIX}/qq/send`, `${PREFIX}/maibot/send`,
    ]) {
      try { webServer.exact?.delete?.(pathname) } catch { /* noop */ }
    }

    route(`${PREFIX}/ping`, async (req, res) => {
      if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'GET only' })
      json(res, 200, {
        ok: true,
        app: 'dsh',
        version: VERSION,
        enabled: state.enabled,
        nickname: displayNickname(),
      })
    })

    route(`${PREFIX}/config`, async (req, res) => {
      if (req.method === 'GET') {
        const sid = resolveSessionId(req)
        return json(res, 200, {
          ok: true,
          config: publicConfig(),
          connected,
          memory: memory ? {
            nickname: memory.nickname,
            userName: memory.userName,
            personalityLength: memory.personality?.length || 0,
            counts: {
              learnings: memory.learnings?.length || 0,
              longTerm: memory.longTerm?.length || 0,
            },
            fetchedAt: memory.fetchedAt,
          } : null,
          ...sessionMeta(sid),
          lastTestAt: state.lastTestAt,
          lastSyncAt: state.lastSyncAt,
        })
      }
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'GET or POST only' })
      const body = await readJson(req)
      saveConfigPatch(body)
      let syncError = null
      if (state.enabled && body.sync === true) {
        try { await syncFromMaiBot() } catch (error) { syncError = String(error?.message ?? error) }
      }
      const sid = resolveSessionId(req, body)
      json(res, 200, { ok: true, config: publicConfig(), memory: memory ? {
        nickname: memory.nickname,
        userName: memory.userName,
        personalityLength: memory.personality?.length || 0,
        counts: {
          learnings: memory.learnings?.length || 0,
          longTerm: memory.longTerm?.length || 0,
        },
      } : null, ...sessionMeta(sid), syncError })
    })

    route(`${PREFIX}/test`, async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
      const body = await readJson(req)
      if (body.port !== undefined) saveConfigPatch({ port: body.port })
      if (body.token !== undefined) saveConfigPatch({ token: body.token })
      const result = await testMaiBot()
      json(res, 200, result)
    })

    route(`${PREFIX}/sync`, async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
      const next = await syncFromMaiBot()
      json(res, 200, {
        ok: true,
        profile: {
          nickname: next.nickname,
          userName: next.userName,
          personalityLength: next.personality.length,
          learnings: next.learnings.length,
          longTerm: next.longTerm.length,
        },
        config: publicConfig(),
      })
    })

    route(`${PREFIX}/memory`, async (req, res) => {
      if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'GET only' })
      const sid = resolveSessionId(req)
      const session = sid ? state.sessions[sid] : null
      json(res, 200, { ok: true, capsule: buildCapsule(memory, session?.digest || ''), memory })
    })

    route(`${PREFIX}/history`, async (req, res) => {
      if (req.method !== 'GET') return json(res, 405, { ok: false, error: 'GET only' })
      const sid = resolveSessionId(req)
      json(res, 200, { ok: true, ...historyPayload(sid) })
    })

    route(`${PREFIX}/compress`, async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
      const body = await readJson(req)
      const sid = resolveSessionId(req, body)
      if (!sid) return json(res, 400, { ok: false, error: '缺少会话标识 sessionId' })
      const session = getSession(state, sid)
      const compressed = compressSession(session, displayNickname(), true)
      if (compressed > 0) writeState(state)
      json(res, 200, { ok: true, compressed, history: historyPayload(sid) })
    })

    route(`${PREFIX}/chat`, async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
      const body = await readJson(req)
      const text = cleanText(body.text, 2000)
      if (!text) return json(res, 400, { ok: false, error: '消息不能为空' })
      const sid = resolveSessionId(req, body)
      if (!sid) return json(res, 400, { ok: false, error: '缺少会话标识 sessionId' })
      const session = getSession(state, sid)
      pushHistory(session, displayNickname(), 'user', text)
      let reply = ''
      try {
        const payload = await fetchMaiBot('/maibot-bridge/chat', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ text }),
        }, 180_000)
        reply = cleanText(payload.reply, 4000)
        if (!reply) throw new Error('MaiBot 没有返回文本回复')
      } catch (error) {
        pushHistory(session, displayNickname(), 'bot', `（发送失败：${String(error?.message ?? error)}）`)
        writeState(state)
        json(res, 502, {
          ok: false,
          error: String(error?.message ?? error),
          history: historyPayload(sid),
        })
        return
      }
      pushHistory(session, displayNickname(), 'bot', reply)
      writeState(state)
      json(res, 200, {
        ok: true,
        reply,
        history: historyPayload(sid),
      })
    })

    route(`${PREFIX}/qq/send`, async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
      const body = await readJson(req)
      const result = await sendQQMessage({
        userId: body.user_id ?? body.userId,
        groupId: body.group_id ?? body.groupId,
        message: body.message,
      })
      json(res, 200, result)
    })

    route(`${PREFIX}/maibot/send`, async (req, res) => {
      if (req.method !== 'POST') return json(res, 405, { ok: false, error: 'POST only' })
      const body = await readJson(req)
      try {
        const result = await sendMessageThroughMaiBot({
          userId: body.user_id ?? body.userId,
          groupId: body.group_id ?? body.groupId,
          message: body.message,
        })
        json(res, 200, result)
      } catch (error) {
        json(res, 502, { ok: false, error: String(error?.message ?? error) })
      }
    })
  } else {
    log('webServer is unavailable; HTTP routes not mounted')
  }

  const tools = ctx.get?.('tools') || ctx.tools
  if (tools && typeof tools.register === 'function') {
    try {
      const off = tools.register({
        name: 'qq_send_message',
        description: '直接通过本机 SnowLuma 的 OneBot HTTP 接口向 QQ 发送文本消息（不经过 MaiBot）。私聊填 user_id，群聊填 group_id，二者只能填一个；成功返回 message_id。',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            user_id: {
              type: 'string',
              description: '目标 QQ 号（私聊）。与 group_id 二选一。',
            },
            group_id: {
              type: 'string',
              description: '目标 QQ 群号（群聊）。与 user_id 二选一。',
            },
            message: {
              type: 'string',
              description: '要发送的文本内容，去空白后不能为空。',
            },
          },
          required: ['message'],
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              ok: { type: 'boolean' },
              kind: { type: 'string', enum: ['private', 'group'] },
              target: { type: 'string' },
              message_id: { type: 'string' },
            },
            required: ['ok', 'kind', 'target'],
          },
          render(_args, value) {
            const where = value.kind === 'group' ? `群 ${value.target}` : `QQ ${value.target}`
            return [{ type: 'text', text: `已通过 OneBot 向${where}发送消息（message_id=${value.message_id || '未知'}）` }]
          },
        },
        async execute(args) {
          return await sendQQMessage({
            userId: args.user_id,
            groupId: args.group_id,
            message: args.message,
          })
        },
      })
      if (typeof off === 'function') disposers.push(off)
    } catch (error) {
      log('qq_send_message registration failed', String(error?.message ?? error))
    }
    try {
      const off = tools.register({
        name: 'maibot_send_message',
        description: '通过 MaiBot 的会话与出站链路向指定 QQ 用户或群发送文本消息（走 MaiBot 适配器，对方看到的发送者是 MaiBot 登录的 QQ）。私聊填 user_id，群聊填 group_id，二者只能填一个；成功返回 message_id。',
        parameters: {
          type: 'object',
          additionalProperties: false,
          properties: {
            user_id: {
              type: 'string',
              description: '目标 QQ 号（私聊）。与 group_id 二选一。',
            },
            group_id: {
              type: 'string',
              description: '目标 QQ 群号（群聊）。与 user_id 二选一。',
            },
            message: {
              type: 'string',
              description: '要发送的文本内容，去空白后不能为空。',
            },
          },
          required: ['message'],
        },
        output: {
          schema: {
            type: 'object',
            additionalProperties: false,
            properties: {
              ok: { type: 'boolean' },
              kind: { type: 'string', enum: ['private', 'group'] },
              target: { type: 'string' },
              message_id: { type: 'string' },
              stream_id: { type: 'string' },
            },
            required: ['ok', 'kind', 'target'],
          },
          render(_args, value) {
            const where = value.kind === 'group' ? `群 ${value.target}` : `QQ ${value.target}`
            return [{ type: 'text', text: `已通过 MaiBot 向${where}发送消息（message_id=${value.message_id || '未知'}）` }]
          },
        },
        async execute(args) {
          return await sendMessageThroughMaiBot({
            userId: args.user_id,
            groupId: args.group_id,
            message: args.message,
          })
        },
      })
      if (typeof off === 'function') disposers.push(off)
    } catch (error) {
      log('maibot_send_message registration failed', String(error?.message ?? error))
    }
  } else {
    log('tools service unavailable; qq_send_message and maibot_send_message not registered')
  }

  loadMemory()
  // 把旧版顶层历史/摘要迁移成 legacy 备份后立即落盘，避免旧数据再度被读取。
  writeState(state)
  log(`loaded (port=${state.port}, enabled=${state.enabled}, sessions=${Object.keys(state.sessions).length}, memory=${Boolean(memory)})`)
}
