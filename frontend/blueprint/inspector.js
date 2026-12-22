const zunNames = { knowledge: 'Знание', ability: 'Умение', skill: 'Навык' };
const field = (label, value) => (value ? `<span class="sub">${esc(label)}</span><p>${esc(value)}</p>` : '');
const messages = () => arr(data.interview?.messages ?? data.transcript);
const statusNames = {
  approved: 'Утверждено',
  needs_evidence: 'Нужны источники',
  rejected: 'Отклонено',
  changes_requested: 'Требует исправления',
  needs_review: 'На проверке',
  stale: 'Устарело',
  disputed: 'Спорно',
};
function resolveSource(id, map = data) {
  const sources = arr(map.sources);
  const s = sources.find((s) => (s.source_id ?? s.id) === id) || sources.find((s) => s.url === id);
  if (s?.snapshot_id && map.scout_snapshot_id && s.snapshot_id !== map.scout_snapshot_id) return null;
  return s;
}
function nodeStatus(n) {
  const ids = sourceIds(n);
  if (n.evidence_status === 'stale' || n.review_status === 'stale')
    return { cls: 'warn', text: 'Данные устарели' };
  if (n.review_status === 'rejected') return { cls: 'warn', text: 'Отклонено' };
  if (n.review_status === 'changes_requested') return { cls: 'warn', text: 'Требует исправления' };
  if (n.review_status === 'needs_evidence') return { cls: 'warn', text: 'Нужны источники' };
  if (n.review_status === 'approved' && !isExample()) return { cls: 'ok', text: 'Утверждено' };
  if (!ids.length || !ids.some((id) => resolveSource(id)))
    return { cls: 'warn', text: 'Нужны источники' };
  return { cls: '', text: 'На проверке' };
}
function external(url) {
  try {
    const u = new URL(url);
    if (['https:', 'http:'].includes(u.protocol))
      return `<a href="${esc(u.href)}" target="_blank" rel="noopener noreferrer">Открыть источник ↗</a>`;
  } catch {}
  return '<span class="muted">Ссылка отсутствует</span>';
}
function sourceCard(s, id, compact = false) {
  if (!s)
    return `<div class="box"><b>Запись недоступна</b><p>${esc(id)}</p>${String(id).startsWith('http') ? external(id) : 'Ссылка недоступна'}</div>`;
  const title = s.title || s.name || s.source || id;
  const type =
    { vacancy: 'Вакансия', discussion: 'Обсуждение', synthetic: 'Учебный источник' }[
      s.source_type || s.type
    ] ||
    s.type ||
    'Источник';
  const quote = s.quote || s.fragment || s.text || s.responsibilities || s.description;
  const content = `<small>${esc(type)} · ${esc(id)}</small>
 ${quote ? `<blockquote>${esc(quote)}</blockquote>` : '<p>Фрагмент не сохранён</p>'}
 ${s.source_version ? `<p class="muted">Версия источника · ${esc(s.source_version)}</p>` : ''}
 ${['unavailable', 'broken', 'removed'].includes(s.status) || s.available === false ? '<span class="muted">Ссылка недоступна</span>' : external(s.url || s.source_url)}
 ${arr(s.answers)
   .map((a) => field('Ответ', a?.text || a?.body || a))
   .join('')}`;
  return compact
    ? `<details><summary>${esc(title)}</summary>${content}</details>`
    : `<div class="box"><b>${esc(title)}</b><br>${content}</div>`;
}

