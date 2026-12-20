// Literal pairs only. All offsets refer to the original message.
export const defaults = ['story-record', 'thinking', 'think'].map(name => ({
    start: '<' + name + '>', end: '</' + name + '>', enabled: true,
}));

export function validate(start, end, rules) {
    if (!start.trim() || !end.trim()) return '请填好前缀和后缀';
    if (start === end || start.startsWith(end) || end.startsWith(start)) return '前后缀不能相同或互为开头';
    if ([start,end].some(t => t.length > 128 || !/[^\s\p{L}\p{N}]/u.test(t)))
        return '请使用带符号的标签，长度不超过 128 个字符';
    if (rules.some(r => [r.start,r.end].some(t => [start,end].some(p => p.startsWith(t) || t.startsWith(p)))))
        return '标签与已有格式重复或开头重叠';
    return '';
}

export function parse(text, rules) {
    const pairs = rules.filter(r => r.enabled);
    if (!pairs.length || !text || !pairs.some(r => text.includes(r.start))) return null;
    const tokens = new Map();
    for (const r of pairs) {
        tokens.set(r.start, r);
        tokens.set(r.end, r);
    }
    const literal = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(['```','~~~','`', ...Array.from(tokens.keys(), literal)].join('|'), 'g');
    const blocks = [], body = [];
    let active = null, from = 0, offset = 0, code = '';
    for (const match of text.matchAll(re)) {
        const token = match[0], i = match.index;
        if (code) {
            if (token === code) code = '';
            continue;
        }
        if (!tokens.has(token)) { code = token; continue; }
        const pair = tokens.get(token);
        if (!active) {
            if (token !== pair.start) return null;
            // Do not take a tag quoted in dialogue or ordinary inline prose.
            const before = text.slice(offset, i);
            const lead = before.replace(/<completion_check\b[^<>]*\/\s*>/gi,'').replace(/[\u200b-\u200d\ufeff]/g,'');
            if (lead.trim() && !/\n[^\S\n]*$/.test(lead)) return null;
            body.push(before);
            active = pair;
            from = i + token.length;
        } else {
            if (pair !== active || token !== active.end) return null;
            const value = text.slice(from, i).trim();
            if (!value) return null;
            blocks.push(value);
            offset = i + token.length;
            active = null;
        }
    }
    if (active || !blocks.length) return null;
    body.push(text.slice(offset));
    const mes = body.join('').replace(/^\s*\r?\n/, '');
    if (!mes.trim()) return null;
    return { mes, blocks };
}

export function isRole(message) {
    if (!message || message.is_user || typeof message.mes !== 'string') return false;
    if (!message.is_system) return true;
    return !message.extra?.type && !message.extra?.tool_invocations && !message.extra?.isSmallSys &&
        !!(message.name || message.gen_started || message.extra?.model) && !/^(system|系统)$/i.test(message.name || '');
}

export function extract(message, rules) {
    if (!isRole(message) || (message.extra?.reasoning_signature && message.extra?.reasoning)) return false;
    const parsed = parse(message.mes, rules);
    if (!parsed) return false;
    const extra = message.extra ?? {};
    if (extra.reasoning != null && typeof extra.reasoning !== 'string') return false;
    let reasoning = extra.reasoning || '';
    for (const block of parsed.blocks) {
        if (reasoning.trim() !== block) reasoning += (reasoning ? '\n\n' : '') + block;
    }
    const id = message.swipe_id;
    const patch = {reasoning, reasoning_type: extra.reasoning_type && extra.reasoning ? extra.reasoning_type : 'parsed'};
    const next = {...extra, ...patch};
    if (Number.isInteger(id) && id >= 0 && Array.isArray(message.swipes) && id < message.swipes.length) {
        const info = message.swipe_info?.[id] ?? {};
        message.swipe_info ??= [];
        message.swipe_info[id] = {...info, extra: {...info.extra, ...structuredClone(next)}};
        message.swipes[id] = parsed.mes;
    }
    message.extra = next;
    message.mes = parsed.mes;
    return true;
}
