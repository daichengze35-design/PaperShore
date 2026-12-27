"""Authenticated, on-demand public rubric preparation, separate from account data."""
from contextlib import closing
import json
import sqlite3
import threading
import time
from fastapi import Request
from app import fail, digest
from criteria import SUPPLEMENTAL, lookup, question_forms


def matches_source(rule, src, ident):
    form = rule.get('type')
    return (rule.get('id') == ident and form in question_forms(src['subject'])
            and src['form'] in ('unknown', form))


class Standards:
    def __init__(self,store,worker):
        self.worker=worker
        self.path=store.path.parent/'public-rules.sqlite3'
        self.active=None
        with closing(sqlite3.connect(self.path)) as db,db:
            db.execute('''CREATE TABLE IF NOT EXISTS rules(
                kind TEXT,id TEXT,version TEXT,status TEXT,body TEXT,created INTEGER,
                PRIMARY KEY(kind,id,version))''')

    def resolve(self,row):
        out=dict(row)
        kind,ident=row['kind'],row['id']
        src=lookup(kind,ident)
        out['preparation']='ready' if row['rubric'] else 'missing'
        out['form']='paper' if kind=='paper' else None
        out['bound_standard']=False
        if not src or src['subject']!=row['subject']:return out
        out['bound_standard']=src['subject'] in SUPPLEMENTAL
        key=(kind,ident,src['version'])
        out['form']=src['form']
        with closing(sqlite3.connect(self.path)) as db:
            known=db.execute('SELECT status,body,created FROM rules WHERE kind=? AND id=? AND version=?',key).fetchone()
            if kind=='question' and (not known or known[0]!='ready'):
                paper=db.execute("SELECT body FROM rules WHERE kind='paper' AND id=? AND version=? AND status='ready'",(src['paper'],src['version'])).fetchone()
                if paper:
                    match=next((r for r in json.loads(paper[0]) if r['id']==ident),None)
                    if match:
                        compatible=matches_source(match,src,ident)
                        known=('ready' if compatible else 'not_short',json.dumps([match],ensure_ascii=False),time.time())
        out['rubric']=None
        if known and (known[0]=='ready' or time.time()-known[2]<{'error':40,'not_short':86400,'incomplete':3600}.get(known[0],0)):
            out['preparation']=known[0]
            if known[0]=='ready':
                out['rubric']=known[1]
                if kind=='question':out['form']=json.loads(known[1])[0]['type']
            elif known[0]=='not_short':out['form']='other'
        else:
            out['preparation']='working' if self.active==key else 'pending'
        return out

    def start(self,kind,ident,account,attempt):
        from notebook import find,graded
        worker=self.worker
        with worker.condition:
            with worker.store.read() as db:
                item=self.resolve(find(db,kind,ident))
                if graded(db,account,kind,ident):fail(409,'ALREADY_GRADED','该题卷已判分')
            if item['preparation']!='pending':return {'status':item['preparation']}
            if self.active or worker.stopping or worker.active or worker.pending or not worker.ready():
                fail(503,'SERVICE_BUSY','当前服务繁忙，请稍后再试')
            src=lookup(kind,ident)
            attempt('criteria:'+digest(account),12,3600)
            self.active=(kind,ident,src['version'])
            thread=threading.Thread(target=self._generate,args=(self.active,),daemon=True,name='prepare-standard')
            try:thread.start()
            except BaseException:
                self.active=None
                raise
            return {'status':'working'}

    def _generate(self,key):
        kind,ident,version=key
        status,body='error',None
        try:
            result=self.worker.engine.prepare(kind,ident)
            if result.get('version')!=version:raise ValueError('source version changed')
            if result['status']=='ready':
                rules=result['rules']
                src=lookup(kind,ident)
                if not src or src['version']!=version:
                    raise ValueError('source no longer current')
                if not rules or (kind=='question' and (len(rules)!=1 or not matches_source(rules[0],src,ident))):
                    raise ValueError('invalid rule binding')
                body=json.dumps(rules,ensure_ascii=False,separators=(',',':'))
                status='ready'
            elif result['status'] in ('not_short','incomplete'):status=result['status']
        except Exception as exc:
            import sys
            sys.stderr.write('criteria unavailable: '+type(exc).__name__+'\n')
        finally:
            try:
                with closing(sqlite3.connect(self.path)) as db,db:
                    db.execute('INSERT OR REPLACE INTO rules VALUES(?,?,?,?,?,?)',(*key,status,body,int(time.time())))
            finally:
                with self.worker.condition:
                    self.active=None
                    self.worker.condition.notify_all()


def add_standards(router,store,identity,worker,attempt):
    standards=Standards(store,worker)
    worker.standards=standards
    store.standards=standards

    @router.post('/grading/criteria/{kind}/{ident}')
    def prepare(kind:str,ident:str,request:Request):
        user=identity(request,True)['id']
        return standards.start(kind,ident,user,attempt)
