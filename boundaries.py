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
                if scope.get('permissions',{}).get(str(change['id']),{}).get('placement'):
                    if len(parts)!=1 or zh!=change['before'] or en!=change['english']:
                        raise ValueError('图片位置调整必须保留中英文图注')
                    continue
                if (text == original or len(text) < len(prefix)+len(suffix)
                        or not text.startswith(prefix) or not text.endswith(suffix)):
                    raise ValueError('候选未修改选区或改动了选区外的文字，已停止')

                # A batch can include several separate selections on one row.
                item = next(p for p in scope['selection']['parts'] if p['id']==change['id'])
                raw = original.encode('utf-16-le')
                cursor = item['start']
                at = len(prefix)
                for segment in sorted(item.get('segments',[]), key=lambda p:p['start']):
                    if segment['start']>cursor:
                        gap = raw[2*cursor:2*segment['start']].decode('utf-16-le')
                        found = text.find(gap,at,len(text)-len(suffix))
                        if found<0:
                            raise ValueError('候选改动了两个选区之间的文字')
                        at = found+len(gap)
                    cursor = max(cursor,segment['end'])
