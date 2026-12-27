import base64
import json

from fastapi import Request

from app import LIMITS, PREFIX, business_day, fail
from catalog import ACCOUNT_SUBJECTS as SUBJECTS, SCORING
from criteria import question_forms

PAGE = 30
SHORT_QUESTIONS = frozenset(json.loads((SCORING / 'short-questions.json').read_bytes()))


def show_grading(item):
    if item['kind'] == 'paper':
        return True  # Availability and the reason for missing evidence live in unavailable().
    supported = question_forms(item['subject'])
    if item['rubric']:
        rules = json.loads(item['rubric'])
        return bool(rules) and all(rule.get('type') in supported for rule in rules)
    if isinstance(item, dict) and item.get('form'):
        return item['form'] in supported or (item['form'] == 'unknown' and 'choice' in supported)
    return item['id'] in SHORT_QUESTIONS


def find(db, kind, ident):
    if kind not in LIMITS or not 1 <= len(ident) <= 180:
        fail(404,'NOT_FOUND','未找到题卷')
    result = db.execute('SELECT * FROM targets WHERE kind=? AND id=?',(kind,ident)).fetchone()
    if not result:
        fail(404,'NOT_FOUND','未找到题卷')
    return result


def reports(db, account, kind, ident):
    own = db.execute('SELECT id,score,maximum FROM reports WHERE account=? AND kind=? AND target=?',(account,kind,ident)).fetchall()
    out = [dict(row, url=PREFIX+'/grading/reports/'+row['id'], mapped=False) for row in own]
    if kind == 'question':
        for row in db.execute('SELECT report AS id,score,maximum FROM mapped WHERE account=? AND target=? ORDER BY created DESC,report DESC',(account,ident)):
            out.append(dict(row, url=PREFIX+'/grading/reports/'+row['id']+'?question='+ident, mapped=True))
    return out


def graded(db, account, kind, ident):
    key = (account, kind, ident)
    if db.execute('SELECT 1 FROM reports WHERE account=? AND kind=? AND target=?', key).fetchone():
        return True
    return kind == 'question' and db.execute(
        'SELECT 1 FROM mapped WHERE account=? AND target=? LIMIT 1', (account, ident)
    ).fetchone() is not None


def unavailable(db, store, account, item, enabled):
    kind, ident = item['kind'], item['id']
    if graded(db, account, kind, ident):
        return (409,'QUESTION_ALREADY_GRADED' if kind=='question' else 'PAPER_ALREADY_GRADED', '每题仅支持一次AI判分' if kind=='question' else '该卷已判分')
    if not item['rubric'] or not show_grading(item):
        stage=item.get('preparation') if isinstance(item,dict) else None
        if stage=='error':return (503,'CRITERIA_ERROR','核验暂时失败，请稍后重试')
        if stage in ('pending','working'):return (409,'PREPARE_REQUIRED','请先核验答案和评分标准')
        return (422,'GRADING_UNAVAILABLE','该卷答案尚未完善，暂不支持AI判分' if kind=='paper' else '该题答案尚未完善，暂不支持AI判分')
    if not enabled:
        return (503,'SERVICE_BUSY','当前服务繁忙，请稍后再试')
    if db.execute("SELECT 1 FROM jobs WHERE account=? AND state IN ('accepted','running')",(account,)).fetchone():
        return (409,'GRADING_IN_PROGRESS','已有判卷任务进行中')
    count = db.execute("SELECT COUNT(*) FROM jobs WHERE account=? AND day=? AND kind=? AND state IN ('succeeded','needs_review')",(account,business_day(store.now()),kind)).fetchone()[0]
    if count >= LIMITS[kind]:
        return (429,'DAILY_QUOTA_EXCEEDED','今日AI判卷额度已用完，请明日再试')
    return None


def cursor_decode(cursor, *, mixed=False):
    if cursor is None:
        return None
    try:
        if not 0<len(cursor)<500:
            raise ValueError
        value = json.loads(base64.urlsafe_b64decode(cursor.encode()+b'='*(-len(cursor)%4)))
        if not isinstance(value,list) or len(value)!=(3 if mixed else 2) or type(value[0]) is not int or not isinstance(value[1],str) or len(value[1])>180:
            raise ValueError
        if mixed and (not isinstance(value[2],str) or value[2] not in LIMITS):
            raise ValueError
        return tuple(value)
    except (TypeError, UnicodeError, ValueError):
        fail(422,'INVALID_CURSOR','分页参数无效')


def cursor_encode(value):
    return base64.urlsafe_b64encode(json.dumps(value,separators=(',',':')).encode()).rstrip(b'=').decode()