function nodeSource(n, id, compact) {
  const s = resolveSource(id);
  const proof = arr(n.manual_evidence).find((v) => v.source_id === id);
  if (!proof) return sourceCard(s, id, compact);
  const verified =
    s &&
    s.source_version === proof.source_version &&
    s.snapshot_id === proof.snapshot_id &&
    String(s.text).includes(proof.quote);
  if (!verified)
    return '<div class="box warn">Цитата не совпадает с версией источника. Нужна проверка.</div>';
  return (
    sourceCard({ ...s, quote: proof.quote }, id, compact) + '<small>Выбрано вручную · На проверке</small>'
  );
}
function linkSource() {
  const sources = arr(data.sources);
  modal(
    'Привязать источник Scout',
    `<p>${esc(chosen.title)}</p>
 <label>Запись снимка<select id="record">${sources.map((s, i) => `<option value="${i}">${i + 1}. ${esc(s.title || s.name || s.source_id)}</option>`).join('')}</select></label>
 <div class="snippet box" id="original"></div><p class="muted">Скопируйте дословный фрагмент, который подтверждает действие. Проверьте, что источник описывает именно эту работу.</p>
 <label>Точная цитата<textarea id="quote"></textarea></label>
 ${btn('verify', 'Сверить и привязать', '', 'primary')}`,
  );
  $('record').onchange = () => {
    $('original').textContent = sources[Number($('record').value)].text || '';
    $('quote').value = '';
  };
  $('record').onchange();
}
async function verify() {
  const s = data.sources[Number($('record').value)],
    quote = $('quote').value.trim();
  if (!quote || !s.text?.includes(quote)) throw Error('Цитата должна дословно совпадать с текстом записи.');
  const ref = {
    source_id: s.source_id,
    source_version: s.source_version,
    snapshot_id: data.scout_snapshot_id,
  };
  const fresh = await api(query('/scout/corpus/source', { profession: data.profession, ...ref }));
  if (
    fresh.source_version !== ref.source_version ||
    fresh.source_id !== ref.source_id ||
    fresh.snapshot_id !== ref.snapshot_id ||
    fresh.provenance !== 'real' ||
    fresh.text !== s.text ||
    s.snapshot_id !== ref.snapshot_id
  )
    throw Error('Запись и версия в Scout не совпадают.');
  const raw = data.nodes.find((n) => n.id === chosen.id);
  const evidence = { ...raw.evidence, evidence_source_ids: [...new Set([...sourceIds(raw), s.source_id])] };
  const manual_evidence = [
    ...arr(raw.manual_evidence).filter((x) => x.source_id !== s.source_id),
    { ...ref, quote, origin: 'manual', review_status: 'needs_review' },
  ];
  const update = { evidence, manual_evidence, review_status: 'needs_review' };
  Object.assign(raw, update);
  Object.assign(chosen, update);
  data.edit_kind = 'edited';
  dirty = true;
  $('dialog').close();
  draw();
  inspect();
  toast('Цитата сверена со снимком. Связь ждёт проверки.');
}
function interviewBlock(n) {
  const list = messages(),
    ids = messageIds(n),
    quotes = arr(n.evidence?.quotes);
  const mode = data.interview?.mode;
  const label =
    mode === 'synthetic'
      ? 'Синтетическое интервью'
      : mode === 'manual' || mode === 'human'
        ? 'Интервью · ручной ввод'
        : isExample()
          ? 'Учебное интервью'
          : 'Интервью';
  const rows = ids
    .map((id, i) => {
      const at = list.findIndex((m) => m.id === id),
        m = list[at];
      if (m?.stale) return field(id, 'Фрагмент интервью устарел');
      const q = list[at - 1],
        question = q && ['interviewer', 'user'].includes(q.speaker ?? q.role);
      const text = m?.text || m?.content || quotes[i];
      return `${question ? field('Вопрос · ' + q.id, q.text || q.content) : ''}${field((m?.speaker === 'interviewer' ? 'Вопрос' : m?.speaker === 'persona' ? 'Ответ персоны' : 'Реплика') + ' · ' + id, text || 'Фрагмент интервью недоступен')}`;
    })
    .join('');
  return rows || quotes.length
    ? `<details open><summary>${esc(label)}</summary>${rows || quotes.map((q) => field('Цитата без ID', q)).join('')}</details>`
    : '<p class="muted">Реплика интервью не привязана</p>';
}
function zunPanel(n) {
  const rows = links(n.id);
  return `<section><div class="row between"><h3>${icon('book')} Связанные ЗУН <small>${rows.length}</small></h3><div class="row">${!offline ? btn('suggestZun', 'Предложить ЗУН', n.id, 'minor') : ''}${btn('addZ', '＋ Добавить', n.id, 'minor')}</div></div>
 <p class="muted-note">ЗУН — это знания, умения и навыки, без которых действие не выполнить. Можно добавить вручную или нажать «Предложить ЗУН»: агент подберёт формулировки по фактам снимка, а вы проверите, отредактируете и утвердите их.</p>
 ${rows.length ? '' : '<p class="muted">Связанные ЗУН пока не добавлены</p>'}
 ${rows
   .map((l) => {
     const z = arr(data.zun_items).find((v) => v.id === l.zun_id);
     if (!z) return `<div class="box warn">Связь ${esc(l.id)}: не найден ЗУН ${esc(l.zun_id)}</div>`;
     const related = arr(data.action_zun_links).filter(
       (r) => r.zun_id === z.id && r.action_id !== n.id && nodes.has(r.action_id),
     );
     const k = Object.hasOwn(zunNames, z.kind) ? z.kind : 'other';
     const origin =
       l.origin === 'manual'
         ? 'Внесено вручную'
         : l.origin === 'agent'
           ? 'Предложено агентом'
           : 'Происхождение не указано';
     return `<details class="zun" data-link="${esc(l.id)}" ${view.expanded.includes(l.id) ? 'open' : ''}>
   <summary><span class="tag ${k}">${esc(zunNames[k] || z.kind)}</span><small>${esc(z.id)}</small><b>${esc(z.description || z.title)}</b></summary>
   ${field('Почему нужно', l.rationale || 'Обоснование не указано')}
   ${field('Как проверить', z.assessment || l.assessment || 'Способ проверки не указан')}
   <small>${origin} · ${esc(statusNames[l.review_status] || 'На проверке')}</small>
   ${field('Предложение агента', l.expert_review?.verdict || l.expert_review?.status || (l.origin === 'agent' ? 'Предложено агентом' : 'Ручная формулировка'))}
   ${field('Решение методолога', statusNames[l.review_status] || 'На проверке')}
   ${field('Комментарий методолога', l.review_comment)}
   ${field('Автор решения', [l.review_author, l.reviewed_at, l.reviewed_version !== undefined ? 'версия ' + l.reviewed_version : ''].filter(Boolean).join(' · '))}
   <div class="row" style="flex-wrap:wrap">${btn('reviewZun', 'Утвердить', l.id, 'minor')}${btn('changesZun', 'На доработку', l.id, 'minor')}${btn('editZun', 'Редактировать ЗУН', l.id, 'minor')}${btn('unlinkZun', 'Удалить ЗУН', l.id, 'minor')}${btn('jump', 'К действию', n.id, 'minor')}</div>
   ${related.length ? '<span class="sub">Также требуется для</span>' + related.map((r) => btn('select', nodes.get(r.action_id).title, r.action_id, 'item')).join('') : ''}
   </details>`;
   })
   .join('')}</section>`;
}
function connectionsSection(n) {
  const list = arr(data.connections).filter((c) => c.from === n.id || c.to === n.id);
  return `<section><h3>${icon('branch')} Связи · ${list.length}</h3>
 <p class="muted">Потяните за кружок справа на карточке к любому другому блоку, чтобы провести связь. Нажмите на линию или кнопку, чтобы удалить.</p>
 ${list
   .map((c) => {
     const out = c.from === n.id;
     const other = nodes.get(out ? c.to : c.from);
     if (!other) return '';
     return `<div class="row between"><button class="item" data-do="jump" data-id="${esc(other.id)}">${esc((out ? '→ ' : '← ') + other.title)}</button>${btn('unlink', 'Удалить', c.id, 'minor')}</div>`;
   })
   .join('')}</section>`;
}
function inspect() {
  const n = chosen,
    ids = sourceIds(n),
    status = nodeStatus(n);
  const expert = n.expert ?? n.expert_review;
  const notes = [
    ...arr(n.review_notes),
    ...arr(data.quality_review?.issues)
      .filter((x) => x?.node_id === n.id)
      .map((x) => x.message),
  ];
  const role = n.depth === 3;
  const unresolved = arr(data.action_zun_links).filter((l) => nodes.get(l.action_id)?.kind !== 'action');
  $('info').innerHTML =
    `<div class="row"><span class="chip">${esc(n.id)} · ${labels[n.depth]}</span><span class="chip ${status.cls}">${status.text}</span></div>
 <h2>${esc(n.title)}</h2>
 ${unresolved.length ? `<div class="box warn">Нет действия для связей ЗУН: ${esc(unresolved.map((l) => l.id).join(', '))}</div>` : ''}
 ${field('Контекст', n.context || n.situation)}
 ${field('Ожидаемый результат', n.expected_result || n.result)}
 ${field('Инструмент', n.tool || n.tools)}
 ${role ? zunPanel(n) : `<section><h3>${icon('branch')} ${columns[n.depth + 1]} · ${n.children.length}</h3>${n.children.map((c) => btn('jump', c.title, c.id, 'item')).join('') || '<p class="muted">Ветвь пока не заполнена. Перетащите блок из панели или нажмите «＋ Узел».</p>'}</section>
 <section><h3>${icon('book')} ЗУН</h3><p class="muted">ЗУН привязываются к действию. Нажмите кнопку и выберите действие.</p>${btn('addZ', '＋ Добавить ЗУН', '', 'minor')}</section>`}
 ${btn('editNode', 'Редактировать узел', '', 'minor')}
 ${n.depth > 0 ? btn('moveNode', 'Переместить…', '', 'minor') : ''}
 ${lastStructuralUndo ? btn('undoMove', 'Отменить перенос', '', 'minor') : ''}
 ${connectionsSection(n)}
 <section><h3>${icon('source')} ${role ? 'Почему это действие в карте' : 'Обоснование'}</h3>
 ${ids.length ? ids.map((id, i) => nodeSource(n, id, ids.length > 1 || i > 0)).join('') : '<p class="muted">Источник не указан</p>'}
 ${role && arr(data.sources).some((s) => s.source_version) && data.scout_snapshot_id && !offline ? btn('linkSource', 'Привязать цитату Scout', '', 'minor') : ''}
 ${interviewBlock(n)}</section>
 <section><h3>Проверка качества</h3>
 ${field('Оценка эксперта', [typeof expert === 'string' ? expert : expert?.verdict || expert?.status, expert?.reason || n.expert_reason].filter(Boolean).join(' · ') || 'Нет заключения')}
 ${field('Решение методолога', statusNames[n.review_status] || 'Решения пока нет')}
 ${field('Комментарий методолога', n.review_comment)}
 ${field('Автор решения', [n.review_author, n.reviewed_at, n.reviewed_version !== undefined ? 'версия ' + n.reviewed_version : ''].filter(Boolean).join(' · '))}
 ${notes.map((t) => field('Замечание', t)).join('')}
 <div class="row">${btn('reviewNode', 'Утвердить', n.id, 'minor')}${btn('requestChanges', 'Требует исправления', n.id, 'minor')}${n.depth > 0 ? btn('deleteNode', 'Удалить узел', '', 'minor') : ''}${btn('center', 'К выбранному')}</div></section>`;
  $('info').scrollTop = 0;
  $('info')
    .querySelectorAll('[data-link]')
    .forEach(
      (el) =>
        (el.ontoggle = () => {
          if (!el.isConnected) return;
          const set = new Set(view.expanded);
          if (el.open) set.add(el.dataset.link);
          else set.delete(el.dataset.link);
          view.expanded = [...set];
          remember();
        }),
    );
}
function addZ(actionId) {
  const options = [...nodes.values()].filter((n) => n.depth === 3);
  if (!options.length) {
    modal(
      'Сначала добавьте действие',
      '<p>ЗУН привязываются к действию. Сейчас в карте нет действий — создайте действие, затем добавьте ЗУН.</p>' +
        btn('block:action', 'Добавить действие', '', 'primary'),
    );
    return;
  }
  const wanted = actionId ? nodes.get(actionId) : null;
  const target =
    wanted?.depth === 3
      ? wanted
      : chosen.depth === 3
        ? chosen
        : options.find((a) => links(a.id).length) || options[0];
  modal(
    'Добавить ЗУН',
    `<label>Действие<select id="zAction">${options
      .map(
        (a) =>
          `<option value="${esc(a.id)}" ${a.id === target.id ? 'selected' : ''}>${esc(a.id)} · ${esc(a.title)}</option>`,
      )
      .join('')}</select></label>
 <label>Тип<select id="kind">${Object.entries(zunNames)
   .map(([v, t]) => `<option value="${v}">${t}</option>`)
   .join('')}</select></label>
 <label>Формулировка<textarea id="description"></textarea></label>
 <label>Почему нужно для действия<textarea id="rationale"></textarea></label>
 <label>Как проверить<textarea id="assessment"></textarea></label>
 <p class="muted">Связь появится в текущей карте со статусом «На проверке». Для записи версии нажмите «Сохранить».</p>
 ${btn('attach', 'Добавить к действию', '', 'primary')}`,
  );
}
function attach() {
  const [description, rationale, assessment] = ['description', 'rationale', 'assessment'].map((id) =>
    $(id).value.trim(),
  );
  if (!description || !rationale || !assessment)
    throw Error('Заполните формулировку, обоснование и способ проверки.');
  const actionId = $('zAction')?.value || chosen.id;
  const action = nodes.get(actionId);
  if (!action || action.depth !== 3) throw Error('ЗУН можно привязать только к действию.');
  const id = crypto.randomUUID().slice(0, 12);
  (data.zun_items ??= []).push({ id: 'Z-' + id, kind: $('kind').value, description, assessment });
  (data.action_zun_links ??= []).push({
    id: 'AZ-' + id,
    zun_id: 'Z-' + id,
    action_id: actionId,
    rationale,
    assessment,
    origin: 'manual',
    review_status: 'needs_review',
  });
  data.edit_kind = 'edited';
  dirty = true;
  view.expanded.push('AZ-' + id);
  remember();
  $('dialog').close();
  if (chosen.id !== actionId) select(actionId);
  else {
    draw();
    inspect();
  }
  const el = $('info').querySelector(`[data-link="AZ-${id}"]`);
  if (el) {
    el.open = true;
    el.scrollIntoView({ block: 'nearest' });
  }
}
function editNode() {
  const n = chosen;
  const lockedRoot = n.depth === 0 && Boolean(data.research_id);
  modal(
    'Редактировать · ' + labels[n.depth],
    `${n.depth === 0 ? `<p class="muted">${lockedRoot ? 'Название профессии задаётся исследованием.' : 'Это ваша карта с нуля — название профессии можно изменить.'}</p>` : ''}
 <label>Название<textarea id="eTitle" ${lockedRoot ? 'readonly' : ''}>${esc(n.title)}</textarea></label>
 <label>Контекст<textarea id="eContext">${esc(n.context || '')}</textarea></label>
 <label>Ожидаемый результат<input id="eResult" value="${esc(n.expected_result || n.result || '')}"></label>
 <label>Инструмент<input id="eTool" value="${esc(n.tool || n.tools || '')}"></label>
 ${btn('saveNode', 'Сохранить изменения', '', 'primary')}`,
  );
}
function saveNode() {
  const title = chosen.depth === 0 && data.research_id ? chosen.title : $('eTitle').value.trim();
  if (!title) throw Error('Название не может быть пустым.');
  const update = {
    title,
    context: $('eContext').value.trim(),
    expected_result: $('eResult').value.trim(),
    tool: $('eTool').value.trim(),
  };
  const changed = Object.keys(update).some((k) => (chosen[k] || '') !== update[k]);
  if (changed && chosen.review_status === 'approved') {
    update.review_status = 'needs_review';
    update.review_comment = 'Текст изменён после утверждения — требуется повторная проверка.';
    update.reviewed_at = new Date().toISOString();
  } else if (chosen.review_status === 'needs_evidence') update.review_status = 'needs_review';
  Object.assign(chosen, update);
  const raw = data.nodes.find((x) => x.id === chosen.id);
  if (raw) Object.assign(raw, update);
  if (chosen.depth === 0 && !data.research_id) {
    data.profession = title;
    chosen.title = title;
    if (raw) raw.title = title;
    $('title').textContent = title;
    persistBlank();
  }
  data.edit_kind = 'edited';
  dirty = true;
  $('dialog').close();
  draw();
  layout();
  inspect();
  fit();
  toast('Узел обновлён. Не забудьте сохранить карту.');
}
function moveNode() {
  const n = chosen;
  if (n.depth === 0) throw Error('Профессия — корень карты, её нельзя переместить.');
  const need = n.depth - 1;
  const parents = data.nodes.map((x) => nodes.get(x.id)).filter((p) => p && p.depth === need);
  const current = n.parent_id;
  modal(
    'Переместить узел',
    `<p class="muted">Узел <b>${esc(n.title)}</b> переносится к родителю уровня «${esc(labels[need])}». ID узла, его потомки, ЗУН и связи сохранятся.</p>
 <label>Новый родитель<select id="moveParent" onchange="moveParentChanged()">${parents
   .map(
     (p) =>
       `<option value="${esc(p.id)}" ${p.id === current ? 'selected' : ''}>${esc(labels[p.depth])} · ${esc(p.title)}</option>`,
   )
   .join('')}</select></label>
 <label>Позиция среди детей<select id="movePos"></select></label>
 ${btn('applyMove', 'Переместить', '', 'primary')}`,
  );
  moveParentChanged();
}
function moveParentChanged() {
  const n = chosen;
  const parent = nodes.get($('moveParent')?.value);
  const pos = $('movePos');
  if (!parent || !pos) return;
  const kids = parent.children.filter((c) => c.id !== n.id);
  pos.innerHTML =
    kids
      .map(
        (k, i) =>
          `<option value="${i}">Перед: ${esc(k.title.length > 46 ? k.title.slice(0, 45) + '…' : k.title)}</option>`,
      )
      .join('') + `<option value="${kids.length}" selected>В конец</option>`;
}
function applyMove() {
  const n = chosen;
  const parent = nodes.get($('moveParent')?.value);
  if (!parent) throw Error('Выберите родителя.');
  const position = Number($('movePos')?.value ?? 0);
  $('dialog').close();
  if (!reparentNode(n, parent, position)) return;
  toast(
    `«${n.title}» перемещён в «${parent.title}». Отменить перенос можно кнопкой «Отменить перенос» в инспекторе.`,
  );
}
function markdown() {
  const all = [...nodes.values()];
  const actions = all.filter((n) => n.kind === 'action');
  const actionsWithZun = actions.filter((n) => links(n.id).length).length;
  const approved = all.filter((n) => n.review_status === 'approved').length;
  const changes = all.filter((n) => n.review_status === 'changes_requested').length;
  const needsReview = all.filter((n) => n.review_status === 'needs_review' || n.review_status === 'needs_evidence').length;
  const rejected = all.filter((n) => n.review_status === 'rejected').length;
  const linksAll = arr(data.action_zun_links);
  const pendingLinks = linksAll.filter((l) => l.review_status !== 'approved').length;
  const strings = (value) =>
    arr(value)
      .map((v) => (typeof v === 'string' ? v : v?.question || v?.text || ''))
      .map((v) => v.trim())
      .filter(Boolean);
  const openQuestions = [
    ...new Set([...strings(data.methodologist_questions), ...all.flatMap((n) => [...strings(n.gaps), ...strings(n.hypotheses)])]),
  ];
  const lines = [
    '# ' + data.profession,
    '',
    'Версия ' +
      data.version +
      ' · ' +
      (isExample() ? 'Учебный пример' : data.interview?.mode || 'Карта деятельности'),
    'Исследование: ' + (data.research_id || 'не указано'),
    'Снимок исследования: ' + (data.snapshot_id || 'не указан'),
    'Снимок Scout: ' + (data.scout_snapshot_id || 'не указан'),
    '',
    '## Паспорт качества',
    `Узлов: ${all.length} (действий: ${actions.length}, из них с ЗУН: ${actionsWithZun})`,
    `Утверждено: ${approved} · на проверке: ${needsReview} · требует исправления: ${changes} · отклонено: ${rejected}`,
    `ЗУН: ${arr(data.zun_items).length} · связей действие→ЗУН: ${linksAll.length} (ждут решения: ${pendingLinks})`,
    `Реплик интервью: ${messages().length} · источников: ${arr(data.sources).length}`,
    data.edit_kind === 'edited' ? 'Версия отредактирована методологом' : 'Версия собрана автоматически / черновик',
    data.quality_review
      ? `Серверная проверка: ${data.quality_review.status || '—'} · замечаний: ${data.quality_review.issues_count ?? arr(data.quality_review.issues).length} · спорных: ${arr(data.quality_review.contested).length}`
      : '',
  ];
  function visit(n) {
    lines.push(
      '',
      '#'.repeat(n.depth + 2) + ' ' + n.id + ' · ' + n.title,
      nodeStatus(n).text,
      n.context,
      n.expected_result || n.result,
    );
    for (const id of sourceIds(n)) {
      const s = resolveSource(id);
      lines.push(
        'Источник ' + id,
        s?.source_version,
        arr(n.manual_evidence).find((v) => v.source_id === id)?.quote ||
          s?.quote ||
          s?.text ||
          'Фрагмент недоступен',
        s?.url,
      );
    }
    messageIds(n).forEach((id, i) =>
      lines.push('Интервью ' + id, messages().find((m) => m.id === id)?.text || n.evidence?.quotes?.[i]),
    );
    for (const l of links(n.id)) {
      const z = arr(data.zun_items).find((z) => z.id === l.zun_id);
      lines.push(
        '**' + (zunNames[z?.kind] || l.zun_id) + '** ' + (z?.description || 'ЗУН не найден'),
        l.rationale,
        z?.assessment,
        statusNames[l.review_status],
      );
      if (l.review_comment) lines.push('Комментарий методолога к ЗУН: ' + l.review_comment);
      if (l.review_author)
        lines.push(
          'Автор решения по ЗУН: ' +
            [l.review_author, l.reviewed_at, l.reviewed_version !== undefined ? 'версия ' + l.reviewed_version : '']
              .filter(Boolean)
              .join(' · '),
        );
    }
    const expert = n.expert_review ?? n.expert;
    if (expert)
      lines.push(
        'Оценка эксперта: ' +
          (typeof expert === 'string'
            ? expert
            : [expert.verdict || expert.status, expert.reason || expert.summary].filter(Boolean).join(' · ')),
      );
    if (n.review_comment) lines.push('Комментарий методолога: ' + n.review_comment);
    if (n.review_author || n.reviewed_at || n.reviewed_version !== undefined)
      lines.push(
        'Автор решения: ' +
          [n.review_author, n.reviewed_at, n.reviewed_version !== undefined ? 'версия ' + n.reviewed_version : '']
            .filter(Boolean)
            .join(' · '),
      );
    n.children.forEach(visit);
  }
  visit(root);
  if (openQuestions.length) lines.push('', '## Открытые вопросы', ...openQuestions.map((t) => '- ' + t));
  return lines.filter(Boolean).join('\n\n').replaceAll('<', '&lt;');
}

