function help() {
  modal(
    'Навигация по карте',
    `<p>Потяните свободное поле, чтобы переместить карту. Колесо меняет масштаб. За карточку можно перетащить узел, сохранив родительскую связь.</p>
 <p>Плюс или минус на карточке раскрывает и сворачивает ветвь. Поиск по названию или ID открывает даже скрытый узел. Путь под картой ведёт к родителям.</p>
 <p>Нажмите / для поиска, Enter для перехода, + или − для масштаба, 0 для обзора. Стрелки перемещают холст.</p>
 <p>В инспекторе действия можно раскрыть обоснования и добавить знания, умения и навыки. Сохраните изменения перед сменой карты. Раскладка хранится в браузере отдельно для каждой версии.</p>
 ${btn('arrange', 'Восстановить раскладку')}`,
  );
}
async function fromFile(file) {
  if (!file || busy) return;
  if (file.size > 30000000) throw Error('Файл больше 30 МБ.');
  let input;
  try {
    input = JSON.parse(await file.text());
  } catch {
    throw Error('Не удалось прочитать JSON. Проверьте формат файла.');
  }
  if (!canReplace()) return;
  ++opening;keepDraft();load(input);work=null;selectedCorpus=null;
  toast('Карта открыта из файла');
}
$('file').onchange = (e) => {
  fromFile(e.target.files[0]).catch(fail);
  e.target.value = '';
};
window.ondragover = (e) => {
  e.preventDefault();
  if (!$('dialog').open) document.body.classList.add('drop');
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drop');
};
window.ondrop = (e) => {
  e.preventDefault();
  document.body.classList.remove('drop');
  if (!$('dialog').open) fromFile(e.dataTransfer.files[0]).catch(fail);
};
function canReplace() {
  return !dirty || confirm('В карте есть несохранённые изменения. Продолжить без сохранения?');
}
window.addEventListener('beforeunload', (e) => {
  if (dirty) {
    e.preventDefault();
    e.returnValue = '';
  }
});
const actions = {
  map:()=>{screenPage('map');if(view.w!==stage.clientWidth||view.h!==stage.clientHeight)fit()},agents:()=>work?interview():research(true),
  persona:()=>agent("persona"),addNode,createNode,corpusPage,record:showRecord,
  reloadSource:()=>fetchCorpus(),preview:()=>showRecord(0),
  linkSource,
  verify,
  panel: () => {
    document.body.classList.toggle('hide');
    if (!small.matches) fit();
  },
  select: (id) => select(id),
  jump: (id) => select(id, true),
  fold,
  overview,
  center: () => {
    if (small.matches) document.body.classList.add('hide');
    center();
  },
  minus: () => zoom(view.z - 0.125),
  plus: () => zoom(view.z + 0.125),
  reset: () => zoom(1),
  arrange: () => {
    view.offsets = [];
    overview();
    $('dialog').close();
  },
  open: openMenu,
  file: () => $('file').click(),
  demo: () => {keepDraft();load(demo());work=null;selectedCorpus=null},
  close: () => $('dialog').close(),
  export: () =>
    modal(
      'Экспорт карты',
      '<p>Скачайте текущую карту с обоснованиями и связанными ЗУН.</p><div class="row">' +
        btn('json', 'JSON для редактора', '', 'primary') +
        btn('md', 'Отчёт Markdown') +
        '</div>',
    ),
  json: () => download(),
  md: () => download('md'),
  meta: metadata,
  save,
  lookup,
  remote,
  help,
  addZ,
  attach,
  research: () => research(true),
  new: () => research(true),
  snapshot: () => scout(false),
  refresh: () => scout(true),
  status: async () => {
    const r = await api('/scout/status/' + enc(profile().profession));
    $('progress').textContent =
      {
        running: 'Идёт сбор данных',
        completed: 'Сбор завершён. Загрузите источники.',
        idle: 'Сбор не запущен',
        failed: 'Ошибка сбора',
      }[r.status] || r.status;
    if (r.error) $('progress').textContent += ' · ' + r.error;
  },
  suggest: () => agent(false),
  respond: () => agent(true),
  more: addRound,
  compose,
};
$('dialog').oncancel = (e) => {
  ++opening;
  if (busy) e.preventDefault();
};
document.addEventListener('click', async (e) => {
  if (!e.target.closest('.find')) $('matches').hidden = true;
  const target = e.target.closest('button[data-do]');
  if (!target) return;
  if(busy){
    if(target.dataset.do==='map'){screenPage('map');fit()}
    return;
  }
  if (['remote', 'demo', 'compose', 'lookup'].includes(target.dataset.do) && !canReplace()) return;
  $('problem').hidden=true;
  if(target.dataset.do==='remote'){
    const token=opening+1;
    target.setAttribute('aria-busy','true');
    try{await remote(target.dataset.id)}catch(err){if(token===opening)fail(err)}
    finally{target.removeAttribute('aria-busy')}
    return;
  }
  ++opening;
  const html = target.innerHTML;
  try {
    const result = actions[target.dataset.do](target.dataset.id);
    if (result?.then) {
      busy = true;
      if (target.isConnected) {
        target.disabled = true;
        target.textContent = 'Подождите…';
      }
      $('body').inert = true;$('content').inert=true;
      await result;
    }
  } catch (err) {
    fail(err);
  } finally {
    if (busy) {
      busy = false;
      $('body').inert = false;$('content').inert=false;
      if (target.isConnected) {
        target.innerHTML = html;
        target.disabled = false;
      }
    }
  }
});
load(demo());
if (!offline) {
  const id = new URLSearchParams(location.search).get('map');
  if (id) remote(id).catch(fail);else research(true).catch(fail);
}
