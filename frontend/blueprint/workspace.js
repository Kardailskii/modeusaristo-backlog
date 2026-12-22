let selectedCorpus,sourceIndex=0,modeLabel='Локальный режим',agentMode='';
function screenPage(name){
 const map=name==='map';
 $('workspace').hidden=map;
 document.querySelector('main').hidden=!map;
 document.querySelectorAll('nav button').forEach(b=>b.classList.toggle('active',b.dataset.do===name));
 document.querySelectorAll('.tools button:not([data-do=open])').forEach(b=>b.hidden=!map);
 $('problem').hidden=true;
 $('workspace').scrollTop=0;
 document.body.dataset.tab=name;
}
function renderScout(list){
 const current=window._newProfession||work?.profession||selectedCorpus?.profession||'Python Developer';
 $('content').innerHTML=`<div class="pageHead"><div><small>SCOUT &nbsp; / &nbsp; СБОР ДАННЫХ</small><h1>Источники профессии</h1></div>
 <div class="row">${btn('refresh','Запустить сбор')+btn('status','Статус сбора')}</div></div>
 <div class="surface filters"><label>Профессия<select id="profession">${list.map(p=>`<option ${p===current?'selected':''}>${esc(p)}</option>`).join('')}</select></label>
 <label>Уровень<select id="level">${['Junior','Middle','Senior'].map(p=>`<option ${p===work?.level?'selected':''}>${p}</option>`).join('')}</select></label>
 ${btn('reloadSource','Обновить список')+btn('addProfession','＋ Добавить профессию','','minor')+btn('snapshot','Перейти к агентам →','','primary')}</div>
 <div id="progress" role="status"></div><div id="corpus"></div>`;
 $('profession').onchange=()=>fetchCorpus().catch(fail);
}
let corpusEpoch=0;
async function fetchCorpus(){
 const epoch=++corpusEpoch,p=profile();
 $('corpus').innerHTML='<p>Читаем снимок Scout…</p>';
 $('progress').textContent='';
 selectedCorpus=null;
 const c=await api(query('/scout/corpus',{profession:p.profession}));
 if(document.body.dataset.tab!=='research'||epoch!==corpusEpoch||!$('corpus')||profile().profession!==p.profession)return;
 selectedCorpus=c;
 const list=arr(c.sources),v=list.filter(s=>s.source_type==='vacancy').length;
 const stats=[['Вакансии',v],['Обсуждения',list.length-v],['Исключено при проверке',c.excluded_count||0]];
 $('corpus').innerHTML=`<div class="metrics">${stats.map(([label,n])=>`<div class="surface"><span>${label}</span><b>${n}</b></div>`).join('')}</div>
 <div class="split"><div class="surface"><div class="row between"><h2>Записи Scout</h2><select id="type" aria-label="Тип источника"><option value="">Все</option><option value="vacancy">Вакансии</option><option value="discussion">Обсуждения</option></select></div>
 <input id="filter" placeholder="Поиск по тексту и названию"><div id="records"></div></div><div class="surface" id="detail"></div></div>
 <details><summary>База знаний · ${esc(c.profession)}</summary><pre>${esc(JSON.stringify(c.knowledge_base||'База ещё не сформирована',null,2))}</pre></details>`;
 $('type').onchange=corpusPage;$('filter').oninput=corpusPage;corpusPage();
 const errors=Object.values((c.knowledge_base&&c.knowledge_base.source_errors)||{});
 if(errors.length&&$('progress'))$('progress').textContent='Часть источников не ответила, использованы данные прошлого снимка: '+errors.join('; ');
}
function corpusPage(){
 const q=$('filter').value.toLowerCase(),t=$('type').value;
 const ids=selectedCorpus.sources.map((s,i)=>i).filter(i=>{
  const s=selectedCorpus.sources[i];return (!t||s.source_type===t)&&[s.title,s.name,s.text,s.source_id].join(' ').toLowerCase().includes(q);
 });
 $('records').innerHTML=ids.map(i=>{const s=selectedCorpus.sources[i];return `<button data-do="record" data-id="${i}" class="item"><small>${esc(s.source)} · ${esc(s.source_type==='vacancy'?'Вакансия':'Обсуждение')}</small>${esc(s.name||s.title||s.text.slice(0,95))}</button>`}).join('')||'<p>Подходящих записей нет.</p>';
 showRecord(ids[0]);
}
function showRecord(i){
 sourceIndex=Number(i);
 const s=selectedCorpus.sources[sourceIndex];
 document.querySelectorAll('#records button').forEach(b=>b.classList.toggle('active',Number(b.dataset.id)===sourceIndex));
 $('detail').innerHTML=s?`<div class="row between"><h2>Исходная запись</h2><span class="chip ok">В снимке</span></div>${sourceCard(s,s.source_id)}${field('Снимок',s.snapshot_id)}${field('Получено',selectedCorpus.captured_at)}<details><summary>JSON записи</summary><pre>${esc(JSON.stringify(s,null,2))}</pre></details>`:'<p>Выберите другую профессию или запустите сбор, затем обновите список.</p>';
}
function agentHeader(w){
 return `<div class="pageHead"><div><small>ИССЛЕДОВАНИЕ &nbsp; / &nbsp; ${esc(modeLabel)}</small><h1>Агенты и интервью</h1></div>${btn('research','К источникам')}</div>
 <div class="split"><div class="surface"><div class="row between"><h2>Persona</h2>${btn('persona',w.persona?'Пересобрать профиль':'Создать профиль')}</div>
 ${field('Снимок Scout',w.corpus.snapshot_id)}${field('Исследование',w.rid)}
 ${w.persona?field('Роль',w.persona.role_boundaries?.join(', '))+field('Функции',w.persona.functions.join('\n'))+field('Что уточнить',w.persona.gaps?.join('\n'))+`<details><summary>Факты и источники · ${w.facts.length}</summary>${w.facts.map(f=>field(f.fact_id,f.fragment)).join('')}</details>`:'<p>Соберите профиль из выбранных записей или введите реплики специалиста вручную.</p>'}
 <div class="box"><h3>Interviewer → Expert</h3><p>Запросите вопрос, проверьте формулировку и получите ответ. ${agentMode==='ollama'?'Агенты отвечают через Ollama по фактам снимка.':agentMode==='extractive'?'В локальном режиме Expert выбирает фрагмент вакансии.':'Ответы формируют агенты n8n.'}</p></div>
 <div class="box"><h3>Synthesizer</h3><p>Соберите карту после первого ответа. Реплик в интервью — ${w.rows.length*2}.</p></div>
 ${w.proof?field('Источники ответа',w.proof.ids.join(', ')):''}
 <details><summary>Пакет интервью</summary><pre>${esc(JSON.stringify(transcript(w),null,2))}</pre></details></div>`;
}
function addNode(){
 modal('Добавить блок','<p>Выберите готовый блок. Он появится на холсте. Блоки можно перетаскивать из панели «Блоки» в любое место чертежа, свободно двигать и соединять: за кружок на правом краю карточки протяните нитку к любому другому блоку.</p><div class="row">'+btn('block:function','Функция','','minor')+btn('block:task','Задача','','minor')+btn('block:action','Действие','','minor')+btn('block:zun','ЗУН','','minor')+'</div><p class="muted">Сейчас выбран: '+esc(chosen.id+' · '+labels[chosen.depth]+' · '+chosen.title)+'</p>');
}
function createNode(){
 const parent=nodes.get($('parent').value),title=$('nodeName').value.trim();
 if(!parent||parent.depth===3||!title)throw Error('Выберите родителя и заполните название.');
 const n={id:'u-'+crypto.randomUUID().slice(0,8),parent_id:parent.id,title,kind:kinds[parent.depth+1],context:$('context').value.trim(),expected_result:$('result').value.trim(),operationality:'uncertain',review_status:'needs_evidence',origin:'manual'};
 data.nodes.push(n);nodes.set(n.id,{...n,depth:parent.depth+1,children:[]});parent.children.push(nodes.get(n.id));
 dirty=true;view.branch=null;$('dialog').close();select(n.id);fit();if(view.z<.64){view.z=.86;center()}
 $('subtitle').querySelector('#scope').textContent='Узлов '+nodes.size;
}
