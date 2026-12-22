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
  document.querySelectorAll('nav button').forEach(b=>{
    const current=b.dataset.do===(name==='result'?'home':name);
    b.classList.toggle('active',current);
    if(current)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');
  });
  document.querySelectorAll('.tools button:not([data-do=open])').forEach((b) => (b.hidden = !map));
  $('problem').hidden = true;
  $('workspace').scrollTop = 0;
  document.body.dataset.tab = name;
}
function renderScout(list) {
  const current = lastProfile.profession;
  $('content').innerHTML =
    `<div class="pageHead"><div><h1>Источники профессии</h1><p>Проверьте материалы или запустите новый сбор для выбранной профессии.</p></div>
 <div class="row">${btn('refresh', 'Запустить сбор')}</div></div>
 <div class="surface filters"><label>Профессия<select id="profession">${list.map((p) => `<option ${p === current ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
 <label>Уровень<select id="level">${['Junior', 'Middle', 'Senior'].map((p) => `<option ${p === lastProfile.level ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
 ${btn('reloadSource', 'Обновить список') + btn('snapshot', 'Перейти к интервью →', '', 'primary')}</div>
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
  scoutButton('snapshot').textContent = changed ? 'Начать новое исследование →' : 'Перейти к интервью →';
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
    `<div class="split"><div class="surface"><div class="row between"><h2>Материалы</h2><select id="type" aria-label="Тип источника"><option value="">Все</option><option value="vacancy">Вакансии</option><option value="discussion">Обсуждения</option></select></div>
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
  return `<div class="pageHead"><div><h1>Интервью</h1><p>Запишите ответ специалиста или запросите ответ по источникам.</p></div>${btn('research', 'К источникам')}</div>
 <div class="split"><div class="surface"><div class="row between"><h2>Этапы</h2>${btn('persona', w.persona ? 'Пересобрать профиль' : 'Создать профиль')}</div>
 <div id="steps">${progressSteps(w)}</div>
 <p class="muted">${modeLabel === 'Цитаты из источников' ? 'Interviewer задаёт вопрос по шаблону. Expert выбирает цитату из снимка по совпадению слов.' : 'Вопрос и ответ запрашиваются отдельно.'} Быстрый запуск на главной собирает одну пару «вопрос — ответ».</p>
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

// Guided research shares the same interview, snapshot and map as manual mode.
let guidedRun=false;
function exampleGraph(){
 const card=(x,y,w,label,title,glyph,tint,color)=>`<g transform="translate(${x} ${y})">
 <rect class="paper" width="${w}" height="76" rx="14" fill="white" stroke="#cbd5fa"/>
 <rect x="14" y="16" width="44" height="44" rx="12" fill="${tint}"/>
 <g transform="translate(24 26)" stroke="${color}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[glyph]}"/></g>
 <text x="70" y="30" fill="#62739a" font-size="13">${label}</text>
 <text x="70" y="52" fill="#293558" font-size="16" font-weight="600">${title}</text></g>`;
 return `<button type="button" class="sample" data-do="demo" aria-label="Открыть пример карты Python-разработчика">
 <svg viewBox="0 0 510 290" aria-hidden="true">
 <g stroke-width="2.4" fill="none"><path stroke="#8088ee" d="M248 141C285 141 264 60 308 60"/><path stroke="#929ff4" d="M248 141C285 141 266 220 308 220"/></g>
 ${card(5,103,243,'Профессия','Python-разработчик','code','#e8ebff','#5059d7')}
 ${card(308,22,196,'Функция','Разработка API','layers','#e5f6f1','#188775')}
 ${card(308,182,196,'Функция','Тестирование','check','#fff0e2','#c57633')}
 <g stroke="#7985ed" fill="white" stroke-width="2.4"><circle cx="248" cy="141" r="5"/><circle cx="308" cy="60" r="5"/><circle cx="308" cy="220" r="5"/></g>
 </svg><span>Открыть пример карты ${icon('arrow')}</span></button>`;
}
const studyRole=()=>({profession:$('homeRole').value,level:$('homeLevel').value});
function home(){
 if(offline){actions.map();return}
 screenPage('home');
 const roles=[...new Set(['Python Developer','Java Developer','Data Analyst',lastProfile.profession])];
 const options=(list,value)=>list.map(v=>`<option ${v===value?'selected':''}>${esc(v)}</option>`).join('');
 $('content').innerHTML=`<section class="studyHero">
 <div class="studyForm">
 <h1>Новое исследование</h1>
 <p>Получите карту профессии с рабочими задачами, действиями и ссылками на источники.</p>
 <div class="studyFields">
 <label>Профессия<select id="homeRole">${options(roles,lastProfile.profession)}</select></label>
 <label>Уровень<select id="homeLevel">${options(['Junior','Middle','Senior'],lastProfile.level)}</select></label>
 </div>
 <div class="studyLaunch"><button class="primary" data-do="launch" id="launch" disabled>Начать исследование ${icon('arrow')}</button>
 <button data-do="agents" class="plain">Провести вручную</button></div>
 <div role="status" id="homeHint">Проверяем источники…</div>
 </div>${exampleGraph()}</section>
 ${dirty?`<div class="resume">В карте «${esc(data.profession)}» есть несохранённые правки. ${btn('map','Вернуться к карте')}</div>`:''}
 ${work&&!work.lastVersion&&(work.rows.length||work.question||work.answer)?`<div class="resume">Интервью · ${esc(work.profession)} ${btn('resumeInterview','Продолжить интервью')}</div>`:''}
 <section class="studyHistory"><div class="historyTop"><h2>История исследований</h2>
 <div class="studySearch">${icon('search')}<input type="search" id="historyFilter" aria-label="Поиск по исследованиям" placeholder="Найти исследование"></div></div>
 <div id="history" aria-live="polite">Загружаем исследования…</div></section>`;
 const select=$('homeRole');
 select.onchange=homeSources;
 $('homeLevel').onchange=()=>{lastProfile=studyRole()};
 api('/api/professions').then(list=>{
   if(select.isConnected)for(const role of list)if(!roles.includes(role))select.add(new Option(role,role));
 }).catch(()=>{});
 api('/api/agents').then(r=>{modeLabel=r.mode==='extractive'?'Цитаты из источников':r.mode==='n8n'?'n8n':'Режим не определён'}).catch(()=>{});
 homeSources();
 historyList();
}
async function homeSources(){
 const trigger=$('launch'),hint=$('homeHint');
 const ticket=++corpusEpoch;
 lastProfile=studyRole();
 const {profession}=lastProfile;
 trigger.disabled=true;
 hint.textContent='Проверяем источники…';
 try{
  const c=await api(query('/scout/corpus',{profession}));
  if(ticket!==corpusEpoch||!trigger.isConnected)return;
  if(c.profession!==profession||!Array.isArray(c.sources))throw Error();
  selectedCorpus=c;
  const ready=c.snapshot_id&&c.sources.length;
  trigger.dataset.do=ready?'launch':'collect';
  trigger.innerHTML=(ready?'Начать исследование':'Собрать источники')+' '+icon('arrow');
  hint.textContent=ready?'Источников в подборке — '+c.sources.length+'. Система задаст один вопрос и соберёт черновик карты.':'Для этой профессии пока нет источников. Сначала запустите сбор.';
 }catch{
  if(ticket!==corpusEpoch||!trigger.isConnected)return;
  selectedCorpus=null;
  trigger.dataset.do='retrySources';
  trigger.textContent='Повторить запрос';
  hint.textContent='Не удалось загрузить источники. Проверьте подключение к серверу.';
 }
 trigger.disabled=false;
}
async function historyList(){
 const host=$('history'),search=$('historyFilter');
 try{
  const list=await api('/api/researches');
  if(!host.isConnected)return;
  const seen=new Set(),latest=[];
  for(const item of list)if(!seen.has(item.id)){seen.add(item.id);latest.push(item)}
  function show(){
    const filter=search.value.toLowerCase().trim();
    const matches=latest.filter(r=>(r.profession+' '+r.level).toLowerCase().includes(filter));
    host.innerHTML=matches.map(r=>{
      const date=new Date(r.created_at.replace(' ','T')+'Z');
      return `<button class="studyEntry" data-do="summary" data-id="${esc(r.map_id)}">
      <span class="entryIcon">${icon('branch')}</span><strong>${esc(r.profession)}</strong>
      <span class="grade">${esc(r.level)}</span>
      <span class="version">Версия ${esc(r.version)}</span>
      <time>${isNaN(date)?'':date.toLocaleString('ru-RU',{day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'})}</time>${icon('next')}</button>`;
    }).join('')||`<div class="vacant">${filter?'Ничего не найдено. Измените запрос.':'Здесь появятся сохранённые карты. Начните исследование или откройте пример.'}</div>`;
  }
  search.oninput=show;show();
 }catch{if(host.isConnected)host.innerHTML=`<div class="vacant">История недоступна. ${btn('retryHistory','Повторить')}</div>`}
}

function studyProgress(index){
 const labels=['Проверяем источники','Готовим профиль специалиста','Задаём вопрос и получаем ответ','Собираем карту деятельности'];
 $('content').innerHTML=`<section class="studyProgress surface" role="status"><h1>${esc(lastProfile.profession)} · ${esc(lastProfile.level)}</h1>
 <p>Шаг ${index+1} из 4</p>
 ${labels.map((text,i)=>`<div class="phase ${i<index?'done':i===index?'now':''}"><span>${i<index?icon('check'):i+1}</span>${text}</div>`).join('')}</section>`;
}
async function launchStudy(){
 const p=lastProfile;
 const previous=work;
 if(previous&&!previous.lastVersion&&(previous.rows.length||previous.question||previous.answer)&&
   !confirm('Начать новое исследование? Незавершённое интервью будет заменено.'))return;
 keepDraft();
 guidedRun=true;
 screenPage('home');
 let step=0;
 try{
  studyProgress(step);
  const c=selectedCorpus;
  if(!c||!c.snapshot_id||!c.sources?.length||c.profession!==p.profession)throw Error('Выберите профессию с источниками.');
  validateCorpus(p,c);
  work={...p,corpus:c,rows:[],question:'',answer:'',mode:'manual',persona:null};
  studyProgress(++step);
  await agent('persona',false);
  studyProgress(++step);
  await agent(false,false);
  await agent(true,false);
  studyProgress(++step);
  await compose(false);
  resultView();
 }catch(error){
  if(step===0){work=previous;home();throw error}
  const failed=work;
  $('content').innerHTML=`<section class="surface studyProgress" role="alert">
    <h1>Исследование приостановлено</h1>
    <p>${esc(p.profession)} · шаг ${step+1} из 4</p>
    <p>${esc(error.message)}</p>
    <div class="row">${btn('resumeInterview',failed.rows.length?'Проверить ответы и повторить сборку':'Продолжить интервью', '', 'primary')}${btn('home','На главную')}</div></section>`;
 }finally{guidedRun=false}
}
function resultView(){
 screenPage('result');
 const acts=[...nodes.values()].filter(n=>n.kind==='action');
 const first=acts.find(n=>sourceIds(n).some(id=>resolveSource(id)))||acts[0];
 const synthetic=data.interview?.mode==='synthetic';
 $('content').innerHTML=`<section id="resultView">
 <button class="plain" data-do="home">← Все исследования</button>
 <div class="resultTop"><div><h1>${esc(data.profession)}${data.level?' · '+esc(data.level):''}</h1>
 <p>Версия ${esc(data.version)} · Источников — ${arr(data.sources).length} · Действий — ${acts.length}</p></div>
 <button class="primary" data-do="map">Открыть карту ${icon('arrow')}</button></div>
 <div class="resultGrid"><section class="surface"><h2>Что делает специалист</h2>
 ${first?`<div id="actionList">${acts.map(a=>`<button data-do="readAction" data-id="${esc(a.id)}">${esc(a.title)}${icon('next')}</button>`).join('')}</div>`:'<p>Конкретных действий пока нет. Уточните у специалиста, что он делает и как проверяет результат.</p>'}
 ${work?btn('agents','Продолжить интервью'):''}</section>
 <section class="surface" id="actionDetails"></section></div>
 <p>${isExample()?'Учебные данные.':synthetic?'Ответы сформированы по источникам. Проверьте их у специалиста перед утверждением карты.':'Сверьте описание с ответами специалиста и материалами исследования.'}</p>
 </section>`;
 if(first)readAction(first.id);
 else $('actionDetails').innerHTML='<h2>Интервью</h2>'+messages().map(m=>field(m.speaker==='interviewer'?'Вопрос':'Ответ',m.text)).join('');
}
function readAction(id){
 const n=nodes.get(id);
 $('actionList').querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.id===id)));
 const proof=sourceIds(n).filter(key=>resolveSource(key));
 const items=links(id).map(l=>arr(data.zun_items).find(z=>z.id===l.zun_id)).filter(Boolean);
 const result=n.expected_result||n.result;
 $('actionDetails').innerHTML=`<span class="chip">${esc(nodeStatus(n).text)}</span>
 <h2>${esc(n.title)}</h2>
 ${field('Задача',nodes.get(n.parent_id)?.title)}
 ${field('Условия',n.context||n.situation)}
 ${field('Инструменты',n.tool||n.tools)}
 ${field('Ожидаемый результат',result)}
 ${!result?'<p class="missing">Уточните, как специалист проверяет результат этой работы.</p>':''}
 <h3>На чём основан вывод</h3>${interviewBlock(n)}
 ${proof.map(key=>nodeSource(n,key,true)).join('')||'<p>Источник не привязан.</p>'}
 <h3>Знания, умения и навыки</h3>
 ${items.map(z=>field(zunNames[z.kind],z.description)).join('')||'<p>Пока не указаны. Что должен освоить студент для этого действия?</p>'}
 <div class="row">${btn('showAction','Показать на карте',id,'primary')}${btn('newOutcome','Добавить ЗУН',id)}</div>`;
}
function showAction(id){
 screenPage('map');
 select(id,true);
}
