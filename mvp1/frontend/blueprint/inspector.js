const zunNames = { knowledge: 'Знание', ability: 'Умение', skill: 'Навык' };
const field = (label, value) => (value ? `<span class="sub">${esc(label)}</span><p>${esc(value)}</p>` : '');
const messages = () => arr(data.interview?.messages ?? data.transcript);
const statusNames = {
  approved: 'Утверждено',
  needs_evidence: 'Нужны источники',
  rejected: 'Требует исправления',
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
  if (n.review_status === 'rejected') return { cls: 'warn', text: 'Требует исправления' };
  if (!ids.length || n.review_status === 'needs_evidence' || !ids.some((id) => resolveSource(id)))
    return { cls: 'warn', text: 'Нужны источники' };
  if (n.review_status === 'approved' && !isExample()) return { cls: 'ok', text: 'Утверждено' };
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
    `<div class="box">${esc(fullPath(chosen))}</div>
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
  rememberEdit('привязку');
  Object.assign(raw, update);
  Object.assign(chosen, update);
  markDirty();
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
  return `<section><div class="row between"><h3>${icon('book')} Связанные ЗУН <small>${rows.length}</small></h3>${btn('addZ', '＋ Добавить', '', 'minor')}</div>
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
   <div class="row">${btn('jump', 'К действию', n.id, 'minor') + btn('edit', 'Править ЗУН', l.id, 'minor') + btn('decision', 'Решение по связи', l.id, 'minor')}</div>
   ${reviewHistory(l)}
   ${related.length ? '<span class="sub">Также требуется для</span>' + related.map((r) => btn('select', nodes.get(r.action_id).title, r.action_id, 'item')).join('') : ''}
   </details>`;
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
 ${n.depth ? `<div class="row">${btn('edit', 'Изменить', '', 'minor')}${n.kind === 'task' ? btn('moveTask', 'Перенести', n.id, 'minor') : ''}${btn('removeNode', 'Удалить', '', 'minor')}</div>` : ''}
 ${n.evidence_recheck ? '<p class="box warn">Текст изменён. Сохранённые цитаты нужно проверить повторно.</p>' : ''}
 ${unresolved.length ? `<div class="box warn">Нет действия для связей ЗУН: ${esc(unresolved.map((l) => l.id).join(', '))}</div>` : ''}
 ${field('Контекст', n.context || n.situation)}
 ${field('Ожидаемый результат', n.expected_result || n.result)}
 ${field('Инструмент', n.tool || n.tools)}
 ${role ? zunPanel(n) : `<section><h3>${icon('branch')} ${columns[n.depth + 1]} · ${n.children.length}</h3>${n.children.map((c) => btn('jump', c.title, c.id, 'item')).join('') || '<p class="muted">Ветвь пока не заполнена</p>'}</section>`}
 <section><h3>${icon('source')} ${role ? 'Почему это действие в карте' : 'Обоснование'}</h3>
 ${ids.length ? ids.map((id, i) => nodeSource(n, id, ids.length > 1 || i > 0)).join('') : '<p class="muted">Источник не указан</p>'}
 ${role && arr(data.sources).some((s) => s.source_version) && data.scout_snapshot_id && !offline ? btn('linkSource', 'Привязать цитату Scout', '', 'minor') : ''}
 ${interviewBlock(n)}</section>
 <section><h3>Проверка качества</h3>
 ${field('Оценка эксперта', [typeof expert === 'string' ? expert : expert?.verdict || expert?.status, expert?.reason || n.expert_reason].filter(Boolean).join(' · ') || 'Нет заключения')}
 ${reviewHistory(n)}
 ${n.depth ? btn('decision', 'Решение по узлу', '', 'minor') : ''}
 ${notes.map((t) => field('Замечание', t)).join('')}
 ${btn('center', 'К выбранному')}</section>`;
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
function addZ() {
  if (chosen.kind !== 'action') return;
  modal(
    'Добавить ЗУН',
    `<div class="box">${esc(fullPath(chosen))} → ЗУН</div>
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
  if (!$('dialog').open) return;
  const [description, rationale, assessment] = ['description', 'rationale', 'assessment'].map((id) =>
    $(id).value.trim(),
  );
  if (!description || !rationale || !assessment)
    throw Error('Заполните формулировку, обоснование и способ проверки.');
  const id = crypto.randomUUID().slice(0, 12);
  rememberEdit('добавление');
  (data.zun_items ??= []).push({ id: 'Z-' + id, kind: $('kind').value, description, assessment });
  (data.action_zun_links ??= []).push({
    id: 'AZ-' + id,
    zun_id: 'Z-' + id,
    action_id: chosen.id,
    rationale,
    assessment,
    origin: 'manual',
    review_status: 'needs_review',
  });
  markDirty();
  view.expanded.push('AZ-' + id);
  remember();
  inspect();
  $('dialog').close();
  $('info').querySelectorAll('.zun')[links(chosen.id).length - 1].scrollIntoView({ block: 'nearest' });
}
function markdown() {
  const lines = [
    '# ' + data.profession,
    '',
    'Версия ' +
      data.version +
      ' · ' +
      (isExample() ? 'Учебный пример' : data.interview?.mode || 'Карта деятельности'),
    data.research_id,
    data.snapshot_id,
    data.scout_snapshot_id,
  ];
  function visit(n) {
    lines.push(
      '',
      '#'.repeat(n.depth + 2) + ' ' + n.id + ' · ' + n.title,
      nodeStatus(n).text,
      ...arr(n.review_history).map(decisionText),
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
        ...arr(l.review_history).map(decisionText),
      );
    }
    n.children.forEach(visit);
  }
  visit(root);
  return lines.filter(Boolean).join('\n\n').replaceAll('<', '&lt;');
}

function editSpec(linkId) {
  if (!linkId) {
    const n = data.nodes.find((n) => n.id === chosen.id);
    if (!n?.parent_id) throw Error('Профессия задаётся в исследовании.');
    return {
      fields: [
        [n, 'title', 'Название'],
        [n, 'context', 'Контекст', true],
        [n, 'expected_result', 'Ожидаемый результат', true],
      ],
      affected: links(n.id),
    };
  }
  const link = links(chosen.id).find((l) => l.id === linkId);
  const z = arr(data.zun_items).find((z) => z.id === link?.zun_id);
  if (!z) throw Error('ЗУН не найден');
  return {
    fields: [
      [z, 'description', 'Формулировка'],
      [z, 'assessment', 'Как проверить'],
      [link, 'rationale', 'Основание связи с текущим действием'],
    ],
    affected: data.action_zun_links.filter((l) => l.zun_id === z.id),
    link,
  };
}
function edit(id) {
  const { fields, affected } = editSpec(id);
  modal(
    id ? 'Изменить ЗУН' : 'Изменить узел',
    `${field('Ветка', fullPath(chosen))}
 ${fields.map(([o, key, label]) => `<label>${label}<textarea id="edit-${key}">${esc(o[key])}</textarea></label>`).join('')}
 ${id ? field('Где используется ЗУН', affected.map((l) => nodes.get(l.action_id)?.title || l.action_id).join('\n')) : ''}
 <div id="diff" aria-live="polite"></div><div class="row">${btn('applyEdit', 'Применить', id, 'primary')}${btn('close', 'Отмена')}</div>`,
  );
  const preview = () => {
    const delta = changes(fields);
    $('diff').innerHTML = delta
      .map(
        ([o, key, label, , value]) =>
          `<div class="diff"><strong>${label}</strong><del>${esc(o[key] || '—')}</del><ins>${esc(value || '—')}</ins></div>`,
      )
      .join('');
    if (delta.length)
      $('diff').innerHTML +=
        `<p>Потребуется проверить связей ЗУН · ${id && delta.every(([, k]) => k === 'rationale') ? 1 : affected.length}</p>`;
    $('body').querySelector('[data-do=applyEdit]').disabled =
      !delta.length || delta.some(([, , , optional, value]) => !optional && !value);
  };
  fields.forEach(([, k]) => ($('edit-' + k).oninput = preview));
  preview();
}
function changes(fields) {
  return fields
    .map((f) => [...f.slice(0, 3), !!f[3], $('edit-' + f[1]).value.trim()])
    .filter(([o, k, , , v]) => v !== (o[k] || ''));
}
function applyEdit(id) {
  if (!$('dialog').open) return;
  const { fields, affected, link } = editSpec(id),
    delta = changes(fields);
  if (!delta.length || delta.some(([, , , optional, v]) => !optional && !v))
    throw Error('Проверьте обязательные поля.');
  rememberEdit('правку');
  for (const [o, key, , , v] of delta) o[key] = v;
  if (!link) {
    const n = fields[0][0];
    n.review_status = 'needs_review';
    n.evidence_recheck = !!(sourceIds(n).length || messageIds(n).length);
  }
  const targets = link && delta.every(([, k]) => k === 'rationale') ? [link] : affected;
  for (const l of targets) {
    l.review_status = 'needs_review';
    if (link && delta.some(([, k]) => k === 'assessment')) l.assessment = fields[0][0].assessment;
  }
  markDirty();
  $('dialog').close();
  rebuildTree(chosen.id);
}
function subtree(n) {
  return [n, ...n.children.flatMap(subtree)];
}
function removeNode() {
  if (!chosen.depth) return;
  const rows = subtree(chosen),
    total = rows.flatMap((n) => links(n.id)).length;
  modal(
    rows.length === 1 ? 'Удалить узел?' : 'Удалить ветвь?',
    `<p>Будут удалены следующие узлы и их связи с ЗУН (${total}).</p>
 <ul>${rows.map((n) => `<li>${esc(n.id)} · ${esc(n.title)}</li>`).join('')}</ul>
 <p>Исходные записи Scout и интервью сохранятся. До сохранения можно отменить удаление.</p>
 <div class="row">${btn('confirmRemove', 'Удалить', chosen.id, 'primary')}${btn('close', 'Отмена')}</div>`,
  );
}
function confirmRemove(id) {
  if (!$('dialog').open || id !== chosen.id || !chosen.depth) return;
  const ids = new Set(subtree(chosen).map((n) => n.id));
  const lost = new Set(
    arr(data.action_zun_links)
      .filter((l) => ids.has(l.action_id))
      .map((l) => l.zun_id),
  );
  rememberEdit('удаление');
  data.nodes = data.nodes.filter((n) => !ids.has(n.id));
  data.action_zun_links = arr(data.action_zun_links).filter((l) => !ids.has(l.action_id));
  data.zun_items = arr(data.zun_items).filter(
    (z) => !lost.has(z.id) || data.action_zun_links.some((l) => l.zun_id === z.id),
  );
  view.offsets = view.offsets.filter(([id]) => !ids.has(id));
  markDirty();
  $('dialog').close();
  rebuildTree(chosen.parent_id);
}

function decisionText(d) {
  return [
    statusNames[d.status],
    d.author,
    new Date(d.at).toLocaleString('ru-RU'),
    'v' + d.version,
    d.comment || 'Без комментария',
  ].join(' · ');
}
function reviewHistory(item) {
  const rows = arr(item.review_history);
  const last = rows.at(-1);
  const current = last && item.review_status === last.status && !item.evidence_recheck;
  const state = current ? decisionText(last) : last ? 'Нужна повторная проверка' : 'Решения пока нет';
  return (
    field('Методолог', state) +
    (rows.length
      ? `<details><summary>История решений · ${rows.length}</summary>${rows.map((d) => `<p>${esc(decisionText(d))}</p>`).join('')}</details>`
      : '')
  );
}
function decisionItem(id) {
  const item = id ? links(chosen.id).find((l) => l.id === id) : data.nodes.find((n) => n.id === chosen.id);
  if (!item) throw Error('Элемент не найден.');
  return item;
}
function decision(id) {
  const target = decisionItem(id);
  const z = id && arr(data.zun_items).find((z) => z.id === target.zun_id);
  modal(
    id ? 'Решение по связи с ЗУН' : 'Решение по узлу',
    `${field('Ветка', fullPath(chosen))}
 ${id ? field('ЗУН', z?.description) + field('Обоснование', target.rationale) : ''}
 ${reviewHistory(target)}
 <label>Решение<select id="verdict"><option value="needs_review">На проверке</option><option value="approved">Утвердить</option><option value="rejected">Вернуть на доработку</option></select></label>
 <label>Автор<input id="reviewer" maxlength="120" placeholder="Имя методолога"></label>
 <label>Комментарий<textarea id="comment" maxlength="2000" placeholder="При возврате укажите, что исправить"></textarea></label>
 ${target.evidence_recheck ? '<label class="recheck"><input type="checkbox" id="rechecked"> Я сверил новую формулировку с источниками</label>' : ''}
 <p>Решение войдёт в карту при сохранении. Оценка Expert останется прежней.</p>
 <div class="row">${btn('applyDecision', 'Применить решение', id, 'primary')}${btn('close', 'Отмена')}</div>`,
  );
}
function applyDecision(id) {
  if (!$('dialog').open) return;
  const target = decisionItem(id),
    status = $('verdict').value,
    author = $('reviewer').value.trim(),
    comment = $('comment').value.trim();
  if (!['approved', 'rejected', 'needs_review'].includes(status)) throw Error('Неизвестный статус решения.');
  if (!author) throw Error('Введите имя методолога.');
  if (status === 'rejected' && !comment) throw Error('Укажите, что требуется исправить.');
  if (status === 'approved') {
    if (target.evidence_recheck && !$('rechecked')?.checked)
      throw Error('Сначала проверьте новую формулировку.');
    if (chosen.evidence_status === 'stale' || target.review_status === 'stale')
      throw Error('Сначала обновите устаревшие основания.');
    if (!id && chosen.kind === 'action' && !sourceIds(chosen).some((s) => resolveSource(s)))
      throw Error('Сначала привяжите источник к действию.');
  }
  rememberEdit('решение');
  const server = !offline && !isExample() && data.research_id && data.snapshot_id;
  const row = {
    status,
    author,
    comment,
    at: new Date().toISOString(),
    version: data.version + (server ? 1 : 0),
    node_id: chosen.id,
  };
  if (id) row.link_id = id;
  target.review_history = [...arr(target.review_history), row];
  target.review_status = status;
  if (status === 'approved' && target.evidence_recheck) target.evidence_recheck = false;
  markDirty();
  $('dialog').close();
  rebuildTree(chosen.id);
  toast('Решение добавлено. Сохраните изменения карты.');
}
