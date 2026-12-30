"""Validate editor selections and exact English drafts independently of the author."""
def selection(scope, change):
    query = scope.get('selection')
    if query is None:
        return None
    lang = query['lang']
    parts = [p for p in query['parts'] if p['id'] == change['id']]
    if len(parts) != 1 or lang not in ('en', 'zh'):
        raise ValueError('选区与授权段落不符')
    part = parts[0]
    if lang == 'zh' and part['row'] != change['draftRow']:
        raise ValueError('所选段落位置已变化')
    raw = change['english' if lang == 'en' else 'before'].encode('utf-16-le')
    i, j = part['start']*2, part['end']*2
    if not 0 <= i < j <= len(raw) or raw[i:j].decode('utf-16-le') != part['text']:
        raise ValueError('选中文字已变化，请重新选择')
    return lang, raw[:i].decode('utf-16-le'), raw[j:].decode('utf-16-le')


def validate(scope, change, parts):
    if not scope:
        return
    selected = selection(scope, change)
    exact = scope.get('englishDrafts')
    if not selected and not exact:
        return
    from review import assemble
    if exact and (len(parts) != 1 or parts[0]['action'] != 'edit'):
        raise ValueError('英文草稿每段须作为一项完整回译')
    for part in parts:
        for variant in [part, *part['alternatives']]:
            row = dict(part, **variant)
            zh, _, en = assemble(change, [row], {row['key']: 'accept'})
            if exact and en != exact[str(change['id'])]:
                raise ValueError('回译擅自更改了英文草稿，已停止')
            if selected:
                lang, prefix, suffix = selected
                text = en if lang == 'en' else zh
                original = change['english' if lang == 'en' else 'before']
                if (text == original or len(text) < len(prefix)+len(suffix)
                        or not text.startswith(prefix) or not text.endswith(suffix)):
                    raise ValueError('候选未修改选区或改动了选区外的文字，已停止')
