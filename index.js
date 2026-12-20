import { defaults, validate, parse, extract } from './parser.js';

const context = () => globalThis.SillyTavern?.getContext?.();
let dispose;
function panel(config, save) {
    const root = document.createElement('div');
    root.id = 'shisi_settings';
    root.innerHTML = `
    <div class="inline-drawer">
      <div class="inline-drawer-toggle inline-drawer-header">
        <b>识思</b><div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
      </div>
      <div class="inline-drawer-content">
        <div class="ss-pane">
          <label class="ss-line"><strong>自动解析思维链</strong><input type="checkbox" data-master></label>
          <small>仅处理新回复。标签需在开头或独立起行，解析后可在酒馆原生思维链里查看。</small>
          <div class="ss-list"></div>
          <details><summary>＋ 添加格式</summary>
            <label>前缀<input type="text" class="text_pole" data-start placeholder="例如 &lt;reason&gt;" maxlength="128" autocapitalize="off"></label>
            <label>后缀<input type="text" class="text_pole" data-end placeholder="例如 &lt;/reason&gt;" maxlength="128" autocapitalize="off"></label>
            <button type="button" data-add>保存格式</button>
          </details>
          <div role="status" aria-live="polite"></div>
          <details><summary>试解析</summary>
            <textarea class="text_pole" rows="4" placeholder="粘贴带标签的回复和正文，不会写入聊天"></textarea>
            <button type="button" data-test>预览结果</button>
            <div class="ss-result"></div>
          </details>
        </div>
      </div>
    </div>`;
    const q = s => root.querySelector(s);
    const status = q('[role=status]');
    const master = q('[data-master]');
    master.checked = config.enabled;
    master.onchange = () => { config.enabled = master.checked; save(); };
    function render() {
        q('.ss-list').replaceChildren();
        q('.ss-result').textContent = '';
        config.rules.forEach((r,i) => {
            const row = document.createElement('div');
            row.className = 'ss-line';
            const label = document.createElement('label');
            const check = document.createElement('input');
            check.type = 'checkbox';
            check.checked = r.enabled;
            check.onchange = () => { r.enabled = check.checked; save(); q('.ss-result').textContent = ''; };
            const name = document.createElement('span');
            name.textContent = r.start + ' … ' + r.end;
            label.append(check, name);
            row.append(label);
            if (!defaults.some(d => d.start === r.start && d.end === r.end)) {
                const del = document.createElement('button');
                del.type = 'button';
                del.textContent = '删除';
                del.onclick = () => {
                    if (!confirm('删除格式 ' + r.start + ' … ' + r.end + '？')) return;
                    config.rules.splice(i, 1);
                    save(); render(); status.textContent = '已删除格式';
                };
                row.append(del);
            }
            q('.ss-list').append(row);
        });
    }
    q('[data-add]').onclick = () => {
        const start = q('[data-start]').value.trim(), end = q('[data-end]').value.trim();
        const error = validate(start, end, config.rules);
        if (error) { status.textContent = error; return; }
        config.rules.push({start, end, enabled: true});
        q('[data-start]').value = q('[data-end]').value = '';
        save(); render(); q('details').open = false;
        status.textContent = '已添加并启用';
    };
    q('[data-test]').onclick = () => {
        const result = parse(q('textarea').value, config.rules);
        q('.ss-result').textContent = result
            ? '思维链\n' + result.blocks.join('\n\n') + '\n\n正文\n' + result.mes
            : '没有识别到完整的思维链和正文，将保留原文。';
    };
    render();
    return root;
}

export function onEnable() {
    if (dispose) return;
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', onEnable, {once:true});
        return;
    }
    const ctx = context(), bus = ctx?.eventSource;
    const received = (ctx?.eventTypes ?? ctx?.event_types)?.MESSAGE_RECEIVED;
    const host = document.querySelector('#extensions_settings') ?? document.querySelector('#extensions_settings2');
    const off = bus?.off ?? bus?.removeListener;
    if (!host || !bus?.on || !off || !received || !ctx.extensionSettings || !ctx.saveSettingsDebounced || !ctx.updateMessageBlock) {
        console.warn('[识思] 酒馆扩展接口尚未就绪，未启动');
        return;
    }
    const config = ctx.extensionSettings.shisi ??= {};
    config.enabled ??= true;
    config.rules ??= structuredClone(defaults);
    const root = panel(config, () => context().saveSettingsDebounced());
    host.append(root);
    function receive(id, type) {
        if (!config.enabled || ['first_message','impersonate','quiet'].includes(type)) return;
        if (id == null || !/^\d+$/.test(String(id))) return;
        try {
            const c = context(), index = Number(id), m = c.chat[index];
            if (!m || index !== c.chat.length - 1 || m.extra?.reasoning_signature) return;
            // MESSAGE_RECEIVED precedes the host's normal chat save.
            if (extract(m, config.rules) && document.querySelector('#chat .mes[mesid="' + index + '"]')) {
                c.updateMessageBlock(index, m);
            }
        } catch {
            console.warn('[识思] 解析或刷新失败，请检查酒馆版本及扩展兼容性');
        }
    }
    bus.on(received, receive);
    dispose = () => { off.call(bus, received, receive); root.remove(); };
}
export function onDisable() {
    document.removeEventListener('DOMContentLoaded', onEnable);
    dispose?.();
    dispose = undefined;
}
onEnable();