let reviewDraft = null;
const reviewOptions = (current) =>
  [
    ['approved', 'Утверждено'],
    ['changes_requested', 'Требует исправления'],
    ['needs_review', 'На проверке'],
  ]
    .map(
      ([v, t]) =>
        `<option value="${v}" ${(current || 'needs_review') === v ? 'selected' : ''}>${t}</option>`,
    )
    .join('');

function expertSummary(item) {
  const e = item?.expert_review ?? item?.expert;
  if (!e) return '';
  if (typeof e === 'string') return e;
  return [e.verdict || e.status, e.reason || e.summary, e.model, e.source]
    .filter(Boolean)
    .join(' · ');
}

function rememberAuthor(author) {
  try {
    if (author && author !== 'Методолог') localStorage.setItem('modeus:author', author);
  } catch {}
}

function openNodeReview(preset) {
  const n = chosen;
  reviewDraft = { kind: 'node', id: n.id };
  modal(
    'Решение методолога · ' + labels[n.depth],
    `<p><b>${esc(n.id)} · ${esc(n.title)}</b></p>
 ${field('Машинная оценка эксперта', expertSummary(n) || 'Нет заключения')}
 <label>Статус<select id="rStatus">${reviewOptions(preset || n.review_status)}</select></label>
 <label>Комментарий методолога<textarea id="rComment" placeholder="Что проверить или исправить">${esc(n.review_comment || n.review_notes?.join('; ') || '')}</textarea></label>
 <label>Автор решения<input id="rAuthor" value="${esc(n.review_author || readLocal('modeus:author') || 'Методолог')}"></label>
 <p class="muted">Решение попадёт в черновик и сохранится в следующей версии. Формулировка и цитаты не меняются.</p>
 ${btn('applyNodeReview', 'Сохранить решение', '', 'primary')}`,
  );
}

