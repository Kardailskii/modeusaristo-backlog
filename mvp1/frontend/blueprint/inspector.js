const zunNames = { knowledge: 'Знание', ability: 'Умение', skill: 'Навык' };
const field = (label, value) => (value ? `<span class="sub">${esc(label)}</span><p>${esc(value)}</p>` : '');
const messages = () => arr(data.interview?.messages ?? data.transcript);
const statusNames = {
  approved: 'Утверждено',
  needs_evidence: 'Нужны источники',
  rejected: 'Отклонено',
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
   <div class="row">${btn('jump', 'К действию', n.id, 'minor')}</div>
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
 ${field('Решение методолога', statusNames[n.review_status] || 'Решения пока нет')}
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
    `<p>${esc(chosen.title)}</p>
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
  const id = crypto.randomUUID().slice(0, 12);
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
  dirty = true;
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
    }
    n.children.forEach(visit);
  }
  visit(root);
  return lines.filter(Boolean).join('\n\n').replaceAll('<', '&lt;');
}
