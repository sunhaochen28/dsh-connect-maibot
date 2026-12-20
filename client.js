/**
 * MaiBot bridge — DSH browser half.
 *
 * Adds:
 *  - a Settings section ("MaiBot") for the port, connectivity test, persona
 *    sync and the "apply to one conversation / apply to all" controls;
 *  - a "MaiBot" action in every conversation header that opens the chat dialog;
 *  - the chat dialog itself, including a manual "compress context" control.
 */
window.__ModuleLoader__.load({
  id: '@local/maibot-bridge',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const API = '/maibot-bridge/api';

    // ───────────────────────── shared client state ─────────────────────────
    const listeners = new Set();
    let bridgeState = { open: false, sessionId: '', nickname: '' };
    function emit(patch) {
      bridgeState = Object.assign({}, bridgeState, patch);
      for (const listener of listeners) {
        try { listener(); } catch { /* noop */ }
      }
    }
    function useBridge() {
      return React.useSyncExternalStore(
        (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
        () => bridgeState,
      );
    }

    async function request(pathname, options) {
      const opts = options || {};
      const init = { method: opts.method || 'GET', credentials: 'same-origin', headers: { accept: 'application/json' } };
      if (opts.body !== undefined) {
        init.headers['content-type'] = 'application/json';
        init.body = JSON.stringify(opts.body);
      }
      let response;
      try {
        response = await fetch(API + pathname, init);
      } catch (error) {
        throw new Error('无法连接 DSH 插件路由：' + (error && error.message ? error.message : String(error)));
      }
      const text = await response.text();
      let data = null;
      try { data = text ? JSON.parse(text) : {}; } catch { data = null; }
      if (!response.ok || !data || data.ok === false) {
        const error = new Error((data && data.error) || ('HTTP ' + response.status + ': ' + text.slice(0, 160)));
        error.data = data;
        throw error;
      }
      return data;
    }

    function fmtTime(value) {
      if (!value) return '从未';
      try { return new Date(value).toLocaleString(); } catch { return String(value); }
    }
    function fmtCount(n) {
      return typeof n === 'number' ? n.toLocaleString() : '0';
    }

    // ───────────────────────────── styles ─────────────────────────────
    const C = {
      text: 'var(--dsw-alias-label-primary, #1f2328)',
      sub: 'var(--dsw-alias-label-secondary, #59636e)',
      faint: 'var(--dsw-alias-label-tertiary, #8c959f)',
      bg: 'var(--dsw-alias-bg-base, #ffffff)',
      layer: 'var(--dsw-alias-bg-layer-2, #f6f8fa)',
      card: 'var(--dsw-alias-settings-card-fill, #f6f8fa)',
      border: 'var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #d0d7de))',
      brand: 'var(--dsw-alias-brand-primary-new-colorprimary-new-color, #2f6fed)',
      ok: 'var(--dsw-alias-state-success-primary, #1a7f37)',
      bad: 'var(--dsw-alias-state-error-primary, #cf222e)',
      mask: 'var(--dsw-alias-bg-mask-1, rgba(0,0,0,0.35))',
    };
    const S = {
      page: { padding: '24px 28px 40px', maxWidth: 820, color: C.text, fontSize: 14, lineHeight: 1.6 },
      title: { fontSize: 20, fontWeight: 600, margin: '0 0 6px' },
      desc: { color: C.sub, margin: '0 0 18px', fontSize: 13 },
      card: { background: C.card, border: '1px solid ' + C.border, borderRadius: 12, padding: 16, marginBottom: 14 },
      cardTitle: { fontSize: 15, fontWeight: 600, margin: '0 0 4px' },
      cardDesc: { color: C.sub, fontSize: 12.5, margin: '0 0 12px' },
      row: { display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' },
      label: { display: 'block', fontSize: 12.5, color: C.sub, marginBottom: 4 },
      input: { width: 180, padding: '7px 10px', borderRadius: 8, border: '1px solid ' + C.border, background: C.bg, color: C.text, fontSize: 13, outline: 'none' },
      select: { maxWidth: 360, minWidth: 220, padding: '7px 10px', borderRadius: 8, border: '1px solid ' + C.border, background: C.bg, color: C.text, fontSize: 13 },
      btn: { padding: '7px 12px', borderRadius: 8, border: '1px solid ' + C.border, background: C.bg, color: C.text, cursor: 'pointer', fontSize: 13, fontWeight: 500 },
      primary: { padding: '7px 12px', borderRadius: 8, border: '1px solid transparent', background: C.brand, color: '#ffffff', cursor: 'pointer', fontSize: 13, fontWeight: 500 },
      okLine: { color: C.ok, fontSize: 12.5, margin: '8px 0 0' },
      badLine: { color: C.bad, fontSize: 12.5, margin: '8px 0 0' },
      meta: { color: C.faint, fontSize: 12, marginTop: 8 },
      checkRow: { display: 'flex', alignItems: 'flex-start', gap: 10 },
      checkbox: { width: 16, height: 16, marginTop: 3, accentColor: C.brand },
      overlay: { position: 'fixed', inset: 0, zIndex: 2000, display: 'flex', alignItems: 'center', justifyContent: 'center', background: C.mask, pointerEvents: 'auto' },
      dialog: { width: 'min(640px, 92vw)', height: 'min(680px, 84vh)', display: 'flex', flexDirection: 'column', background: C.bg, color: C.text, border: '1px solid ' + C.border, borderRadius: 16, boxShadow: '0 20px 60px rgba(0,0,0,0.28)', overflow: 'hidden' },
      dHead: { display: 'flex', alignItems: 'center', gap: 10, padding: '14px 16px', borderBottom: '1px solid ' + C.border },
      dTitle: { fontSize: 15, fontWeight: 600, margin: 0 },
      dSub: { fontSize: 12, color: C.sub, marginTop: 1 },
      dBody: { flex: 1, overflowY: 'auto', padding: '16px', display: 'flex', flexDirection: 'column', gap: 10, background: C.layer },
      empty: { margin: 'auto', color: C.faint, fontSize: 13, textAlign: 'center', lineHeight: 1.8 },
      bubbleUser: { alignSelf: 'flex-end', maxWidth: '82%', background: C.brand, color: '#ffffff', padding: '9px 12px', borderRadius: '12px 12px 4px 12px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13.5 },
      bubbleBot: { alignSelf: 'flex-start', maxWidth: '82%', background: C.bg, color: C.text, border: '1px solid ' + C.border, padding: '9px 12px', borderRadius: '12px 12px 12px 4px', whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 13.5 },
      dFoot: { borderTop: '1px solid ' + C.border, padding: '10px 14px', background: C.bg },
      dStatus: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, color: C.faint, fontSize: 12, marginBottom: 8, flexWrap: 'wrap' },
      dInputRow: { display: 'flex', gap: 10, alignItems: 'flex-end' },
      textarea: { flex: 1, minHeight: 44, maxHeight: 120, resize: 'vertical', padding: '9px 11px', borderRadius: 10, border: '1px solid ' + C.border, background: C.bg, color: C.text, fontSize: 13.5, fontFamily: 'inherit', outline: 'none' },
    };

    // ───────────────────────── header action ─────────────────────────
    function HeaderAction(props) {
      const bridge = useBridge();
      const nickname = bridge.nickname || 'MaiBot';
      React.useEffect(() => {
        if (props.sessionId) emit({ sessionId: props.sessionId });
      }, [props.sessionId]);
      React.useEffect(() => {
        if (bridge.nickname) return;
        let cancelled = false;
        request('/config').then((data) => {
          if (cancelled) return;
          const nick = data.config && data.config.nickname;
          if (nick) emit({ nickname: nick });
        }).catch(() => {});
        return () => { cancelled = true; };
      }, [bridge.nickname]);
      return h('button', {
        type: 'button',
        title: '打开与 ' + nickname + ' 的对话',
        onClick: () => emit({ open: true, sessionId: props.sessionId || bridge.sessionId }),
        style: Object.assign({}, S.btn, { display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 10px' }),
      }, h('span', { style: { width: 8, height: 8, borderRadius: '50%', background: C.brand, display: 'inline-block' } }), nickname);
    }

    // ───────────────────────── chat dialog ─────────────────────────
    function ChatDialog() {
      const bridge = useBridge();
      const sid = bridge.sessionId || '';
      const [messages, setMessages] = React.useState([]);
      const [digest, setDigest] = React.useState('');
      const [nickname, setNickname] = React.useState('');
      const [input, setInput] = React.useState('');
      const [loading, setLoading] = React.useState(false);
      const [sending, setSending] = React.useState(false);
      const [compressing, setCompressing] = React.useState(false);
      const [error, setError] = React.useState('');
      const [notice, setNotice] = React.useState('');
      const endRef = React.useRef(null);
      const inputRef = React.useRef(null);

      const applyHistory = (history) => {
        if (!history) return;
        if (Array.isArray(history.messages)) setMessages(history.messages);
        if (typeof history.digest === 'string') setDigest(history.digest);
        if (history.nickname) {
          setNickname(history.nickname);
          emit({ nickname: history.nickname });
        }
      };

      React.useEffect(() => {
        if (!bridge.open) return undefined;
        let cancelled = false;
        setLoading(true);
        setError('');
        setNotice('');
        if (sid) {
          request('/history?sid=' + encodeURIComponent(sid)).then((data) => {
            if (cancelled) return;
            applyHistory(data);
          }).catch((err) => {
            if (!cancelled) setError(err.message);
          }).finally(() => {
            if (!cancelled) setLoading(false);
          });
        } else {
          setMessages([]);
          setDigest('');
          setLoading(false);
        }
        const off = (event) => {
          if (event.key === 'Escape') emit({ open: false });
        };
        window.addEventListener('keydown', off);
        const timer = setTimeout(() => { inputRef.current && inputRef.current.focus(); }, 60);
        return () => {
          cancelled = true;
          window.removeEventListener('keydown', off);
          clearTimeout(timer);
        };
      }, [bridge.open, sid]);

      React.useEffect(() => {
        if (endRef.current) endRef.current.scrollIntoView({ block: 'end' });
      }, [messages, bridge.open]);

      if (!bridge.open) return null;

      const send = async () => {
        const text = input.trim();
        if (!text || sending) return;
        if (!sid) {
          setError('请从会话顶部的 MaiBot 按钮打开对话，这样才能绑定到当前会话。');
          return;
        }
        setSending(true);
        setError('');
        setNotice('');
        try {
          const data = await request('/chat', { method: 'POST', body: { text, sessionId: sid } });
          setInput('');
          applyHistory(data.history);
          if (data.history && data.history.digest !== undefined) setDigest(data.history.digest);
        } catch (err) {
          if (err.data && err.data.history) applyHistory(err.data.history);
          setError(err.message);
        } finally {
          setSending(false);
        }
      };

      const compress = async () => {
        if (compressing) return;
        if (!sid) {
          setError('请从会话顶部的 MaiBot 按钮打开对话，这样才能绑定到当前会话。');
          return;
        }
        setCompressing(true);
        setError('');
        setNotice('');
        try {
          const data = await request('/compress', { method: 'POST', body: { sessionId: sid } });
          applyHistory(data.history);
          setNotice(data.compressed > 0 ? ('已压缩 ' + data.compressed + ' 条历史消息到长期摘要。') : '历史消息不足，无需压缩。');
        } catch (err) {
          setError(err.message);
        } finally {
          setCompressing(false);
        }
      };

      const title = nickname || bridge.nickname || 'MaiBot';
      return h('div', {
        style: S.overlay,
        role: 'presentation',
        onClick: (event) => { if (event.target === event.currentTarget) emit({ open: false }); },
      }, h('div', {
        style: S.dialog,
        role: 'dialog',
        'aria-modal': 'true',
        'aria-label': title,
        onClick: (event) => event.stopPropagation(),
      },
        h('div', { style: S.dHead },
          h('div', { style: { flex: 1 } },
            h('h2', { style: S.dTitle }, title),
            h('div', { style: S.dSub }, 'MaiBot 对话 · 本会话独立上下文'),
          ),
          h('button', { type: 'button', style: S.btn, onClick: () => emit({ open: false }) }, '关闭'),
        ),
        h('div', { style: S.dBody },
          loading ? h('div', { style: S.empty }, '正在加载对话…')
            : (messages.length === 0 ? h('div', { style: S.empty }, '还没有对话。\n发一条消息给 ' + title + '。') : null),
          ...messages.map((message, index) => h('div', {
            key: index,
            style: message.role === 'user' ? S.bubbleUser : S.bubbleBot,
          }, message.text)),
          error ? h('div', { style: S.badLine }, error) : null,
          notice ? h('div', { style: S.okLine }, notice) : null,
          h('div', { ref: endRef }),
        ),
        h('div', { style: S.dFoot },
          h('div', { style: S.dStatus },
            h('span', null, '上下文 ' + messages.length + ' 条 · 长期摘要 ' + digest.length + ' 字（自动滚动压缩）'),
            h('button', { type: 'button', style: S.btn, disabled: compressing || sending, onClick: compress }, compressing ? '压缩中…' : '压缩上下文'),
          ),
          h('div', { style: S.dInputRow },
            h('textarea', {
              ref: inputRef,
              style: S.textarea,
              value: input,
              placeholder: '输入消息，Enter 发送，Shift+Enter 换行',
              disabled: sending,
              onChange: (event) => setInput(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  send();
                }
              },
            }),
            h('button', { type: 'button', style: S.primary, disabled: sending || !input.trim(), onClick: send }, sending ? '发送中…' : '发送'),
          ),
        ),
      ));
    }

    // ───────────────────────── settings page ─────────────────────────
    function SettingsSection(props) {
      const sessionsState = props.useSessions((state) => state);
      const [loading, setLoading] = React.useState(true);
      const [config, setConfig] = React.useState(null);
      const [memory, setMemory] = React.useState(null);
      const [meta, setMeta] = React.useState(null);
      const [draft, setDraft] = React.useState({ port: '8799', token: '' });
      const [busy, setBusy] = React.useState('');
      const [error, setError] = React.useState('');
      const [notice, setNotice] = React.useState('');
      const [testResult, setTestResult] = React.useState(null);
      const [target, setTarget] = React.useState('');
      const [forceTarget, setForceTarget] = React.useState(false);
      const [refreshKey, setRefreshKey] = React.useState(0);

      const applyConfigResponse = (data) => {
        const cfg = data.config || (data.config === undefined ? null : data.config);
        if (cfg) {
          setConfig(cfg);
          setDraft({ port: String(cfg.port || 8799), token: cfg.token || '' });
          if (cfg.nickname) emit({ nickname: cfg.nickname });
          if (!forceTarget && cfg.targetSessionId) setTarget(cfg.targetSessionId);
        }
        if (data.memory !== undefined) setMemory(data.memory);
        setMeta({
          connected: data.connected,
          lastTestAt: data.lastTestAt,
          lastSyncAt: data.lastSyncAt,
          digestLength: data.digestLength,
          historyLength: data.historyLength,
        });
      };

      const load = async () => {
        setLoading(true);
        setError('');
        try {
          const data = await request('/config');
          setForceTarget(true);
          applyConfigResponse(data);
          if (data.config && data.config.targetSessionId) setTarget(data.config.targetSessionId);
        } catch (err) {
          setError(err.message);
        } finally {
          setLoading(false);
          setTimeout(() => setForceTarget(false), 0);
        }
      };

      React.useEffect(() => { load(); }, []);

      const sessions = React.useMemo(() => {
        const ids = sessionsState && Array.isArray(sessionsState.ids) ? sessionsState.ids : [];
        const byId = sessionsState && sessionsState.byId ? sessionsState.byId : {};
        return ids.map((id) => byId[id]).filter(Boolean)
          .sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
          .slice(0, 80);
      }, [sessionsState]);

      React.useEffect(() => {
        if (!target && sessions.length > 0) setTarget(sessions[0].id);
      }, [sessions, target]);

      React.useEffect(() => {
        if (!target) return undefined;
        let cancelled = false;
        request('/config?sid=' + encodeURIComponent(target)).then((data) => {
          if (cancelled) return;
          setMeta((prev) => Object.assign({}, prev || {}, {
            digestLength: data.digestLength,
            historyLength: data.historyLength,
          }));
        }).catch(() => {});
        return () => { cancelled = true; };
      }, [target, refreshKey]);

      const run = async (label, fn) => {
        setBusy(label);
        setError('');
        setNotice('');
        try {
          await fn();
        } catch (err) {
          setError(err.message);
        } finally {
          setBusy('');
        }
      };

      const saveAndTest = () => run('test', async () => {
        const port = Number(draft.port);
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口必须是 1–65535 的整数');
        const saved = await request('/config', { method: 'POST', body: { port, token: draft.token } });
        applyConfigResponse(saved);
        const result = await request('/test', { method: 'POST', body: { port, token: draft.token } });
        setTestResult(result);
        setNotice('已连通 MaiBot：' + result.nickname + '（' + result.latencyMs + ' ms）');
        const fresh = await request('/config');
        applyConfigResponse(fresh);
      });

      const synchronize = (patch, label) => run(label, async () => {
        const data = await request('/config', { method: 'POST', body: patch });
        applyConfigResponse(data);
        setNotice('已从 MaiBot 同步人格与记忆。');
        setRefreshKey((n) => n + 1);
      });

      const syncNow = () => run('sync', async () => {
        await request('/sync', { method: 'POST' });
        const fresh = await request('/config');
        applyConfigResponse(fresh);
        setNotice('已从 MaiBot 同步人格与记忆。');
        setRefreshKey((n) => n + 1);
      });

      if (loading) {
        return h('div', { style: S.page }, h('h2', { style: S.title }, 'MaiBot'), h('p', { style: S.desc }, '正在读取配置…'));
      }

      const enabled = Boolean(config && config.enabled);
      const selected = target || (config && config.targetSessionId) || '';
      const memoryLine = memory
        ? ('人格 ' + fmtCount(memory.personalityLength) + ' 字 · 学习内容 ' + fmtCount(memory.counts && memory.counts.learnings) + ' 条 · 长期记忆 ' + fmtCount(memory.counts && memory.counts.longTerm) + ' 条')
        : '尚未同步 MaiBot 的记忆';

      return h('div', { style: S.page },
        h('h2', { style: S.title }, 'MaiBot 桥接'),
        h('p', { style: S.desc }, '连接 MaiBot 与 DSH：测试开放端口、同步人格/学习内容/长期记忆，并在对话里直接与 MaiBot 聊天。所有同步都是只读 MaiBot 数据，不会修改 MaiBot 的知识库。'),
        error ? h('div', { style: S.badLine }, error) : null,
        notice ? h('div', { style: S.okLine }, notice) : null,

        h('section', { style: S.card },
          h('h3', { style: S.cardTitle }, '1. 连接 MaiBot'),
          h('p', { style: S.cardDesc }, '填写 MaiBot 端插件的开放端口（默认 8799），保存后会立即测试连通性。'),
          h('div', { style: S.row },
            h('label', { style: { display: 'flex', flexDirection: 'column' } },
              h('span', { style: S.label }, 'MaiBot 端口'),
              h('input', {
                type: 'number', min: 1, max: 65535, style: S.input, value: draft.port,
                onChange: (event) => setDraft(Object.assign({}, draft, { port: event.target.value })),
              }),
            ),
            h('label', { style: { display: 'flex', flexDirection: 'column' } },
              h('span', { style: S.label }, '访问令牌（可留空）'),
              h('input', {
                type: 'password', style: S.input, value: draft.token, placeholder: '双方一致',
                onChange: (event) => setDraft(Object.assign({}, draft, { token: event.target.value })),
              }),
            ),
            h('button', { type: 'button', style: S.primary, disabled: busy === 'test', onClick: saveAndTest }, busy === 'test' ? '测试中…' : '保存并测试连接'),
          ),
          testResult ? h('p', { style: S.okLine }, '连接成功：' + testResult.nickname + ' · ' + testResult.latencyMs + ' ms') : null,
          h('p', { style: S.meta }, '最近测试：' + fmtTime(meta && meta.lastTestAt) + ' · 连接状态：' + (meta && meta.connected === true ? '已连通' : '未确认')),
        ),

        h('section', { style: S.card },
          h('h3', { style: S.cardTitle }, '2. 人格与学习内容'),
          h('p', { style: S.cardDesc }, '开启后，DSH 每轮只向所选的那一个对话注入 MaiBot 的人格、学习内容和长期记忆，其他对话不会受影响。'),
          h('div', { style: S.checkRow },
            h('input', {
              type: 'checkbox', style: S.checkbox, checked: enabled,
              onChange: (event) => {
                const next = event.target.checked;
                synchronize({ enabled: next }, next ? 'enable' : 'disable');
              },
            }),
            h('div', null,
              h('div', { style: { fontWeight: 500 } }, '使用 MaiBot 的人格和学习内容'),
              h('div', { style: { color: C.sub, fontSize: 12.5 } }, '开启后选择要注入的对话；只有所选对话会看到 MaiBot 的人格与记忆。'),
            ),
          ),
          enabled ? h('div', { style: { marginTop: 14, paddingTop: 12, borderTop: '1px solid ' + C.border } },
            sessions.length > 0 ? h('div', { style: { marginBottom: 10 } },
              h('span', { style: S.label }, '目标对话'),
              h('select', {
                style: S.select, value: selected,
                onChange: (event) => setTarget(event.target.value),
              }, ...sessions.map((session) => h('option', { key: session.id, value: session.id }, (session.displayTitle || session.title || session.id) + ' · ' + session.id.slice(0, 8)))),
            ) : h('p', { style: S.cardDesc }, '当前还没有会话列表，请先在 DSH 里打开一个对话。'),
            h('div', { style: S.row },
              h('button', {
                type: 'button',
                style: Object.assign({}, S.btn, selected ? { borderColor: C.brand, color: C.brand } : {}),
                disabled: busy === 'target' || !selected,
                onClick: () => synchronize({ enabled: true, targetSessionId: selected, sync: true }, 'target'),
              }, busy === 'target' ? '同步中…' : '仅应用到所选对话'),
            ),
            h('p', { style: S.meta }, '当前只注入所选对话；其他对话不会出现 MaiBot 的人格与记忆，也不会写入 DSH 记忆库。'),
          ) : null,
          h('div', { style: Object.assign({}, S.row, { marginTop: 12 }) },
            h('button', { type: 'button', style: S.btn, disabled: busy === 'sync', onClick: syncNow }, busy === 'sync' ? '同步中…' : '从 MaiBot 同步人格与记忆'),
          ),
          h('p', { style: S.meta }, memoryLine),
          memory && memory.nickname ? h('p', { style: S.meta }, '来源：' + memory.nickname + (memory.userName ? '（主人：' + memory.userName + '）' : '') + ' · 最近同步：' + fmtTime(meta && meta.lastSyncAt)) : null,
        ),

        h('section', { style: S.card },
          h('h3', { style: S.cardTitle }, '3. 长对话上下文压缩'),
          h('p', { style: S.cardDesc }, '每个对话的 MaiBot 历史单独保存：超过 30 条时只保留最近 12 条，较早内容压缩成该对话自己的摘要（上限 3600 字符），不与其他对话共享。'),
          h('div', { style: S.row },
            h('button', {
              type: 'button', style: S.btn,
              disabled: !selected,
              onClick: () => { if (!selected) return; emit({ open: true, sessionId: selected }); },
            }, '打开 MaiBot 对话'),
            h('button', {
              type: 'button', style: S.btn, disabled: busy === 'compress' || !selected,
              onClick: () => run('compress', async () => {
                const data = await request('/compress', { method: 'POST', body: { sessionId: selected } });
                setNotice(data.compressed > 0 ? ('已压缩 ' + data.compressed + ' 条历史消息。') : '历史消息不足，无需压缩。');
                setRefreshKey((n) => n + 1);
              }),
            }, busy === 'compress' ? '压缩中…' : '立即压缩对话摘要'),
          ),
          h('p', { style: S.meta }, '所选对话历史消息 ' + fmtCount(meta && meta.historyLength) + ' 条 · 长期摘要 ' + fmtCount(meta && meta.digestLength) + ' 字'),
        ),

        h('div', { style: { display: 'flex', justifyContent: 'flex-end', marginTop: 16 } },
          h('button', { type: 'button', style: S.btn, onClick: props.close }, '完成'),
        ),
      );
    }

    return {
      inject: ['slots'],
      apply(ctx) {
        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'maibot-bridge',
          order: 80,
          label: 'MaiBot',
        }, SettingsSection));
        ctx.slots.inject('conversation.session.header.actions', () => ctx.slots.register({
          name: 'conversation.session.header.actions',
          id: 'maibot-bridge-open',
          order: 90,
        }, HeaderAction));
        ctx.slots.inject('shell.overlay', () => ctx.slots.register({
          name: 'shell.overlay',
          id: 'maibot-bridge-dialog',
          order: 500,
        }, ChatDialog));
      },
    };
  },
});