function applyNodeReview() {
  if (reviewDraft?.kind !== 'node') throw Error('Решение не выбрано.');
  const raw = data.nodes.find((x) => x.id === reviewDraft.id);
  if (!raw) throw Error('Узел не найден.');
  const status = $('rStatus').value;
  const comment = $('rComment').value.trim();
  const author = $('rAuthor').value.trim() || 'Методолог';
  if (status === 'changes_requested' && !comment)
    throw Error('Опишите, что именно нужно исправить.');
  if (!raw.expert_review && (raw.expert || raw.expert_reason))
    raw.expert_review = raw.expert ?? { verdict: raw.expert_reason };
  Object.assign(raw, {
    review_status: status,
    review_comment: comment,
    review_author: author,
    reviewed_at: new Date().toISOString(),
    reviewed_version: data.version || 0,
  });
  Object.assign(chosen, raw);
  data.edit_kind = 'edited';
  rememberAuthor(author);
  dirty = true;
  reviewDraft = null;
  $('dialog').close();
  draw();
  inspect();
  remember();
  toast('Решение методолога сохранено. Сохраните версию карты.');
}

function openLinkReview(linkId, preset) {
  const l = arr(data.action_zun_links).find((x) => x.id === linkId);
  if (!l) throw Error('Связь ЗУН не найдена.');
  const z = arr(data.zun_items).find((x) => x.id === l.zun_id) || {};
  reviewDraft = { kind: 'link', id: linkId };
  modal(
    'Решение по связи ЗУН',
    `<p><b>${esc(zunNames[z.kind] || z.kind || 'ЗУН')} · ${esc(z.description || l.zun_id)}</b></p>
 ${field('Предложение агента', l.expert_review?.verdict || l.expert_review?.status || l.expert_review?.reason || (l.origin === 'agent' ? 'Предложено агентом' : 'Внесено вручную'))}
 ${field('Текущее решение', statusNames[l.review_status] || 'На проверке')}
 <label>Статус<select id="rStatus">${reviewOptions(preset || l.review_status)}</select></label>
 <label>Комментарий методолога<textarea id="rComment" placeholder="Что проверить или исправить">${esc(l.review_comment || '')}</textarea></label>
 <label>Автор решения<input id="rAuthor" value="${esc(l.review_author || readLocal('modeus:author') || 'Методолог')}"></label>
 <p class="muted">Решение относится только к связи <b>${esc(l.id)}</b> действия «${esc(nodes.get(l.action_id)?.title || l.action_id)}».</p>
 ${btn('applyLinkReview', 'Сохранить решение', '', 'primary')}`,
  );
}

