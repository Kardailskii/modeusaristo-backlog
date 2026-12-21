"""Shared validation for imported, generated and manually enriched activity maps."""
from copy import deepcopy
from fastapi import HTTPException
from .validator import validate_map


def require(condition, message):
    if not condition:
        raise HTTPException(422, detail=message)


def records(items, field="id"):
    require(isinstance(items,list),"Ожидался массив записей")
    result={}
    for item in items:
        require(isinstance(item,dict),"Некорректная запись")
        key=item.get(field) or item.get("id")
        require(isinstance(key,str) and key.strip() and key not in result, f"Неверный или повторный ID {key}")
        result[key]=item
    return result


def normalized_map(raw):
    """Fill omitted legacy defaults on a copy. Never repair invalid references."""
    m=deepcopy(raw)
    nodes=records(m.get("nodes"))
    require(nodes,"В карте отсутствуют узлы")
    sources=records(m.get("sources",[]),"source_id")
    interview=m.get("interview") or {}
    require(isinstance(interview,dict),"Неверный формат интервью")
    messages=records(interview.get("messages",m.get("transcript",[])))
    for mid,message in messages.items():
        require(isinstance(message.get("text"),str) and message["text"].strip(),f"Пустая реплика {mid}")
        ids=message.get("source_ids",[])
        require(isinstance(ids,list) and all(isinstance(s,str) and s in sources for s in ids),f"Чужой источник реплики {mid}")
    m["available_message_ids"]=list(messages)
    m["available_source_ids"]=list(sources)
    for n in nodes.values():
        nid=n["id"]
        require(all(isinstance(n.get(k,""),str) for k in ("kind","operationality","review_status")),f"Неверный формат узла {nid}")
        if n.get("kind")=="profession":
            require(n.get("title")==m.get("profession"),"Профессия не совпадает с корнем карты")
        n.setdefault("operationality","uncertain")
        n.setdefault("review_status","needs_review")
        ev=n.setdefault("evidence",{})
        require(isinstance(ev,dict),f"{nid}: некорректное обоснование")
        for key,registry in (("evidence_source_ids",sources),("evidence_message_ids",messages)):
            ids=ev.setdefault(key,n.get(key,[]))
            require(isinstance(ids,list) and n.get(key,ids)==ids,f"{nid}: противоречивое поле {key}")
            for item in ids:
                require(isinstance(item,str) and item in registry,f"{nid}: неизвестный ID {item}")
        expected=[messages[mid]["text"] for mid in ev["evidence_message_ids"]]
        require(ev.setdefault("quotes",expected)==expected,f"{nid}: цитата не совпадает с репликой")
        manual=n.get("manual_evidence",[])
        require(isinstance(manual,list),f"{nid}: неверные цитаты")
        for proof in manual:
            require(isinstance(proof,dict),f"{nid}: неверное подтверждение")
            sid=proof.get("source_id")
            require(isinstance(sid,str) and sid in ev["evidence_source_ids"],f"{nid}: неверный источник {sid}")
            row=sources[sid]
            q=proof.get("quote")
            require(isinstance(q,str) and q.strip() and q in (row.get("text") or "")
                    and all(proof.get(k) and proof[k]==row.get(k) for k in ("source_version","snapshot_id")),
                    f"{nid}: неверная цитата или версия {sid}")
    errors=validate_map(m)
    require(not errors,errors)
    zun=records(m.get("zun_items",[]))
    for zid,z in zun.items():
        require(z.get("kind") in ("knowledge","ability","skill") and all(isinstance(z.get(k),str) and z[k].strip() for k in ("description","assessment")),f"Некорректный ЗУН {zid}")
    seen=set()
    for lid,link in records(m.get("action_zun_links",[])).items():
        aid,zid=link.get("action_id"),link.get("zun_id")
        require(isinstance(aid,str) and nodes.get(aid,{}).get("kind")=="action",f"{lid}: нет действия {aid}")
        require(isinstance(zid,str) and zid in zun,f"{lid}: нет ЗУН {zid}")
        require((aid,zid) not in seen and isinstance(link.get("rationale"),str) and link["rationale"].strip(),f"{lid}: повтор или нет обоснования")
        seen.add((aid,zid))
    return m
