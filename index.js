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
          <button type="button" class="ss-line ss-switch" role="switch" data-master><strong>自动解析思维链</strong></button>
          <small>自动处理新回复和保存的编辑。无需开启酒馆自动解析。</small>
          <small data-log>等待新回复 · 0.1.4</small>
          <div class="ss-tools">
            <button type="button" data-manage aria-expanded="false">整理格式</button>
            <button type="button" data-restore hidden>补回默认格式</button>
          </div>
          <small data-note role="status" aria-live="polite"></small>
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
    // Capture the extension pane before native focus or delegated handlers move it.
    const win = root.ownerDocument.defaultView;
    let positions = [], frame = 0, timers = [];
    const interrupt = ['wheel','pointerdown','touchstart','touchmove','keydown'];
    function cancelHold() {
        if (frame) win.cancelAnimationFrame(frame);
        frame = 0;
        timers.forEach(id => win.clearTimeout(id));
        timers = [];
        for (const name of interrupt) document.removeEventListener(name, cancelHold, true);
        positions = [];
    }
    function remember() {
        cancelHold();
        for (let el = root.parentElement; el; el = el.parentElement) {
            if (el.scrollTop > 0) positions.push([el,el.scrollTop]);
        }
    }
    function restore() {
        if (!root.isConnected) return cancelHold();
        for (const [el,y] of positions) {
            if (el.isConnected && Math.abs(el.scrollTop - y) > 1) {
                if (el.scrollTo) el.scrollTo({top:y, behavior:'instant'});
                else el.scrollTop = y;
            }
        }
    }
    function protect(button, action) {
        button.addEventListener('pointerdown', remember);
        button.addEventListener('pointercancel', cancelHold);
        button.addEventListener('mousedown', e => e.preventDefault());
        button.onclick = e => {
            e.stopPropagation();
            if (!positions.length || timers.length) remember();
            action();
            if (!positions.length) return;
            for (const name of interrupt) document.addEventListener(name, cancelHold, {capture:true, passive:true});
            restore();
            if (win.requestAnimationFrame) frame = win.requestAnimationFrame(restore);
            timers = [45,120,260,450].map(ms => win.setTimeout(() => {
                restore();
                if (ms === 450) cancelHold();
            }, ms));
        };
    }
    for (const button of root.querySelectorAll('[data-fold]')) {
        protect(button, () => {
            const area = button.nextElementSibling;
            area.hidden = !area.hidden;
            button.setAttribute('aria-expanded', String(!area.hidden));
        });
    }
    function bindSwitch(button, target) {
        button.type = 'button';
        button.classList.add('ss-switch');
        button.setAttribute('role','switch');
        const sync = () => button.setAttribute('aria-checked',String(!!target.enabled));
        sync();
        protect(button, () => {
            target.enabled = !target.enabled;
            sync();
            q('.ss-result').textContent = '';
            save();
        });
    }
    bindSwitch(q('[data-master]'),config);
    const manage = q('[data-manage]'), restoreDefaults = q('[data-restore]');
    const note = q('[data-note]');
    let editing = false;
    protect(manage, () => {
        editing = !editing;
        manage.setAttribute('aria-expanded',String(editing));
        manage.textContent = editing ? '完成' : '整理格式';
        note.textContent = '';
        render();
    });
    const missing = () => defaults.filter(d => !config.rules.some(r => r.start === d.start && r.end === d.end));
    protect(restoreDefaults, () => {
        const absent = missing();
        let count = 0;
        for (const d of absent) {
            if (validate(d.start,d.end,config.rules)) continue;
            config.rules.push({...d});
            count++;
        }
        if (count) save();
        render();
        note.textContent = '已补回 ' + count + ' 项' + (count < absent.length ? '，已跳过与现有标签冲突的格式' : '');
    });
    function editRule(row, rule) {
        const editor = document.createElement('div');
        editor.className = 'ss-editor';
        editor.innerHTML = `
            <label>前缀<input class="text_pole" data-edit-start type="text" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="128"></label>
            <label>后缀<input class="text_pole" data-edit-end type="text" autocapitalize="off" autocomplete="off" spellcheck="false" maxlength="128"></label>
            <small role="alert" hidden></small>
            <div class="ss-actions">
                <button type="button" data-cancel>取消</button>
                <button type="button" data-save>保存修改</button>
            </div>`;
        const first = editor.querySelector('[data-edit-start]');
        const last = editor.querySelector('[data-edit-end]');
        const error = editor.querySelector('[role=alert]');
        first.value = rule.start;
        last.value = rule.end;
        const locked = [...root.querySelectorAll('[data-action], [data-add], [data-manage], [data-restore]')].filter(b => !b.disabled);
        locked.forEach(b => b.disabled = true);
        note.textContent = '';
        row.append(editor);
        function close() {
            locked.forEach(b => b.disabled = false);
            editor.remove();
        }
        function submit() {
            const start = first.value.trim(), end = last.value.trim();
            const problem = validate(start, end, config.rules.filter(other => other !== rule));
            if (problem) {
                error.textContent = problem;
                error.hidden = false;
                return;
            }
            close();
            if (rule.start === start && rule.end === end) return;
            rule.start = start;
            rule.end = end;
            save();
            render();
            note.textContent = '已保存 ' + start + ' … ' + end;
        }
        protect(editor.querySelector('[data-cancel]'), close);
        protect(editor.querySelector('[data-save]'), submit);
        editor.onkeydown = e => {
            e.stopPropagation();
            if (e.isComposing) return;
            if (e.key === 'Escape') { e.preventDefault(); close(); }
            if (e.key === 'Enter' && e.target === first) { e.preventDefault(); last.focus(); }
            else if (e.key === 'Enter' && e.target === last) { e.preventDefault(); submit(); }
        };
    }
    function render() {
        restoreDefaults.hidden = !editing || !missing().length;
        if (!config.rules.length) note.textContent = '暂无格式，请添加格式或在整理中补回默认项。';
        q('.ss-list').hidden = !config.rules.length;
        q('.ss-list').replaceChildren();
        q('.ss-result').textContent = '';
        config.rules.forEach((r,i) => {
            const row = document.createElement('div');
            row.className = 'ss-line';
            const toggle = document.createElement('button');
            const name = document.createElement('span');
            name.textContent = r.start + ' … ' + r.end;
            toggle.append(name);
            bindSwitch(toggle,r);
            row.append(toggle);
            if (editing) {
                row.classList.add('ss-edit');
                const actions = document.createElement('div');
                actions.className = 'ss-actions';
                function control(cmd, title, disabled, action) {
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.textContent = title;
                    btn.dataset.action = cmd;
                    btn.disabled = disabled;
                    btn.setAttribute('aria-label', title + ' ' + r.start);
                    protect(btn, action);
                    actions.append(btn);
                }
                function move(dest) {
                    if (dest < 0 || dest >= config.rules.length) return;
                    config.rules.splice(i,1);
                    config.rules.splice(dest,0,r);
                    save(); render();
                    note.textContent = r.start + ' 已移至第 ' + (dest+1) + ' 项';
                }
                control('up','上移',i===0,()=>move(i-1));
                control('down','下移',i===config.rules.length-1,()=>move(i+1));
                control('edit','编辑',false,()=>editRule(row,r));
                control('delete','删除',false,()=>{
                    if (!confirm('删除格式 ' + r.start + ' … ' + r.end + '？')) return;
                    config.rules.splice(i,1);
                    note.textContent = '已删除 ' + r.start;
                    save(); render();
                });
                row.append(actions);
            }
            q('.ss-list').append(row);
        });
    }
    q('[data-add]').onclick = () => {
        const start = q('[data-start]').value.trim(), end = q('[data-end]').value.trim();
        const error = validate(start, end, config.rules);
        if (error) { status.textContent = error; return; }
        config.rules.push({start, end, enabled: true});
        note.textContent = '';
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
    return {root, cancelHold};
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
    const {root,cancelHold} = panel(config, () => context().saveSettingsDebounced());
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
    listen(types.CHAT_CHANGED,()=>{invalidate();floor.value='';log.textContent='等待新回复 · 0.1.4';});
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
    dispose = () => { cancelHold(); for(const [event,fn] of links) off.call(bus,event,fn); invalidate(); root.remove(); };
}
export function onDisable() {
    document.removeEventListener('DOMContentLoaded', onEnable);
    dispose?.();
    dispose = undefined;
}
onEnable();
