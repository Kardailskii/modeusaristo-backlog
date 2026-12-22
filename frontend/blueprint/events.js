function help() {
  modal(
    'Навигация по карте',
    `<p>Потяните свободное поле, чтобы переместить карту. Колесо меняет масштаб. Карточку можно свободно перетащить в любое место холста — координаты сохранятся.</p>
 <p>Чтобы изменить структуру, перетащите задачу на карточку другой функции, а действие — на карточку задачи. Допустимые родители подсвечиваются, пунктир показывает будущую связь. Перенос сохраняет ID, потомков, ЗУН и связи; отменить его можно кнопкой «Отменить перенос» в инспекторе или через меню «Переместить…».</p>
 <p>Панель «Блоки» над картой: перетащите Функцию, Задачу, Действие или ЗУН в любое место чертежа — или нажмите на блок. Кнопка «＋ Узел» предлагает тот же выбор.</p>
 <p>Чтобы связать блоки, схватите за кружок на правом краю карточки и протяните нитку к любому другому блоку. Связь можно удалить щелчком по линии или кнопкой в инспекторе. Структурные линии показывают вложенность, а связи — произвольные отношения между блоками.</p>
 <p>Плюс или минус на карточке раскрывает и сворачивает ветвь. Поиск по названию или ID открывает даже скрытый узел. Путь под картой ведёт к родителям.</p>
 <p>Нажмите / для поиска, Enter для перехода, + или − для масштаба, 0 для обзора. Стрелки перемещают холст.</p>
 <p>В инспекторе любого узла доступны кнопки «Редактировать узел» и «＋ ЗУН». ЗУН можно добавлять к любому действию, в том числе несколько подряд. Сохраните изменения перед сменой карты. Раскладка хранится в браузере отдельно для каждой версии.</p>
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
  if (paletteBlock) return;
  e.preventDefault();
  if (!$('dialog').open) document.body.classList.add('drop');
};
window.ondragleave = (e) => {
  if (!e.relatedTarget) document.body.classList.remove('drop');
};
window.ondrop = (e) => {
  if (paletteBlock) return;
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
  map:()=>{screenPage('map');if(view.w!==stage.clientWidth||view.h!==stage.clientHeight)fit()},agents:()=>openAgents(),
  persona:()=>agent("persona"),addNode,createNode,createBlock,editNode,saveNode,moveNode,applyMove,undoMove,
  reviewNode:()=>openNodeReview('approved'),requestChanges:()=>openNodeReview('changes_requested'),applyNodeReview,
  reviewZun:(id)=>openLinkReview(id,'approved'),changesZun:(id)=>openLinkReview(id,'changes_requested'),applyLinkReview,
  editZun,applyZunEdit,deleteNode,confirmDelete,
  quality:openQuality,qualityFilter:setQualityFilter,qualityKindChanged,qualityGo,
  versions:openVersions,versionsDiff,exportVersion,
  newMap:newMapDialog,createBlankMap,publishMap,interview:openInterview,attachInterviewSources,addInterviewRound,interviewSuggest,interviewExpert,
  addProfession:openAddProfession,suggestProfession,saveProfession,
  unlink:(id)=>removeConnection(id),corpusPage,record:showRecord,
  'block:function':()=>openBlockForm('function',chosen.id),'block:task':()=>openBlockForm('task',chosen.id),
  'block:action':()=>openBlockForm('action',chosen.id),'block:zun':()=>openBlockForm('zun',chosen.id),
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
    data.positions = {};
    view.positions = {};
    view.offsets = [];
    dirty = true;
    overview();
    inspect();
    remember();
    toast('Раскладка восстановлена. Сохраните карту, если она сохранена на сервере.');
    $('dialog').close();
  },
  open: openMenu,
  file: () => $('file').click(),
  demo: () => {keepDraft();load(demo());work=null;selectedCorpus=null},
  close: () => $('dialog').close(),
  export: () =>
    modal(
      'Экспорт карты',
      '<p><b>Краткий отчёт</b> — для чтения и обсуждения: паспорт качества, функции/задачи/действия, таблица ЗУН, решения методолога и открытые вопросы. <b>Полный отчёт</b> дополнительно содержит все источники, цитаты и реплики интервью.</p><div class="row" style="flex-wrap:wrap">' +
        btn('md', 'Краткий отчёт (Markdown)', '', 'primary') +
        btn('mdFull', 'Полный отчёт (Markdown)') +
        btn('json', 'JSON для редактора') +
        '</div>',
    ),
  json: () => download(),
  md: () => download('md'),
  mdFull: () => download('md', true),
  meta: metadata,
  save,
  lookup,
  remote,
  help,
  addZ,
  attach,
  suggestZun,
  attachSuggestions,
  unlinkZun: removeZunLink,
  confirmUnlinkZun,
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
  if (['remote', 'demo', 'lookup'].includes(target.dataset.do) && !canReplace()) return;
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
  if (id) remote(id).catch(fail);else openMapLanding().catch(fail);
}