function applyLinkReview() {
  if (reviewDraft?.kind !== 'link') throw Error('Решение не выбрано.');
  const l = arr(data.action_zun_links).find((x) => x.id === reviewDraft.id);
  if (!l) throw Error('Связь ЗУН не найдена.');
  const status = $('rStatus').value;
  const comment = $('rComment').value.trim();
  const author = $('rAuthor').value.trim() || 'Методолог';
  if (status === 'changes_requested' && !comment)
    throw Error('Опишите, что именно нужно исправить.');
  if (!l.expert_review && (l.expert || l.expert_reason))
    l.expert_review = l.expert ?? { verdict: l.expert_reason };
  Object.assign(l, {
    review_status: status,
    review_comment: comment,
    review_author: author,
    reviewed_at: new Date().toISOString(),
    reviewed_version: data.version || 0,
  });
  data.edit_kind = 'edited';
  rememberAuthor(author);
  dirty = true;
  reviewDraft = null;
  $('dialog').close();
  draw();
  inspect();
  remember();
  toast('Решение по связи ЗУН сохранено. Сохраните версию карты.');
}

function editZun(linkId) {
  const l = arr(data.action_zun_links).find((x) => x.id === linkId);
  const z = arr(data.zun_items).find((x) => x.id === l?.zun_id);
  if (!l || !z) throw Error('ЗУН не найден.');
  reviewDraft = { kind: 'zun', id: linkId };
  const affected = arr(data.action_zun_links).filter(
    (x) => x.zun_id === z.id && x.review_status === 'approved',
  ).length;
  modal(
    'Редактировать ЗУН',
    `<label>Тип<select id="ezKind">${Object.entries(zunNames)
      .map(
        ([v, t]) =>
          `<option value="${v}" ${z.kind === v ? 'selected' : ''}>${t}</option>`,
      )
      .join('')}</select></label>
 <label>Формулировка<textarea id="ezDescription">${esc(z.description || z.title || '')}</textarea></label>
 <label>Почему нужно для действия<textarea id="ezRationale">${esc(l.rationale || '')}</textarea></label>
 <label>Как проверить<textarea id="ezAssessment">${esc(z.assessment || l.assessment || '')}</textarea></label>
 <p class="muted">${affected ? `Изменится ЗУН: ${affected} утверждённых связей вернутся на проверку.` : 'Связь ЗУН останется на проверке.'} Исходная формулировка сохранится в предыдущей версии карты.</p>
 ${btn('applyZunEdit', 'Сохранить ЗУН', '', 'primary')}`,
  );
}

function applyZunEdit() {
  if (reviewDraft?.kind !== 'zun') throw Error('Редактирование не выбрано.');
  const l = arr(data.action_zun_links).find((x) => x.id === reviewDraft.id);
  const z = arr(data.zun_items).find((x) => x.id === l?.zun_id);
  if (!l || !z) throw Error('ЗУН не найден.');
  const kind = $('ezKind').value;
  const description = $('ezDescription').value.trim();
  const rationale = $('ezRationale').value.trim();
  const assessment = $('ezAssessment').value.trim();
  if (!description || !rationale || !assessment)
    throw Error('Заполните формулировку, обоснование и способ проверки.');
  const changed =
    z.kind !== kind ||
    (z.description || z.title || '') !== description ||
    (l.rationale || '') !== rationale ||
    (z.assessment || l.assessment || '') !== assessment;
  if (!changed) {
    reviewDraft = null;
    $('dialog').close();
    toast('Изменений нет.');
    return;
  }
  z.kind = kind;
  z.description = description;
  z.assessment = assessment;
  l.rationale = rationale;
  l.assessment = assessment;
  const now = new Date().toISOString();
  let reset = 0;
  for (const link of arr(data.action_zun_links)) {
    if (link.zun_id !== z.id) continue;
    if (link.review_status === 'approved' || link.review_status === 'changes_requested') {
      reset += 1;
      if (link.review_status === 'approved') {
        link.review_status = 'needs_review';
        link.review_comment = 'Изменено после утверждения — требуется повторная проверка.';
        link.reviewed_at = now;
        link.reviewed_version = data.version || 0;
        link.review_comment = 'Изменено после утверждения — требуется повторная проверка.';
      }
    }
  }
  data.edit_kind = 'edited';
  dirty = true;
  reviewDraft = null;
  $('dialog').close();
  draw();
  inspect();
  remember();
  toast('ЗУН обновлён.' + (reset ? ` Связей возвращено на проверку: ${reset}.` : ''));
}

function subtreeIds(n) {
  const out = [];
  const walk = (node) => {
    out.push(node.id);
    for (const child of node.children) walk(child);
  };
  if (n) walk(n);
  return out;
}

function deleteNode() {
  const n = chosen;
  if (n.depth === 0) throw Error('Нельзя удалить профессию — это корень карты.');
  const ids = subtreeIds(n);
  const idSet = new Set(ids);
  const descendants = ids.filter((id) => id !== n.id);
  const linksCount = arr(data.action_zun_links).filter((l) => idSet.has(l.action_id)).length;
  const connCount = arr(data.connections).filter((c) => idSet.has(c.from) || idSet.has(c.to)).length;
  modal(
    'Удалить узел',
    `<p>Будет удалён узел <b>${esc(labels[n.depth])} · ${esc(n.title)}</b>.</p>
 ${
   descendants.length
     ? `<div class="box warn">Вместе с ним удалятся вложенные узлы (${descendants.length}):<ul>${descendants
         .slice(0, 30)
         .map((id) => `<li>${esc(labels[nodes.get(id)?.depth ?? 0])} · ${esc(nodes.get(id)?.title || id)}</li>`)
         .join('')}${descendants.length > 30 ? '<li>…</li>' : ''}</ul></div>`
     : '<p class="muted">Узел без потомков.</p>'
 }
 ${linksCount || connCount ? `<p class="muted">Также будут удалены связи ЗУН: ${linksCount}, произвольные связи: ${connCount}.</p>` : ''}
 <p class="muted">Удаление попадёт в черновик и станет необратимым после сохранения версии.</p>
 <div class="row">${btn('confirmDelete', 'Удалить', '', 'primary')}${btn('close', 'Отмена', '', 'minor')}</div>`,
  );
}

