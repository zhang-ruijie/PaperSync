;(() => {
  if (embedded && !panelApi) return
  const menu = document.querySelector('.paperMenu')
  if (!menu) return
  const button = document.createElement('button')
  button.type = 'button'
  button.id = 'styleOpen'
  button.textContent = '写作参考'
  menu.insertBefore(button, menu.querySelector('hr'))
  const box = document.createElement('dialog')
  box.id = 'styleBox'
  box.setAttribute('aria-labelledby', 'styleHeading')
  box.innerHTML = `
    <style>
      #styleBox{width:min(610px,95vw);max-height:91dvh;overflow:auto;overscroll-behavior:contain;font-size:14px}
      #styleBox .styleRow{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      #styleBox .styleRow>strong{margin-right:auto}
      #styleHeading{font-size:17px}
      #styleBox :is(label,button){cursor:pointer}
      #styleBox input[type=checkbox]{accent-color:#202124;vertical-align:middle;margin:0 4px 2px 0}
      #styleBox :is(small,p){display:block;font-size:12px;line-height:1.6;color:var(--paper-muted);margin:6px 0 12px}
      #styleBox textarea{font:14px/1.6 system-ui;resize:vertical;width:100%;padding:9px;margin:6px 0 12px;min-height:54px;max-height:36vh}
      #styleBox .styleItem{margin-top:8px;padding:8px 10px;border:1px solid var(--paper-line);border-radius:10px}
      #styleBox .styleName{flex:1;min-width:85px;border:0;background:none;font:inherit;overflow:hidden;text-overflow:ellipsis}
      #styleBox .styleItem button{padding:4px 8px;font-size:12px;border:0;background:var(--paper-tint)}
      #styleBox .styleItem textarea{margin-bottom:2px}
      #styleBox .styleItem select{margin-top:7px;max-width:100%}
      #styleBox [role=status]{margin-right:auto;font-size:12px;color:var(--paper-muted);flex:1 1 125px;overflow-wrap:anywhere}
      #styleBox [role=status].problem{color:#ac382e}
      #styleBox footer{position:sticky;bottom:-20px;background:#fff;border-top:1px solid var(--paper-line);margin:14px -20px -20px;padding:12px 20px}
    </style>
    <div class="styleRow"><strong id="styleHeading">写作参考</strong>
      <label><input type="checkbox" id="styleEnable">本项目启用</label>
    </div>
    <p>启用后，新提交的双语任务会把偏好和勾选的节选发给 Codex，供它参考用词、句式和衔接。不会改变这次授权修改的范围。</p>
    <label>个人偏好
      <textarea id="stylePreference" rows="2" maxlength="240" spellcheck="false" placeholder="例如，英文使用主动语态，先说明问题，再引入方法。最多 240 字符。"></textarea>
    </label>
    <div class="styleRow"><strong>我的样文</strong>
      <input id="styleFile" type="file" accept=".pdf,.txt,.md,.tex" hidden>
      <button id="styleImport">导入论文</button><button id="stylePaste">粘贴节选</button>
    </div>
    <small>支持带文字的 PDF、TeX、Markdown 和 TXT，每份最多 12 MiB。仅在本机提取，PDF 最多读取前 40 页。可保存 8 份，同时选用 3 份，每份最多 1200 字符。</small>
    <div id="styleItems"></div>
    <small>保存前请核对节选，删去敏感信息。本机项目只保存样文名称、节选和偏好。停用或删除仅影响新任务，已提交的记录会保留。</small>
    <footer class="styleRow"><span role="status"></span><button id="styleCancel">取消</button><button id="styleSave">保存设置</button></footer>`
  document.body.append(box)
  const el = s => box.querySelector(s)
  const items = el('#styleItems'), enabled = el('#styleEnable'), preference = el('#stylePreference')
  const file = el('#styleFile'), message = el('[role=status]')
  let version, note = '', busy = false
  window.styleNote = () => note
  const selected = () => items.querySelectorAll('input[type=checkbox]:checked').length
  function status(detail = '', problem = false) {
    message.classList.toggle('problem', problem)
    message.textContent = detail || (enabled.checked ? '选用 ' + selected() + ' / 3 份' : '未启用 · 仅本机保存')
  }
  function lock(value) {
    busy = value
    box.querySelectorAll('input,textarea,select,button').forEach(n => {
      n.disabled = value || (n.id !== 'styleCancel' && version === undefined)
    })
    for (const name of ['#styleImport', '#stylePaste']) {
      el(name).disabled ||= items.childElementCount >= 8
    }
  }
  async function run(label, task) {
    if (busy) return
    lock(true)
    status(label)
    try { await task() }
    catch (e) { status(e.message || '请重新打开写作参考', true) }
    finally { lock(false) }
  }
  function add(sample, expand = false) {
    const row = document.createElement('div')
    row.className = 'styleItem'
    row.innerHTML = `
      <div class="styleRow">
        <label><input type="checkbox">选用</label>
        <input type="text" maxlength="100" class="styleName" aria-label="样文名称">
        <button class="stylePreview">预览</button><button class="styleRemove">删除</button>
      </div>
      <div class="styleBody">
        <select aria-label="选择原文片段" hidden></select>
        <textarea rows="6" spellcheck="false" aria-label="样文节选" maxlength="1200" placeholder="粘贴希望 Codex 参考的段落"></textarea>
      </div>`
    const name = row.querySelector('.styleName'), input = row.querySelector('input[type=checkbox]')
    const body = row.querySelector('.styleBody'), preview = row.querySelector('.stylePreview')
    const excerpt = row.querySelector('textarea'), select = row.querySelector('select')
    // Never insert file names or any sample text as markup.
    name.value = sample.name
    input.checked = !!sample.on
    const choices = sample.excerpts || [sample.text]
    excerpt.value = choices[0]
    if (choices.length > 1) {
      const labels = ['开头', '中段', '靠后']
      choices.forEach((_, i) => select.add(new Option(labels[i] + '节选', i)))
      select.hidden = false
      let previous = 0
      select.onchange = async () => {
        if (excerpt.value !== choices[previous] && !await confirmAction('更换片段会放弃本段的手动修改。继续吗？')) {
          select.value = previous
          return
        }
        previous = Number(select.value)
        excerpt.value = choices[previous]
      }
    }
    function show(on) {
      body.hidden = !on
      preview.setAttribute('aria-expanded', String(on))
      preview.textContent = on ? '收起' : '预览'
    }
    show(expand)
    preview.onclick = () => show(body.hidden)
    input.onchange = () => {
      if (selected() > 3) {
        input.checked = false
        return status('最多选用 3 份，请先取消一份', true)
      }
      status()
    }
    row.querySelector('.styleRemove').onclick = () => {
      row.remove()
      lock(false)
      status('已移除，保存后生效')
    }
    items.append(row)
    if (expand) row.scrollIntoView({block:'nearest'})
  }
  button.onclick = () => {
    if (busy || box.open) return
    box.showModal()
    run('正在读取本机设置…', async () => {
      const data = await call({style:{action:'get'}})
      version = data.rev
      note = data.note
      enabled.checked = data.enabled
      preference.value = data.preference
      data.samples.forEach(s => add(s))
      status()
    })
  }
  enabled.onchange = () => status()
  el('#styleImport').onclick = () => file.click()
  file.onchange = () => {
    const source = file.files[0]
    file.value = ''
    if (!source || busy) return
    if (source.size > 12 * 1024 * 1024) return status('请选择 12 MiB 以内的论文', true)
    run('正在本机提取节选…', async () => {
      const data = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(reader.result.split(',')[1])
        reader.onerror = reader.onabort = () => reject(Error('读取失败，请重新选择文件'))
        reader.readAsDataURL(source)
      })
      const sample = await call({style:{action:'extract', name:source.name, data}})
      add(sample, true)
      status('请核对节选，勾选并启用后用于修订')
    })
  }
  el('#stylePaste').onclick = () => {
    add({name:'节选 ' + (items.childElementCount + 1), text:''}, true)
    lock(false)
    items.lastChild.querySelector('textarea').focus()
    status('粘贴后请勾选需要的节选')
  }
  el('#styleSave').onclick = () => {
    const samples = Array.from(items.children, row => ({
      name:row.querySelector('.styleName').value,
      on:row.querySelector('input[type=checkbox]').checked,
      text:row.querySelector('textarea').value
    }))
    run('正在保存…', async () => {
      const data = await call({style:{action:'save', rev:version, samples, enabled:enabled.checked, preference:preference.value}})
      note = data.note
      box.close()
      msg(note || '写作参考已保存 · 未启用')
    })
  }
  el('#styleCancel').onclick = () => box.close()
  box.onkeydown = event => {
    // Keep settings shortcuts out of the manuscript editor.
    event.stopPropagation()
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
      event.preventDefault()
      if (!event.isComposing) el('#styleSave').click()
    }
  }
  box.oncancel = e => { if (busy) e.preventDefault() }
  box.onclose = () => {
    items.replaceChildren()
    version = undefined
    preference.value = ''
    enabled.checked = false
    file.value = ''
  }
})()
