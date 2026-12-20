import { defaults, validate, parse, extract, isRole } from './parser.js?v=0.1.1';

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
          <small>自动处理新回复和保存的编辑。无需开启酒馆自动解析。</small>
          <small data-log>等待新回复 · 0.1.1</small>
          <div class="ss-list"></div>
          <section><button type="button" data-fold aria-expanded="false">＋ 添加格式</button><div hidden>
            <label>前缀<input type="text" class="text_pole" data-start placeholder="例如 &lt;reason&gt;" maxlength="128" autocapitalize="off"></label>
            <label>后缀<input type="text" class="text_pole" data-end placeholder="例如 &lt;/reason&gt;" maxlength="128" autocapitalize="off"></label>
            <button type="button" data-add>保存格式</button>
          </div></section>
          <div role="status" aria-live="polite"></div>
          <section><button type="button" data-fold aria-expanded="false">试解析</button><div hidden>
            <textarea class="text_pole" rows="4" placeholder="粘贴带标签的回复和正文，不会写入聊天"></textarea>
            <button type="button" data-test>预览结果</button>
            <div class="ss-result"></div>
          </div></section>
          <section><button type="button" data-fold aria-expanded="false">重新解析单层</button><div hidden>
            <label>当前聊天楼层号<input type="number" min="0" step="1" data-id class="text_pole" placeholder="留空取最新角色回复"></label>
            <button type="button" data-check>检查这一层</button>
            <div class="ss-result" data-preview></div>
            <button type="button" data-apply hidden>确认写入当前版本</button>
          </div></section>
        </div>
      </div>
    </div>`;
    const q = s => root.querySelector(s);
    const status = q('[role=status]');
    for (const button of root.querySelectorAll('[data-fold]')) {
        button.onclick = e => {
            e.stopPropagation();
            const area = button.nextElementSibling;
            const pos = [];
            for(let el=root.parentElement; el; el=el.parentElement) {
                if (el.scrollTop) pos.push([el,el.scrollTop]);
            }
            area.hidden = !area.hidden;
            button.setAttribute('aria-expanded', String(!area.hidden));
            const restore = () => {
                if (!root.isConnected) return;
                for (const [el,y] of pos) if (!el.scrollTop) el.scrollTop = y;
            };
            restore();
            globalThis.requestAnimationFrame?.(restore);
        };
    }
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
        save(); render(); const toggle=q('[data-fold]'); toggle.nextElementSibling.hidden=true; toggle.setAttribute('aria-expanded','false');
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
    const types = ctx.eventTypes ?? ctx.event_types;
    const log = root.querySelector('[data-log]');
    const links = [];
    const listen = (event, fn) => {
        if (!event) return;
        bus.on(event, fn);
        links.push([event, fn]);
    };
    function refresh(c, i, msg) {
        if (document.querySelector('#chat .mes[mesid="' + i + '"]')) c.updateMessageBlock(i, msg);
    }
    function reason(m) {
        if (!isRole(m)) return '不是可解析的角色回复';
        if (m.extra?.reasoning_signature && m.extra?.reasoning) return '已有带签名的模型推理，保留原文';
        if (config.rules.some(r=>r.enabled && (m.mes.includes(r.start)||m.mes.includes(r.end))))
            return '标签位置、配对或正文不完整，未改写';
        return m.extra?.reasoning ? '已有推理，本次未写入' : '原文中没有已启用的标签';
    }
    function receive(id, type) {
        if (!config.enabled || ['first_message','impersonate','quiet'].includes(type)) return;
        if (id == null || !/^\d+$/.test(String(id))) return;
        try {
            const c=context(), i=Number(id), m=c.chat[i];
            if (!m || m.is_user) return;
            if (!extract(m,config.rules)) {
                log.textContent='#'+i+' · '+reason(m);
                return;
            }
            log.textContent='#'+i+' · 识思已解析';
            refresh(c,i,m);
        } catch { log.textContent='解析或刷新失败，请检查原文'; }
    }
    listen(received,receive);
    listen(types.MESSAGE_UPDATED,receive);
    const floor=root.querySelector('[data-id]'), preview=root.querySelector('[data-preview]'), apply=root.querySelector('[data-apply]');
    let pending=null;
    function invalidate(){
        pending=null; preview.textContent=''; apply.hidden=true;
    }
    floor.oninput=invalidate;
    listen(types.CHAT_CHANGED,()=>{invalidate();floor.value='';log.textContent='等待新回复 · 0.1.1';});
    function busy(c){return c.streamingProcessor && !c.streamingProcessor.isFinished;}
    root.querySelector('[data-check]').onclick=()=>{
        invalidate();
        const c=context(), id=floor.value===''?c.chat.findLastIndex(isRole):Number(floor.value), m=c.chat[id];
        if (busy(c)) {preview.textContent='请等生成结束再检查';return;}
        if (!m || !Number.isInteger(id)) {preview.textContent='找不到这一层';return;}
        const draft={mes:m.mes,extra:m.extra,is_user:m.is_user,is_system:m.is_system,name:m.name,gen_started:m.gen_started};
        if (!extract(draft,config.rules)) {preview.textContent='#'+id+' · '+reason(m);return;}
        preview.textContent='#'+id+' · 思维链\n'+draft.extra.reasoning+'\n\n正文\n'+draft.mes;
        pending={id,m,mes:m.mes,swipe:m.swipe_id,old:m.extra?.reasoning,chat:c.chatId,rules:JSON.stringify(config.rules)};
        apply.hidden=false;
    };
    apply.onclick=async()=>{
        const t=pending,c=context();
        invalidate();
        if (!t || busy(c) || c.chatId!==t.chat || c.chat[t.id]!==t.m || t.m.mes!==t.mes ||
            t.m.swipe_id!==t.swipe || t.old!==t.m.extra?.reasoning || JSON.stringify(config.rules)!==t.rules) {
            preview.textContent='消息或设置已变化，请重新检查';return;
        }
        if(typeof c.saveChat!=='function'){preview.textContent='当前酒馆不支持保存，未改动';return;}
        if(!extract(t.m,config.rules)){preview.textContent=reason(t.m);return;}
        try{
            refresh(c,t.id,t.m);
            await c.saveChat();
            if(context().chat[t.id]===t.m) preview.textContent=log.textContent='#'+t.id+' · 识思已解析';
        }catch{preview.textContent='内存已修改，但刷新或保存失败，请检查这一层';}
    };
    dispose = () => { for(const [event,fn] of links) off.call(bus,event,fn); invalidate(); root.remove(); };
}
export function onDisable() {
    document.removeEventListener('DOMContentLoaded', onEnable);
    dispose?.();
    dispose = undefined;
}
onEnable();