function confirmDelete() {
  const n = chosen;
  if (!n || n.depth === 0) throw Error('Нельзя удалить корень карты.');
  const idSet = new Set(subtreeIds(n));
  const parent = nodes.get(n.parent_id) || root;
  data.nodes = data.nodes.filter((x) => !idSet.has(x.id));
  data.connections = arr(data.connections).filter(
    (c) => !idSet.has(c.from) && !idSet.has(c.to),
  );
  const removedZun = new Set();
  data.action_zun_links = arr(data.action_zun_links).filter((l) => {
    if (!idSet.has(l.action_id)) return true;
    removedZun.add(l.zun_id);
    return false;
  });
  const stillUsed = new Set(arr(data.action_zun_links).map((l) => l.zun_id));
  data.zun_items = arr(data.zun_items).filter((z) => !removedZun.has(z.id) || stillUsed.has(z.id));
  for (const id of idSet) {
    if (data.positions) delete data.positions[id];
    if (view.positions) delete view.positions[id];
  }
  view.expanded = arr(view.expanded).filter((id) => !idSet.has(id));
  const parentId = parent?.id || root.id;
  const rebuilt = normalize({ ...data, nodes: data.nodes });
  data = rebuilt.map;
  nodes = rebuilt.index;
  root = rebuilt.top;
  lastStructuralUndo = null;
  data.edit_kind = 'edited';
  dirty = true;
  $('dialog').close();
  select(nodes.get(parentId) ? parentId : root.id);
  toast(`Удалено узлов: ${idSet.size}. Сохраните карту, чтобы закрепить изменение.`);
}

