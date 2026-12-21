"""Pin every scoped agent request to the same immutable corpus."""
from database import db_manager as db
from Boyscout.corpus import read_snapshot
from synthesizer.contracts import require


def attach_snapshot(research_id, supplied, requested_id):
    research=db.get_research(research_id)
    require(research,"Нет исследования")
    supplied=supplied or {}
    sid=requested_id or supplied.get("snapshot_id")
    snapshot=read_snapshot(db.DB_PATH,research["profession"],sid)
    if sid:
        require(snapshot is not None,"Снимок Scout не найден для этой профессии")
    if not snapshot:
        require("sources" not in supplied,"Архив Scout недоступен")
        return None
    sid=snapshot["snapshot_id"]
    require(supplied.get("snapshot_id",sid)==sid and supplied.get("sources",snapshot["sources"])==snapshot["sources"],"Данные отличаются от архива Scout")
    if not db.get_snapshot(research_id,sid):
        db.create_snapshot(research_id,sid,snapshot)
    return {"research_id":research_id,"snapshot_id":sid}


def context(request):
    rid,sid=request.research_id,request.snapshot_id
    if not rid and not sid:
        require(not getattr(request,"scout_snapshot_id",None),"Не задано исследование")
        return None,None
    require(rid and sid,"Нужны оба идентификатора исследования и снимка")
    research=db.get_research(rid)
    stored=db.get_snapshot(rid,sid)
    require(research and stored,"Снимок не найден в исследовании")
    require(getattr(request,"profession",research["profession"])==research["profession"],"Профессия не совпадает с исследованием")
    source=stored["sources"]
    require(not getattr(request,"scout_snapshot_id",None) or request.scout_snapshot_id==source.get("snapshot_id"),"Запрошен другой снимок Scout")
    return research,source


def bind_corpus(request,payload):
    owner,archive=context(request)
    if not owner:
        return
    if "level" in request.model_fields_set:
        require(request.level==owner["level"],"Уровень не совпадает с исследованием")
    payload["level"]=owner["level"]
    if "sources" not in archive:
        payload["scout"]=archive
        return
    supplied=request.scout or {}
    sid=archive["snapshot_id"]
    require(supplied.get("snapshot_id",sid)==sid,"Подмена снимка Scout")
    records=archive["sources"]
    valid={s["source_id"]:s for s in records}
    for item in supplied.get("vacancies",[])+supplied.get("forum_discussions",[])+request.sources:
        key=item.get("source_id") or item.get("id")
        require(isinstance(key,str) and key in valid,"Неизвестный источник")
        for field in ("source_version","text","snapshot_id","url","profession"):
            require(item.get(field,valid[key].get(field))==valid[key].get(field),"Изменён источник "+key)
    payload["scout_snapshot_id"]=sid
    payload["sources"]=records
    payload["scout"]={
        "profession":owner["profession"],"snapshot_id":sid,
        "vacancies":[s for s in records if s["source_type"]=="vacancy"],
        "forum_discussions":[s for s in records if s["source_type"]=="discussion"],
        "knowledge_base":archive.get("knowledge_base"),
        "data_mode":"mock" if supplied.get("data_mode")=="mock" else "real",
    }
