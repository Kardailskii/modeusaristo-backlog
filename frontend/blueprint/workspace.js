let selectedCorpus,
  sourceIndex = 0,
  modeLabel = 'Режим не определён',
  lastProfile = { profession: 'Python Developer', level: 'Junior' };
function screenPage(name) {
  if (document.body.dataset.tab === 'research' && $('profession')) lastProfile = profile();
  stopPolling();
  const map = name === 'map';
  $('workspace').hidden = map;
  document.querySelector('main').hidden = !map;
  document.querySelectorAll('nav button').forEach((b) => b.classList.toggle('active', b.dataset.do === name));
  document.querySelectorAll('.tools button:not([data-do=open])').forEach((b) => (b.hidden = !map));
  $('problem').hidden = true;
  $('workspace').scrollTop = 0;
  document.body.dataset.tab = name;
}
function renderScout(list) {
  const current = lastProfile.profession;
  $('content').innerHTML =
    `<div class="pageHead"><div><small>SCOUT &nbsp; / &nbsp; СБОР ДАННЫХ</small><h1>Источники профессии</h1></div>
 <div class="row">${btn('refresh', 'Запустить сбор')}</div></div>
 <div class="surface filters"><label>Профессия<select id="profession">${list.map((p) => `<option ${p === current ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
 <label>Уровень<select id="level">${['Junior', 'Middle', 'Senior'].map((p) => `<option ${p === lastProfile.level ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
 ${btn('reloadSource', 'Обновить список') + btn('snapshot', 'Перейти к агентам →', '', 'primary')}</div>
 <div id="progress" role="status"></div><div id="corpus"></div>`;
  $('profession').onchange = () => fetchCorpus().catch(fail);
}
let corpusEpoch = 0,
  pollTimer;
function stopPolling() {
  clearTimeout(pollTimer);
  corpusEpoch++;
}
const scoutButton = (name) => document.querySelector('#content [data-do="' + name + '"]');
const currentScout = (epoch, p) =>
  epoch === corpusEpoch &&
  document.body.dataset.tab === 'research' &&
  $('profession')?.value === p.profession;
function snapshotDate(c) {
  const stamp = Date.parse(c?.captured_at);
  if (!Number.isFinite(stamp)) return 'нет данных';
  const mins = Math.max(0, Math.floor((Date.now() - stamp) / 60000));
  return (
    new Date(stamp).toLocaleString('ru-RU') +
    ' · ' +
    (mins < 60
      ? mins + ' мин'
      : mins < 1440
        ? Math.floor(mins / 60) + ' ч'
        : Math.floor(mins / 1440) + ' дн') +
    ' назад'
  );
}
function scoutState(r = {}, failed = false) {
  const c = selectedCorpus,
    exists = !!c?.snapshot_id,
    ready = exists && c.sources.length > 0;
  const state = failed ? 'network' : r.refresh_status || r.status;
  const running = state === 'running';
  const messages = {
    running: 'Идёт сбор. Список обновится автоматически.',
    failed: 'Ошибка сбора. Проверьте доступность площадок и модели Scout.',
    partial: 'Собрана часть источников.',
    network: 'Не удалось получить данные Scout. Проверьте подключение к API.',
  };
  let title =
    messages[state] ||
    (ready
      ? 'Снимок готов'
      : exists
        ? 'Сбор завершён. Подходящих записей нет.'
        : 'Для этой профессии ещё нет снимка. Запустите первый сбор.');
  const old = exists && ['running', 'failed', 'network'].includes(state);
  const changed = ready && work && work.corpus.snapshot_id !== c.snapshot_id;
  $('progress').classList.toggle('alert', ['failed', 'network', 'partial'].includes(state));
  $('progress').innerHTML = `<strong>${esc(title)}</strong>
 ${exists ? `<div>${old ? 'Доступен предыдущий снимок' : 'Снимок'} · ${esc(snapshotDate(c))} · <code>${esc(c.snapshot_id)}</code></div>` : ''}
 ${changed ? '<p>У текущего интервью другой снимок. Новый набор источников откроется в отдельном исследовании.</p>' : ''}
 ${failed ? btn('reloadSource', 'Повторить запрос') : ''}`;
  scoutButton('refresh').disabled = running;
  scoutButton('refresh').textContent = running
    ? 'Сбор запущен'
    : state === 'failed'
      ? 'Повторить сбор'
      : 'Запустить сбор';
  scoutButton('snapshot').disabled = !ready;
  scoutButton('snapshot').textContent = changed ? 'Начать новое исследование →' : 'Перейти к агентам →';
}
async function fetchCorpus(start = false) {
  stopPolling();
  const epoch = corpusEpoch,
    p = profile();
  if (selectedCorpus?.profession !== p.profession) {
    selectedCorpus = null;
    $('corpus').replaceChildren();
  }
  scoutButton('snapshot').disabled = true;
  scoutButton('refresh').disabled = true;
  $('progress').textContent = start ? 'Запускаем сбор…' : 'Проверяем снимок Scout…';
  let cycles = 0;
  async function check(first) {
    try {
      const r =
        first && start
          ? await api('/scout/search', { ...p, force: true })
          : await api('/scout/status/' + enc(p.profession));
      if (!currentScout(epoch, p)) return;
      if (r.profession && r.profession !== p.profession) throw Error();
      const running = (r.refresh_status || r.status) === 'running';
      if (first || !running) {
        const c = await api(query('/scout/corpus', { profession: p.profession }));
        if (!currentScout(epoch, p)) return;
        if (c.profession !== p.profession || !Array.isArray(c.sources)) throw Error();
        selectedCorpus = c;
        renderRecords(c, r);
      }
      scoutState(r);
      if (running) {
        if (++cycles < 120) pollTimer = setTimeout(() => check(false), 2500);
        else $('progress').textContent = 'Сбор занимает больше пяти минут. Обновите список для проверки.';
      }
    } catch {
      if (currentScout(epoch, p)) scoutState({}, true);
    }
  }
  await check(true);
}
function renderRecords(c, r) {
  const list = c.sources,
    v = list.filter((s) => s.source_type === 'vacancy').length;
  const stats = [
    ['Вакансии', v],
    ['Обсуждения', list.filter((s) => s.source_type === 'discussion').length],
    ['Исключено при проверке', c.excluded_count],
  ];
  const states = r.source_statuses || c.source_statuses;
  const reasons = arr(c.diagnostics)
    .map((x) => x.reason || x.message)
    .filter(Boolean);
  $('corpus').innerHTML =
    `${c.snapshot_id ? `<div class="metrics">${stats.map(([label, n]) => `<div class="surface"><span>${label}</span><b>${Number.isInteger(n) ? n : 'нет данных'}</b></div>`).join('')}</div>` : ''}
 <details><summary>Площадки и проверка записей</summary>
 ${
   states
     ? Object.entries(states)
         .map(([name, value]) => field(name, value?.status || value || 'нет данных'))
         .join('')
     : '<p>Статус отдельных площадок · нет данных</p>'
 }
 ${field('Причины исключения', reasons.join('\n') || 'нет данных')}</details>`;
  if (!c.snapshot_id || !list.length) return;
  $('corpus').insertAdjacentHTML(
    'beforeend',
    `<div class="split"><div class="surface"><div class="row between"><h2>Записи Scout</h2><select id="type" aria-label="Тип источника"><option value="">Все</option><option value="vacancy">Вакансии</option><option value="discussion">Обсуждения</option></select></div>
 <input id="filter" placeholder="Поиск по тексту и названию"><div id="records"></div></div><div class="surface" id="detail"></div></div>
 <details><summary>База знаний · ${esc(c.profession)}</summary><pre>${esc(JSON.stringify(c.knowledge_base || 'База ещё не сформирована', null, 2))}</pre></details>`,
  );
  $('type').onchange = corpusPage;
  $('filter').oninput = corpusPage;
  corpusPage();
}
function corpusPage() {
  const q = $('filter').value.toLowerCase(),
    t = $('type').value;
  const ids = selectedCorpus.sources
    .map((s, i) => i)
    .filter((i) => {
      const s = selectedCorpus.sources[i];
      return (
        (!t || s.source_type === t) &&
        [s.title, s.name, s.text, s.source_id].join(' ').toLowerCase().includes(q)
      );
    });
  $('records').innerHTML =
    ids
      .map((i) => {
        const s = selectedCorpus.sources[i];
        return `<button data-do="record" data-id="${i}" class="item"><small>${esc(s.source)} · ${esc(s.source_type === 'vacancy' ? 'Вакансия' : 'Обсуждение')}</small>${esc(s.name || s.title || s.text.slice(0, 95))}</button>`;
      })
      .join('') || '<p>Подходящих записей нет.</p>';
  showRecord(ids[0]);
}
function showRecord(i) {
  sourceIndex = Number(i);
  const s = selectedCorpus.sources[sourceIndex];
  document
    .querySelectorAll('#records button')
    .forEach((b) => b.classList.toggle('active', Number(b.dataset.id) === sourceIndex));
  $('detail').innerHTML = s
    ? `<div class="row between"><h2>Исходная запись</h2><span class="chip ok">В снимке</span></div>${sourceCard(s, s.source_id)}${field('Снимок', s.snapshot_id)}${field('Получено', selectedCorpus.captured_at)}<details><summary>JSON записи</summary><pre>${esc(JSON.stringify(s, null, 2))}</pre></details>`
    : '<p>Измените фильтр или поисковый запрос.</p>';
}
function proofButtons(ids) {
  return arr(ids)
    .map((id) => btn('evidence', 'Открыть источник · ' + id, id, 'minor'))
    .join('');
}
function evidence(id) {
  const c = work.corpus;
  const s = c.sources.find(
    (x) => x.source_id === id && x.snapshot_id === c.snapshot_id && x.profession === c.profession,
  );
  if (!s) throw Error('Источник отсутствует в этом снимке.');
  modal(
    'Основание ответа',
    field('Снимок Scout', c.snapshot_id) + field('Версия записи', s.source_version) + sourceCard(s, id),
  );
}
function originLabel(r) {
  if (r.edited) return 'Ответ изменён вручную · нужна повторная проверка';
  return (
    { manual: 'Ручной ввод', extractive: 'Цитата Scout', mock: 'Учебный ответ', n8n: 'Ответ n8n' }[r.mode] ||
    'Синтетический ответ'
  );
}
function pairs(w) {
  return w.rows
    .map(
      (
        r,
        i,
      ) => `<article class="turn"><small>M${2 * i + 1} · ${esc(r.askedBy || 'Вопрос')}</small><p>${esc(r.question)}</p>
 <small>M${2 * i + 2} · ${esc(originLabel(r))}</small><p>${esc(r.answer)}</p>${proofButtons(r.proof?.ids)}</article>`,
    )
    .join('');
}
function progressSteps(w) {
  const last = w.rows.at(-1),
    q = w.question || last?.question,
    a = w.question ? w.answer : last?.answer;
  const steps = [
    [
      'Факты',
      w.corpus.sources.length + ' записей Scout',
      w.facts?.length ? 'Фактов в профиле · ' + w.facts.length : '',
      arr(w.facts)
        .map((f) => field(f.fact_id, f.fragment) + proofButtons(f.evidence_ids))
        .join(''),
    ],
    [
      'Persona',
      w.profession + ' · ' + w.level,
      w.persona?.functions?.join('\n'),
      field('Что уточнить', w.persona?.gaps?.join('\n')) + proofButtons(w.persona?.evidence_ids),
    ],
    [
      'Interviewer',
      w.persona?.functions?.join('\n') || 'Ручной ввод',
      q,
      field('Автор вопроса', w.question ? w.askedBy : last?.askedBy),
    ],
    [
      'Expert',
      q,
      a,
      a
        ? field('Режим', originLabel(w.question ? w : last)) +
          proofButtons((w.question ? w : last)?.proof?.ids)
        : '',
    ],
    [
      'Synthesizer',
      'Пар в интервью · ' + w.rows.length,
      w.lastVersion ? 'Сохранена версия ' + w.lastVersion : '',
      field('Карта', w.resultId),
    ],
  ];
  return steps
    .map(([name, input, out, extra], i) => {
      const failed = w.failure?.name === name,
        running = w.running === name;
      const text = running ? 'В работе' : failed ? 'Ошибка' : out ? 'Готово' : 'Ожидает';
      return `<details class="step" ${failed ? 'open' : ''}><summary><span>${i + 1}</span> ${name} <small class="${failed ? 'fault' : out ? 'done' : ''}">${text}</small></summary>
 ${field('Вход', input || 'Нет данных')}${field('Результат', out || 'Пока нет')}${extra}
 ${failed ? field('Причина', w.failure.message) + btn(w.failure.action, 'Повторить шаг') : ''}</details>`;
    })
    .join('');
}
function updateSteps(w) {
  if ($('steps') && work === w) $('steps').innerHTML = progressSteps(w);
}
function startStage(w, name) {
  w.running = name;
  w.failure = null;
  updateSteps(w);
}
function failedStage(w, action, message) {
  const name = w.running;
  w.running = null;
  w.failure = { name, action, message };
  updateSteps(w);
  return Error(name + ' · ' + message);
}
function agentHeader(w) {
  return `<div class="pageHead"><div><small>ИССЛЕДОВАНИЕ &nbsp; / &nbsp; ${esc(modeLabel)}</small><h1>Агенты и интервью</h1></div>${btn('research', 'К источникам')}</div>
 <div class="split"><div class="surface"><div class="row between"><h2>Этапы</h2>${btn('persona', w.persona ? 'Пересобрать профиль' : 'Создать профиль')}</div>
 <div id="steps">${progressSteps(w)}</div>
 <p class="muted">${modeLabel === 'Цитаты из источников' ? 'Interviewer задаёт вопрос по шаблону. Expert выбирает цитату из снимка по совпадению слов.' : 'Вопрос и ответ запрашиваются отдельно.'} Автоинтервью пока недоступно.</p>
 <details><summary>Данные исследования</summary>${field('Снимок Scout', w.corpus.snapshot_id)}${field('Исследование', w.rid || 'Создаётся при первом запросе')}<pre>${esc(JSON.stringify(transcript(w), null, 2))}</pre></details></div>`;
}
function addLabel(n) {
  return ['Добавить функцию', 'Добавить задачу', 'Добавить действие', 'Добавить ЗУН'][n.depth];
}
const fullPath = (n) =>
  ancestors(n)
    .map((x) => x.title)
    .join(' → ');
function addNode(id) {
  const parent = nodes.get(id) || chosen;
  if (parent !== chosen) select(parent.id, true);
  if (parent.depth === 3) return addZ();
  const options = [...nodes.values()].filter((n) => n.depth === parent.depth);
  const examples = [
    ['Разрабатывать сервисы', 'Сервис заказов', 'Сервис принимает заказы'],
    ['Создать заказ', 'Поступил запрос клиента', 'Заказ сохранён и присвоен номер'],
    [
      'Сверить HTTP-статус с OpenAPI',
      'Получен ответ на POST /orders',
      'Статус соответствует контракту или расхождение зафиксировано',
    ],
  ][parent.depth];
  modal(
    addLabel(parent),
    `<div class="box"><span class="sub">Место в карте</span><p id="nodePath"></p>
 ${options.length > 1 ? '<details><summary>Изменить родителя</summary>' : ''}
 <select aria-label="Родитель" id="parent" ${options.length === 1 ? 'hidden' : ''}>${options.map((n) => `<option value="${esc(n.id)}" ${parent === n ? 'selected' : ''}>${esc(fullPath(n))} · ${esc(n.id)}</option>`).join('')}</select>
 ${options.length > 1 ? '</details>' : ''}</div>
 <label>Название<input id="nodeName" required placeholder="${examples[0]}"></label>
 <label>Контекст<textarea id="context" placeholder="${examples[1]}"></textarea></label>
 <label>Ожидаемый результат<input id="result" placeholder="${examples[2]}"></label>
 <p class="muted">Узел появится со статусом «Нужны источники». Сохраните карту, чтобы записать изменения.</p>
 <div class="row">${btn('createNode', addLabel(parent), '', 'primary')}${btn('close', 'Отмена')}</div>`,
  );
  const preview = () => {
    $('nodePath').textContent =
      fullPath(nodes.get($('parent').value)) +
      ' → ' +
      labels[parent.depth + 1] +
      ' · ' +
      ($('nodeName').value.trim() || '…');
    document.querySelector('[data-do=createNode]').disabled = !$('nodeName').value.trim();
  };
  $('parent').onchange = preview;
  $('nodeName').oninput = preview;
  preview();
  $('nodeName').focus();
}
function createNode() {
  if (!$('dialog').open) return;
  const parent = nodes.get($('parent').value),
    title = $('nodeName').value.trim();
  if (!parent || parent.depth !== chosen.depth || parent.depth === 3 || !title)
    throw Error('Выберите родителя и заполните название.');
  const n = {
    id: 'u-' + crypto.randomUUID().slice(0, 8),
    parent_id: parent.id,
    title,
    kind: kinds[parent.depth + 1],
    context: $('context').value.trim(),
    expected_result: $('result').value.trim(),
    operationality: 'uncertain',
    review_status: 'needs_evidence',
    origin: 'manual',
  };
  rememberEdit('добавление');
  data.nodes.push(n);
  nodes.set(n.id, { ...n, depth: parent.depth + 1, children: [] });
  parent.children.push(nodes.get(n.id));
  markDirty();
  view.branch = null;
  $('dialog').close();
  select(n.id, true);
  toast(labels[parent.depth + 1] + ' · Нужны источники');
}