def display(db, account, row):
    refs = reports(db,account,row['kind'],row['id'])
    for alias in ('manual','favorite'):
        assert alias in row.keys()
    scored_wrong=any(ref['score'] is not None and ref['maximum'] is not None
                     and float(ref['score'])<float(ref['maximum']) for ref in refs)
    return {'id':row['id'],'kind':row['kind'],'subject':row['subject'],'title':row['title'],
            'locator':json.loads(row['locator']),'tags':json.loads(row['tags']),
            'manualWrong':row['wrong_at'] is not None if 'wrong_at' in row.keys() else False,
            'gradedWrong':scored_wrong,
            'favorite':bool(row['favorite']),'manual':bool(row['manual']) and not refs,
            'graded':bool(refs),
            'done':bool(refs) or row['done_at'] is not None,'reports':refs,
            'score':refs[0]['score'] if refs else None,'maximum':refs[0]['maximum'] if refs else None}


WITH_STATE = '''WITH owned_progress AS (
 SELECT kind,target,MAX(updated) AS done_at,MAX(manual) AS manual FROM (
 SELECT kind,target,updated,manual FROM progress WHERE account=:account
 UNION ALL SELECT kind,target,created,0 FROM reports WHERE account=:account
 UNION ALL SELECT 'question',target,created,0 FROM mapped WHERE account=:account
 ) GROUP BY kind,target
 ) SELECT t.*, CASE WHEN f.created IS NOT NULL THEN 1 ELSE 0 END AS favorite,
 COALESCE(p.manual,0) AS manual,p.done_at,f.created AS favorite_at,
 w.created AS wrong_at,
 CASE WHEN w.created IS NULL THEN a.wrong_at WHEN a.wrong_at IS NULL THEN w.created
      ELSE MAX(w.created,a.wrong_at) END AS correction_at
 FROM targets t LEFT JOIN favorites f ON f.account=:account AND f.kind=t.kind AND f.target=t.id
 LEFT JOIN owned_progress p ON p.kind=t.kind AND p.target=t.id
 LEFT JOIN manual_wrong w ON w.account=:account AND w.kind=t.kind AND w.target=t.id
 LEFT JOIN (
  SELECT target,MAX(created) AS wrong_at FROM (
   SELECT target,created FROM reports WHERE account=:account AND kind='question'
    AND CAST(score AS REAL)<CAST(maximum AS REAL)
   UNION ALL SELECT target,created FROM mapped WHERE account=:account
    AND CAST(score AS REAL)<CAST(maximum AS REAL)
  ) GROUP BY target
 ) a ON t.kind='question' AND a.target=t.id
'''