let qualityFilter = (() => {
  try { return localStorage.getItem('modeus:quality') || 'all'; } catch { return 'all'; }
})();
let qualityKind = (() => {
  try { return localStorage.getItem('modeus:quality-kind') || ''; } catch { return ''; }
})();
const qualityLabels = {
  all: 'Все',
  no_evidence: 'Нет доказательства',
  no_interview: 'Нет интервью',
  needs_review: 'На проверке',
  needs_evidence: 'Нужны источники',
  changes_requested: 'Требует исправления',
  rejected: 'Отклонено',
  uncertain: 'Не подтверждена операциональность',
  stale: 'Данные устарели',
  zun_pending: 'Связь ЗУН ждёт решения',
};
function qualityItems() {
  const items = [];
  if (!data) return items;
  const all = [...nodes.values()].filter((n) => n.depth >= 2);
  for (const n of all) {
    const reasons = [];
    const src = sourceIds(n).length;
    const msg = messageIds(n).length;
    if (!src && !msg) reasons.push('no_evidence');
    if (!msg) reasons.push('no_interview');
    if (n.evidence_status === 'stale' || n.review_status === 'stale') reasons.push('stale');
    if (n.review_status === 'changes_requested') reasons.push('changes_requested');
    else if (n.review_status === 'rejected') reasons.push('rejected');
    else if (n.review_status === 'needs_evidence') reasons.push('needs_evidence');
    else if (n.review_status === 'needs_review' || !n.review_status) reasons.push('needs_review');
    if ((n.kind === 'task' || n.kind === 'action') && (n.operationality || 'uncertain') === 'uncertain')
      reasons.push('uncertain');
    if (reasons.length) items.push({ type: 'node', id: n.id, title: `${n.id} · ${n.title}`, reasons, node: n });
  }
  for (const l of arr(data.action_zun_links)) {
    const action = nodes.get(l.action_id);
    if (!action) continue;
    const z = arr(data.zun_items).find((v) => v.id === l.zun_id);
    const st = l.review_status || 'needs_review';
    const reasons = [];
    if (st !== 'approved') {
      reasons.push('zun_pending');
      if (st === 'changes_requested') reasons.push('changes_requested');
      else if (st === 'rejected') reasons.push('rejected');
      else if (st === 'needs_evidence') reasons.push('needs_evidence');
      else if (st === 'stale') reasons.push('stale');
      else reasons.push('needs_review');
    }
    if (reasons.length)
      items.push({
        type: 'link',
        id: 'link:' + l.id,
        title: `ЗУН · ${z ? zunNames[z.kind] || z.kind : '?'} · ${z?.description || l.zun_id} → ${action.id}`,
        reasons,
        link: l,
        zunKind: z?.kind || '',
        node: action,
      });
  }
  return items;
}
function qualityCounts(items) {
  const counts = { all: items.length };
  for (const it of items) for (const r of it.reasons) counts[r] = (counts[r] || 0) + 1;
  return counts;
}
function qualityVisible() {
  const all = qualityItems();
  return qualityKind ? all.filter((i) => i.type === 'link' && i.zunKind === qualityKind) : all;
}
function qualityPanelHtml() {
  const base = qualityVisible();
  const counts = qualityCounts(base);
  const filters = Object.keys(qualityLabels).filter((k) => k === 'all' || counts[k]);
  const list = qualityFilter === 'all' ? base : base.filter((i) => i.reasons.includes(qualityFilter));
  const tasks = [...nodes.values()].filter((n) => n.kind === 'task').length;
  const actions = [...nodes.values()].filter((n) => n.kind === 'action');
  const withZun = actions.filter((a) => links(a.id).length).length;
  const approved = [...nodes.values()].filter((n) => n.review_status === 'approved' && !isExample()).length;
  const qr = data.quality_review;
  const decided = [...nodes.values()].filter((n) => n.depth >= 2);
  const pendingNodes = decided.filter((n) => !n.review_status || n.review_status === 'needs_review' || n.review_status === 'needs_evidence').length;
  const changedNodes = decided.filter((n) => n.review_status === 'changes_requested' || n.review_status === 'rejected' || n.review_status === 'stale').length;
  const bareNodes = decided.filter((n) => !sourceIds(n).length && !messageIds(n).length).length;
  const pendingLinks = arr(data.action_zun_links).filter((l) => l.review_status !== 'approved').length;
  return `<div class="box">
  <b>Что это такое?</b> Это чек-лист готовности карты к использованию. Он не оценивает «правильность» профессии, а показывает, что уже подтверждено, что ждёт решения методолога и каких данных не хватает.
  <div class="row" style="flex-wrap:wrap;margin-top:8px">
    <span class="chip ok">Готово: утверждено ${approved} из ${nodes.size}</span>
    <span class="chip ${pendingNodes ? 'warn' : ''}">На проверке: ${pendingNodes}</span>
    <span class="chip ${changedNodes ? 'warn' : ''}">Требует исправления или отклонено: ${changedNodes}</span>
    <span class="chip ${pendingLinks ? 'warn' : ''}">Решения по ЗУН ждут: ${pendingLinks}</span>
    <span class="chip ${bareNodes ? 'warn' : ''}">Без доказательств и интервью: ${bareNodes}</span>
  </div>
  <p class="muted-note"><b>${esc(data.profession)}</b> · версия ${data.version || 1} · ${isExample() ? 'учебный пример' : data.edit_kind === 'edited' ? 'отредактирована методологом' : 'сборка конвейера'}. Действий: ${actions.length}, из них с ЗУН: ${withZun}. Реплик интервью: ${messages().length}; источников: ${arr(data.sources).length}. ${qr ? `Серверная проверка: ${qr.status === 'passed' ? 'пройдена' : 'есть незакрытые пункты'}, замечаний: ${qr.issues_count ?? 0}.` : ''}</p>
  <p class="muted-note"><b>Как закрыть очередь:</b> «Нет доказательства / Нет интервью» — добавьте источник или реплику; «На проверке» — откройте узел и нажмите «Утвердить» или «Требует исправления»; «Связь ЗУН ждёт решения» — подтвердите или верните ЗУН в инспекторе действия. Когда очередь пуста — карту можно экспортировать.</p></div>
  <div class="row" style="flex-wrap:wrap">${filters.map((k) => btn('qualityFilter', `${qualityLabels[k]} (${k === 'all' ? counts.all : counts[k] || 0})`, k, qualityFilter === k ? 'primary' : 'minor')).join('')}</div>
  <label>Тип ЗУН в очереди<select id="qualityKind" onchange="qualityKindChanged()">
   <option value="">Все элементы</option>
   ${Object.entries(zunNames).map(([v, t]) => `<option value="${v}" ${qualityKind === v ? 'selected' : ''}>${t}</option>`).join('')}
  </select></label>
  ${list.length ? list.map((i) => `<div class="row between" style="align-items:flex-start"><button class="item" data-do="qualityGo" data-id="${esc(i.id)}">${esc(i.title)}</button><small>${esc(i.reasons.map((r) => qualityLabels[r] || r).join(' · '))}</small></div>`).join('') : `<div class="box">${base.length ? 'В этой категории нет элементов — выберите другой фильтр.' : 'Очередь пуста: всё проверено или нет подходящих элементов.'}</div>`}
  ${list.length ? '<p class="muted">Нажмите на элемент, чтобы перейти к нему на карте. Решение принимается в инспекторе («Проверка качества» или «Связанные ЗУН»), затем сохраните версию.</p>' : ''}`;
}
function qualityRefreshModal() {
  const host = $('qualityPanel');
  if (host) host.innerHTML = qualityPanelHtml();
}
function qualityKindChanged() {
  qualityKind = $('qualityKind')?.value || '';
  try { localStorage.setItem('modeus:quality-kind', qualityKind); } catch {}
  qualityRefreshModal();
}
function setQualityFilter(key) {
  qualityFilter = qualityLabels[key] ? key : 'all';
  try { localStorage.setItem('modeus:quality', qualityFilter); } catch {}
  qualityRefreshModal();
}
function openQuality() {
  modal('Качество анализа', `<div id="qualityPanel">${qualityPanelHtml()}</div>`);
}
function qualityGo(rawId) {
  if (!rawId) return;
  $('dialog').close();
  if (rawId.startsWith('link:')) {
    const link = arr(data.action_zun_links).find((l) => l.id === rawId.slice(5));
    if (!link) throw Error('Связь ЗУН не найдена.');
    const action = nodes.get(link.action_id);
    if (!action) throw Error('Действие для связи ЗУН не найдено.');
    if (!view.expanded.includes(link.id)) view.expanded = [...view.expanded, link.id];
    select(action.id, true);
    const el = $('info').querySelector(`[data-link="${link.id}"]`);
    if (el) {
      el.open = true;
      el.scrollIntoView({ block: 'nearest' });
    }
    return;
  }
  if (!nodes.has(rawId)) throw Error('Узел не найден.');
  select(rawId, true);
}
let zunSuggestDraft = null;
let zunSuggestInfo = null;
function markdownSummary() {
  const all = [...nodes.values()];
  const actions = all.filter((n) => n.kind === 'action');
  const withZun = actions.filter((a) => links(a.id).length).length;
  const approved = all.filter((n) => n.review_status === 'approved' && !isExample()).length;
  const pending = all.filter((n) => !n.review_status || n.review_status === 'needs_review' || n.review_status === 'needs_evidence').length;
  const changed = all.filter((n) => ['changes_requested', 'rejected'].includes(n.review_status)).length;
  const linksAll = arr(data.action_zun_links);
  const pendingLinks = linksAll.filter((l) => l.review_status !== 'approved').length;
  const lines = [
    '# ' + data.profession + ' — краткий отчёт',
    '',
    'Версия ' + data.version + ' · ' + (isExample() ? 'Учебный пример' : data.edit_kind === 'edited' ? 'отредактирована методологом' : 'автоматическая сборка / черновик'),
    'Исследование: ' + (data.research_id || '—') + ' · Снимок исследования: ' + (data.snapshot_id || '—') + ' · Снимок Scout: ' + (data.scout_snapshot_id || '—'),
    '',
    '## Паспорт качества',
    '- Действий: ' + actions.length + ', из них с ЗУН: ' + withZun,
    '- Утверждено узлов: ' + approved + ' · на проверке: ' + pending + ' · требует исправления или отклонено: ' + changed,
    '- ЗУН: ' + arr(data.zun_items).length + ' · связей действие→ЗУН: ' + linksAll.length + ' (ждут решения: ' + pendingLinks + ')',
    '- Реплик интервью: ' + messages().length + ' · источников: ' + arr(data.sources).length,
  ];
  if (data.quality_review) lines.push('- Серверная проверка: ' + (data.quality_review.status === 'passed' ? 'пройдена' : 'требует проверки') + ', замечаний: ' + (data.quality_review.issues_count ?? 0));
  lines.push('', '## Функции, задачи и действия');
  const functions = all.filter((n) => n.kind === 'function');
  if (!functions.length) lines.push('Функции пока не выделены.');
  for (const fn of functions) {
    lines.push('', '### ' + fn.title + ' [' + nodeStatus(fn).text + ']');
    if (!fn.children.length) lines.push('- Задач пока нет');
    for (const task of fn.children) {
      const acts = task.children.filter((n) => n.kind === 'action');
      lines.push('- ' + task.title + ' [' + nodeStatus(task).text + ']' + (acts.length ? ' → ' + acts.map((a) => a.title + ' [' + nodeStatus(a).text + ']').join('; ') : ' → действий пока нет'));
    }
  }
  lines.push('', '## ЗУН');
  if (!linksAll.length) lines.push('ЗУН пока не добавлены.');
  for (const l of linksAll) {
    const z = arr(data.zun_items).find((x) => x.id === l.zun_id);
    const action = nodes.get(l.action_id);
    lines.push('- [' + (zunNames[z?.kind] || z?.kind || 'ЗУН') + '] ' + (z?.description || 'ЗУН не найден') + ' — действие «' + (action?.title || 'не найдено') + '»', '  Зачем: ' + (l.rationale || 'не указано') + ' · Как проверить: ' + (z?.assessment || l.assessment || 'не указано') + ' · Статус: ' + (statusNames[l.review_status] || 'На проверке') + (l.review_comment ? ' · Комментарий: ' + l.review_comment : ''));
  }
  const nodeDecisions = all.filter((n) => n.review_status === 'approved' || n.review_status === 'changes_requested' || n.review_comment).map((n) => '- Узел «' + n.title + '»: ' + (statusNames[n.review_status] || 'На проверке') + (n.review_comment ? ' — ' + n.review_comment : '') + (n.review_author ? ' (' + n.review_author + ')' : '')).slice(0, 40);
  const linkDecisions = linksAll.filter((l) => l.review_status === 'approved' || l.review_status === 'changes_requested' || l.review_comment).map((l) => {
    const z = arr(data.zun_items).find((x) => x.id === l.zun_id);
    const a = nodes.get(l.action_id);
    return '- ЗУН «' + (z?.description || l.zun_id) + '» → действие «' + (a?.title || l.action_id) + '»: ' + (statusNames[l.review_status] || 'На проверке') + (l.review_comment ? ' — ' + l.review_comment : '') + (l.review_author ? ' (' + l.review_author + ')' : '');
  });
  if (nodeDecisions.length || linkDecisions.length) lines.push('', '## Решения и комментарии методолога', ...nodeDecisions, ...linkDecisions);
  const questionText = (x) => typeof x === 'string' ? x : (x && (x.question || x.text || x.title)) || '';
  const questions = [...new Set([...arr(data.methodologist_questions), ...all.flatMap((n) => [...arr(n.gaps), ...arr(n.hypotheses)])].map(questionText).map((s) => s.trim()).filter(Boolean))];
  if (questions.length) lines.push('', '## Открытые вопросы', ...questions.map((q) => '- ' + q));
  return lines.filter(Boolean).join('\n\n').replaceAll('<', '&lt;');
}
async function suggestZun(actionId) {
  const action = actionId ? nodes.get(actionId) : chosen;
  if (!action || action.depth !== 3) throw Error('Выберите действие, для которого нужно предложить ЗУН.');
  modal('Предложение ЗУН', '<p>Агент анализирует действие и факты снимка… Это может занять несколько секунд.</p>');
  let res;
  try {
    res = await api('/api/ai/zun', {
      profession: data.profession,
      research_id: data.research_id || null,
      snapshot_id: data.snapshot_id || null,
      scout_snapshot_id: data.scout_snapshot_id || null,
      action_title: action.title,
      action_context: action.context || '',
      expected_result: action.expected_result || action.result || '',
      persona: data.agent_profile || null,
    });
  } catch (error) {
    modal('Предложение ЗУН', `<div class="box warn">${esc(error.message)}</div><p class="muted">Можно добавить ЗУН вручную или попробовать ещё раз позже.</p><div class="row">${btn('addZ', 'Добавить ЗУН вручную', action.id, 'primary')}${btn('close', 'Закрыть', '', 'minor')}</div>`);
    return;
  }
  const items = arr(res.suggestions);
  if (!items.length) {
    modal('Предложение ЗУН', `<div class="box">Модель не предложила ЗУН.</div><div class="row">${btn('addZ', 'Добавить вручную', action.id, 'primary')}${btn('close', 'Закрыть', '', 'minor')}</div>`);
    return;
  }
  zunSuggestDraft = { actionId: action.id, items };
  zunSuggestInfo = { mode: res.mode, model: res.model };
  const rows = items.map((s, i) => `<label class="suggest-pick"><input type="checkbox" class="sugPick" data-i="${i}" checked> <span class="tag ${esc(s.kind)}">${esc(zunNames[s.kind] || s.kind)}</span> <b>${esc(s.description)}</b><small>Зачем: ${esc(s.rationale)}</small><small>Как проверить: ${esc(s.assessment)}</small></label>`).join('');
  modal('Предложение ЗУН для действия', `<p>Действие: <b>${esc(action.title)}</b>. Агент (${esc(res.mode || 'ollama')}${res.model ? ' · ' + esc(res.model) : ''}) предлагает формулировки по фактам снимка. Снимите галочки с лишних; после добавления это будут черновики со статусом «На проверке» — их можно отредактировать и утвердить.</p>${rows}<div class="row">${btn('attachSuggestions', 'Добавить выбранные в карту', '', 'primary')}${btn('addZ', 'Добавить вручную', action.id, 'minor')}${btn('close', 'Отмена', '', 'minor')}</div>`);
}
function attachZunItems(target, actionId, items, options = {}) {
  const addedIds = [];
  for (const s of arr(items)) {
    if (!s || !['knowledge', 'ability', 'skill'].includes(s.kind)) continue;
    const duplicate = arr(target.action_zun_links).some((l) => {
      if (l.action_id !== actionId) return false;
      const z = arr(target.zun_items).find((x) => x.id === l.zun_id);
      return z && z.description === s.description;
    });
    if (duplicate) continue;
    const id = crypto.randomUUID().slice(0, 12);
    (target.zun_items ??= []).push({ id: 'Z-' + id, kind: s.kind, description: s.description, assessment: s.assessment });
    (target.action_zun_links ??= []).push({
      id: 'AZ-' + id,
      zun_id: 'Z-' + id,
      action_id: actionId,
      rationale: s.rationale,
      assessment: s.assessment,
      origin: 'agent',
      review_status: 'needs_review',
      expert_review: { verdict: 'Предложено агентом', reason: s.rationale, model: options.model || null },
    });
    if (options.expanded) options.expanded.push('AZ-' + id);
    addedIds.push('AZ-' + id);
  }
  return addedIds;
}
function attachSuggestions() {
  const draft = zunSuggestDraft;
  if (!draft) throw Error('Предложение устарело — откройте его заново.');
  const picked = [...document.querySelectorAll('#dialog .sugPick:checked')].map((el) => Number(el.dataset.i));
  if (!picked.length) throw Error('Выберите хотя бы один ЗУН.');
  const action = nodes.get(draft.actionId);
  if (!action || action.depth !== 3) throw Error('Действие для ЗУН не найдено.');
  const addedIds = attachZunItems(
    data,
    action.id,
    picked.map((i) => draft.items[i]).filter(Boolean),
    { model: zunSuggestInfo?.model || null, expanded: view.expanded },
  );
  if (!addedIds.length) throw Error('Эти ЗУН уже добавлены к действию.');
  data.edit_kind = 'edited';
  dirty = true;
  zunSuggestDraft = null;
  $('dialog').close();
  toast(`Добавлено ЗУН: ${addedIds.length}. Проверьте формулировки и утвердите их.`);
  if (addedIds.length) qualityGo('link:' + addedIds[addedIds.length - 1]);
}
function removeZunLink(linkId) {
  const link = arr(data.action_zun_links).find((l) => l.id === linkId);
  if (!link) throw Error('Связь ЗУН не найдена.');
  const zun = arr(data.zun_items).find((z) => z.id === link.zun_id);
  const shared = arr(data.action_zun_links).filter((l) => l.zun_id === link.zun_id).length > 1;
  modal('Удалить ЗУН', `<p>Удалить связь ЗУН «${esc(zun?.description || link.zun_id)}» с этим действием${shared ? '' : ' и сам ЗУН (он больше нигде не используется)'}?</p><div class="row">${btn('confirmUnlinkZun', 'Удалить', linkId, 'primary')}${btn('close', 'Отмена', '', 'minor')}</div>`);
}
function confirmUnlinkZun(linkId) {
  const link = arr(data.action_zun_links).find((l) => l.id === linkId);
  if (!link) {
    $('dialog').close();
    return;
  }
  data.action_zun_links = arr(data.action_zun_links).filter((l) => l.id !== linkId);
  const stillUsed = new Set(arr(data.action_zun_links).map((l) => l.zun_id));
  if (!stillUsed.has(link.zun_id)) data.zun_items = arr(data.zun_items).filter((z) => z.id !== link.zun_id);
  view.expanded = arr(view.expanded).filter((id) => id !== linkId);
  data.edit_kind = 'edited';
  dirty = true;
  $('dialog').close();
  inspect();
  draw();
  remember();
  toast('ЗУН удалён с действия');
}
async function autoAttachZun(actionId, answerText = '') {
  if (offline) return { added: 0 };
  const action = nodes.get(actionId);
  if (!action || action.depth !== 3) return { added: 0 };
  const res = await api('/api/ai/zun', {
    profession: data.profession,
    research_id: data.research_id || null,
    snapshot_id: data.snapshot_id || null,
    scout_snapshot_id: data.scout_snapshot_id || null,
    action_title: action.title,
    action_context: [action.context, answerText].filter(Boolean).join(' ').slice(0, 1200),
    expected_result: action.expected_result || action.result || '',
    persona: data.agent_profile || { functions: currentFunctionTitles(), evidence_ids: [] },
  });
  if (!nodes.has(actionId)) return { added: 0 };
  const items = arr(res.suggestions);
  if (!items.length) return { added: 0 };
  const addedIds = attachZunItems(data, actionId, items, {
    model: res.model || null,
    expanded: view.expanded,
  });
  if (!addedIds.length) return { added: 0 };
  const added = addedIds.length;
  data.edit_kind = 'edited';
  dirty = true;
  const rebuilt = normalize({ ...data, nodes: data.nodes });
  data = rebuilt.map;
  nodes = rebuilt.index;
  root = rebuilt.top;
  if (nodes.has(actionId)) chosen = nodes.get(actionId);
  persistBlank();
  reveal();
  layout();
  inspect();
  remember();
  toast(`Агент предложил ЗУН: ${added}. Это черновики — проверьте и утвердите.`);
  if ($('dialog')?.open && $('heading')?.textContent === 'Интервью с экспертом') {
    interviewDraft.status = `ЗУН предложены агентом (${added}) — проверьте и утвердите.`;
    renderInterview();
  }
  return { added };
}