def add_notebook(router,store,identity,grading_ready=lambda:False):
    with store.tx() as db:
        db.execute('''CREATE TABLE IF NOT EXISTS manual_wrong(
            account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
            kind TEXT NOT NULL CHECK(kind='question'),target TEXT NOT NULL,created INTEGER NOT NULL,
            PRIMARY KEY(account,kind,target),FOREIGN KEY(kind,target) REFERENCES targets(kind,id))''')

    @router.get('/notebook/done')
    def done_locations(subject:str,request:Request):
        user=identity(request)['id']
        if subject not in SUBJECTS:
            fail(422,'INVALID_FILTER','分类无效')
        # Use the same three completion sources as the notebook. No report contents.
        with store.read() as db:
            rows=db.execute('''WITH completed(kind,target) AS (
                SELECT kind,target FROM progress WHERE account=:account
                UNION SELECT kind,target FROM reports WHERE account=:account
                UNION SELECT 'question',target FROM mapped WHERE account=:account
            ) SELECT t.locator FROM completed c JOIN targets t
              ON t.kind=c.kind AND t.id=c.target WHERE t.subject=:subject''',
              {'account':user,'subject':subject})
            locations=[]
            for row in rows:
                loc=json.loads(row['locator'])
                if 'part' not in loc:
                    locations.append([loc['paper'],loc.get('question')])
            return locations

    @router.get('/targets/{kind}/{ident}')
    def target(kind:str,ident:str,request:Request):
        user=identity(request)['id']
        with store.read() as db:
            item=find(db,kind,ident)
            row=db.execute(WITH_STATE+' WHERE t.kind=:kind AND t.id=:ident',{'account':user,'kind':kind,'ident':ident}).fetchone()
            item=store.standards.resolve(item)
            status=item['preparation']
            reason=unavailable(db,store,user,item,grading_ready() if status=='ready' else False)
            state=display(db,user,row)
            return dict(state,showGrading=show_grading(item),eligible=reason is None,
                        preparation=None if state['graded'] else status,
                        checkType=item['form']=='unknown' and not item.get('bound_standard') and not state['graded'],
                        reason=reason[2] if reason else None)

    @router.get('/target-id')
    def lookup(subject:str,paper:str,request:Request,question:str|None=None):
        identity(request)
        from catalog import target_id
        if subject not in SUBJECTS or not 1<=len(paper)<=180 or question is not None and not 1<=len(question)<=80:
            fail(404,'NOT_FOUND','未找到题卷')
        if subject=='politics' and ':' in paper:
            paper=paper.split(':',1)[1]
        kind='question' if question is not None else 'paper'
        ident=target_id(subject,paper,question)
        with store.read() as db:
            item=find(db,kind,ident)
            if item['subject']!=subject:
                fail(404,'NOT_FOUND','未找到题卷')
        return {'id':ident,'kind':kind}

    @router.put('/favorites/{kind}/{ident}',status_code=204)
    def add_favorite(kind:str,ident:str,request:Request):
        user=identity(request,True)['id']
        with store.tx() as db:
            find(db,kind,ident)
            db.execute('INSERT OR IGNORE INTO favorites VALUES(?,?,?,?)',(user,kind,ident,store.now()))

    @router.delete('/favorites/{kind}/{ident}',status_code=204)
    def remove_favorite(kind:str,ident:str,request:Request):
        user=identity(request,True)['id']
        with store.tx() as db:
            find(db,kind,ident)
            db.execute('DELETE FROM favorites WHERE account=? AND kind=? AND target=?',(user,kind,ident))

    @router.put('/notebook/{kind}/{ident}/manual-done',status_code=204)
    @router.delete('/notebook/{kind}/{ident}/manual-done',status_code=204)
    def manual_done(kind:str,ident:str,request:Request):
        user=identity(request,True)['id']
        with store.tx() as db:
            find(db,kind,ident)
            if graded(db, user, kind, ident):
                fail(409, 'GRADED_PROGRESS_LOCKED', 'AI判卷后不可更改已做状态')
            if request.method == 'DELETE':
                db.execute('DELETE FROM progress WHERE account=? AND kind=? AND target=? AND manual=1',
                           (user, kind, ident))
            else:
                db.execute('INSERT OR IGNORE INTO progress VALUES(?,?,?,1,?)',
                           (user, kind, ident, store.now()))

    @router.put('/notebook/question/{ident}/wrong',status_code=204)
    @router.delete('/notebook/question/{ident}/wrong',status_code=204)
    def manual_wrong(ident:str,request:Request):
        user=identity(request,True)['id']
        with store.tx() as db:
            find(db,'question',ident)
            if request.method=='DELETE':
                db.execute("DELETE FROM manual_wrong WHERE account=? AND kind='question' AND target=?",(user,ident))
            else:
                db.execute("INSERT OR IGNORE INTO manual_wrong VALUES(?,'question',?,?)",(user,ident,store.now()))

    def listing(which,request,targetType,subject,tagPath,cursor):
        user=identity(request)['id']
        mixed=targetType=='all'
        if (not mixed and targetType not in LIMITS) or (subject!='all' and subject not in SUBJECTS):
            fail(422,'INVALID_FILTER','分类无效')
        prefix=[]
        if tagPath:
            try:
                if len(tagPath)>1024: raise ValueError
                prefix=json.loads(tagPath)
                if not isinstance(prefix,list) or len(prefix)>3 or any(not isinstance(x,str) or not x or len(x)>200 for x in prefix): raise ValueError
            except ValueError:
                fail(422,'INVALID_FILTER','分类无效')
        after=cursor_decode(cursor,mixed=mixed)
        sort_expr={'favorites':'f.created','notebook':'p.done_at','wrong':'correction_at'}[which]
        where={'favorites':'f.created IS NOT NULL','notebook':'p.done_at IS NOT NULL',
               'wrong':'(w.created IS NOT NULL OR a.wrong_at IS NOT NULL)'}[which]
        with store.read() as db:
            kind_filter='' if mixed else ' AND t.kind=:kind'
            selected=WITH_STATE+f" WHERE {where}{kind_filter} AND (:subject='all' OR t.subject=:subject) ORDER BY {sort_expr} DESC,t.id DESC,t.kind DESC"
            rows=db.execute(selected, {'account':user,'kind':targetType,'subject':subject})
            output=[]; paths=set(); more=False
            for row in rows:
                local=json.loads(row['tags'])
                if targetType=='question': paths.update(map(tuple,local))
                if which=='wrong':
                    at=row['correction_at']
                elif which=='favorites':
                    at=row['favorite_at']
                else:
                    at=row['done_at']
                key=(at,row['id'],row['kind']) if mixed else (at,row['id'])
                if (after and key>=after) or (prefix and not any(x[:len(prefix)]==prefix for x in local)):
                    continue
                if len(output)==PAGE:
                    more=True
                else:
                    output.append((key,row))
            return {'paths':sorted(paths),'items':[display(db,user,row) for _,row in output],
                    'next':cursor_encode(output[-1][0]) if more else None}

    @router.get('/favorites')
    def favorites(request:Request,targetType:str='all',subject:str='all',tagPath:str|None=None,cursor:str|None=None):
        return listing('favorites',request,targetType,subject,tagPath,cursor)

    @router.get('/notebook')
    def notebook(request:Request,targetType:str='all',subject:str='all',tagPath:str|None=None,cursor:str|None=None):
        return listing('notebook',request,targetType,subject,tagPath,cursor)

    @router.get('/wrong')
    def wrong(request:Request,subject:str='all',tagPath:str|None=None,cursor:str|None=None):
        return listing('wrong',request,'question',subject,tagPath,cursor)
