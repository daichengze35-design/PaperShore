from collections import deque
from decimal import Decimal, InvalidOperation
from hashlib import sha256
from io import BytesIO
import json
import re
import threading
from typing import Annotated

from fastapi import File, Form, Request, UploadFile
from fastapi.responses import JSONResponse
from PIL import Image

from app import PREFIX, business_day, fail, id_token
from notebook import cursor_decode, cursor_encode, find, unavailable
from pdf_render import RenderBudget, RenderError, render_pdf, renderer_available

FILE_LIMITS = {'question': 5 * 1024 * 1024, 'paper': 15 * 1024 * 1024}
BUSY = '当前服务繁忙，请稍后再试'
UNCLEAR = '答卷不清晰，请人工核对'


class AbnormalOrder(Exception):
    pass


def decimal(value):
    if type(value) not in (int, str) or not re.fullmatch(r'(?:0|[1-9][0-9]{0,4})(?:\.[0-9]{1,4})?', str(value)):
        raise ValueError('Invalid score')
    try:
        return Decimal(value)
    except InvalidOperation as exc:
        raise ValueError('Invalid score') from exc


def score_text(value):
    flat = format(value, 'f')
    return flat.rstrip('0').rstrip('.') if '.' in flat else flat


def text(value):
    if not isinstance(value, str) or len(value) > 3000:
        raise ValueError('Invalid answer text')
    value = value.replace('\r',' ').replace('\n',' ').replace('\t',' ')
    value = ''.join(c for c in value if ord(c) >= 32)
    return value.translate(str.maketrans({'<':'&lt;','>':'&gt;','|':'\\|'}))


def parts(detail):
    if isinstance(detail,list):
        if len(detail)>40:
            raise ValueError('Too many answer fields')
        return '   '.join(text(x) for x in detail)
    return text(detail)


def section(row):
    lines=[f"{row['label']}. 作答：{row['answer']}", '', f"    答案：{row['standard']}", '', f"    得分：{row['points']}"]
    if row['type']=='short':
        lines.extend(('', f"    失分原因：{row['reason']}"))
    return '\n'.join(lines)


def report(kind, rubric, result):
    if not isinstance(result,dict) or not isinstance(rubric,list) or not rubric or len(rubric)>300:
        raise ValueError('Invalid rubric or result')
    if result.get('status')=='wrong_order':
        raise AbnormalOrder
    unclear=result.get('status')=='needs_review'
    if not unclear and result.get('status')!='succeeded':
        raise ValueError('Model did not produce a report')
    identifiers=[item['id'] for item in rubric]
    if len(set(identifiers))!=len(identifiers):
        raise ValueError('Repeated rubric element')
    answers=result.get('answers',[])
    if not isinstance(answers,list) or len(answers)>len(rubric):
        raise ValueError('Invalid answer list')
    if not unclear and [entry['id'] for entry in answers]!=identifiers:
        raise AbnormalOrder
    mapping=[]; rows=[]; total=Decimal(0); possible=Decimal(0)
    for i, item in enumerate(rubric):
        form=item['type']
        if form not in {'choice','fill','short'}:
            raise ValueError('Unknown question type')
        answer={} if unclear else answers[i]
        maximum=decimal(item['max'] if item.get('max') is not None else answer.get('max')) if not unclear or item.get('max') is not None else None
        points=None if unclear else decimal(answer.get('score'))
        if maximum is not None:
            possible+=maximum
        if points is not None:
            if maximum is None or not 0<=points<=maximum:
                raise ValueError('Score exceeds rubric')
            total+=points
        point_text=score_text(points) if points is not None else None
        max_text=score_text(maximum) if maximum is not None else None
        data={'label':text(str(item['label'])),'type':form,'answer':UNCLEAR if unclear else parts(answer.get('answer','')),
              'standard':parts(item['answer']),'points':f'{point_text}/{max_text}' if point_text is not None else '待核',
              'reason': '' if unclear or form!='short' else text(answer.get('reason',''))}
        rows.append(data)
        if kind=='paper':
            mapping.append((item['id'],section(data),point_text,max_text))
    if kind=='question':
        if unclear:
            markdown=UNCLEAR
        elif len(rows)==1:
            row=rows[0]
            markdown=f"作答：{row['answer']}\n\n答案：{row['standard']}\n\n得分：{row['points']}\n\n失分原因：{row['reason']}"
        else:
            markdown='\n\n'.join(map(section,rows))
    elif unclear:
        markdown=UNCLEAR
    else:
        chunks=[f'总分：{score_text(total)}/{score_text(possible)}']
        for form,title in [('choice','选择题'),('fill','填空题'),('short','简答题')]:
            selected=[row for row in rows if row['type']==form]
            if not selected:
                continue
            chunks.append(f'## {title}')
            if form=='choice':
                for j in range(0,len(selected),10):
                    block=selected[j:j+10]
                    def line(name,key):
                        values=[r[key] for r in block]+['']*(10-len(block))
                        return '| ' + ' | '.join([name,*values]) + ' |'
                    chunks.append('\n'.join((line('题号','label'),'| '+' | '.join(['---']*11)+' |',line('作答','answer'),line('答案','standard'),line('得分','points'))))
            else:
                chunks.extend(map(section,selected))
        markdown='\n\n'.join(chunks)
    if len(markdown.encode()) > 256*1024:
        raise ValueError('Report too large')
    return ('needs_review' if unclear else 'succeeded', markdown,
            None if unclear else score_text(total), None if unclear else score_text(possible), mapping)


def files_for(kind, uploads):
    if not (1 <= len(uploads) <= (3 if kind=='question' else 1)):
        fail(422,'INVALID_FILES','答卷文件数量不符')
    result=[]
    for up in uploads:
        data=up.file.read(FILE_LIMITS[kind]+1)
        if len(data)>FILE_LIMITS[kind]:
            fail(413,'UPLOAD_TOO_LARGE','答卷文件过大')
        try:
            if kind=='question':
                with Image.open(BytesIO(data), formats=['JPEG']) as image:
                    if image.width*image.height>24_000_000:
                        fail(503,'SERVICE_BUSY',BUSY)
                    image.load()
            else:
                if not data.startswith(b'%PDF-'):
                    raise ValueError('Missing PDF header')
                # Structural parsing and complete rendering happen only in the sandbox.
        except (OSError,ValueError,Image.DecompressionBombError,RecursionError):
            fail(415,'UNSUPPORTED_FILE_TYPE','答卷文件不符合要求')
        result.append(data)
    return result


class Worker:
    def __init__(self,store,engine):
        self.store,self.engine=store,engine
        self.pdf_converter=render_pdf
        self.condition=threading.Condition()
        self.upload_slot=threading.BoundedSemaphore(1)
        self.pending=deque()
        self.active=False
        self.thread=None
        self.clients=0
        self.stopping=False

    def ready(self):
        return self.engine is not None and self.engine.ready()

    def start(self):
        with self.condition:
            self.clients+=1
            if self.thread is not None:
                return
            with self.store.tx() as db:
                db.execute("UPDATE jobs SET state='failed',error=? WHERE state IN ('accepted','running')",('任务中断，请重新上传',))
            self.stopping=False
            self.thread=threading.Thread(target=self.loop,name='local-grading-worker',daemon=True)
            self.thread.start()

    def close(self):
        with self.condition:
            self.clients-=1
            if self.clients>0:
                return
            self.stopping=True
            self.pending.clear()
            self.condition.notify_all()
            thread=self.thread
        if thread:
            thread.join(timeout=5)
        with self.condition:
            if thread and not thread.is_alive():
                self.thread=None

    def cancel_account(self,account):
        with self.condition:
            self.pending=deque(item for item in self.pending if item[1]!=account)

    def loop(self):
        while True:
            with self.condition:
                self.condition.wait_for(lambda:self.stopping or self.pending)
                if self.stopping:
                    return
                item=self.pending.popleft()
                self.active=True
            try:
                self.process(*item)
            finally:
                del item
                with self.condition:
                    self.active=False
                    self.condition.notify_all()

    def process(self,job,account,kind,ident,rubric,data):
        try:
            with self.store.tx() as db:
                if self.store.deleted(account) or not db.execute("UPDATE jobs SET state='running' WHERE id=? AND state='accepted'",(job,)).rowcount:
                    return
            if kind=='paper':
                data=self.pdf_converter(data[0])
                # Recheck after conversion, which can outlast account deletion.
                if self.store.deleted(account):
                    return
            result=self.engine.grade(kind,rubric,data)
            state,markdown,points,maximum,mapped=report(kind,rubric,result)
            with self.store.tx() as db:
                if self.store.deleted(account) or not db.execute("SELECT 1 FROM jobs WHERE id=? AND account=? AND state='running'",(job,account)).fetchone():
                    return
                created=self.store.now()
                report_id=id_token()
                db.execute('INSERT INTO reports VALUES(?,?,?,?,?,?,?,?,?)',(report_id,job,account,kind,ident,created,markdown,points,maximum))
                for q,body,score,maxscore in mapped:
                    if db.execute("SELECT 1 FROM targets WHERE kind='question' AND id=?",(q,)).fetchone():
                        db.execute('INSERT INTO mapped VALUES(?,?,?,?,?,?,?)',(report_id,account,q,created,body,score,maxscore))
                db.execute('UPDATE jobs SET state=? WHERE id=?',(state,job))
            return
        except RenderBudget:
            message=BUSY
        except RenderError:
            message='PDF 无法完整转换，请检查后重新上传'
        except AbnormalOrder:
            message='题序不符，请检查后重试'
        except Exception:
            message='判卷失败，请重新上传'
        with self.store.tx() as db:
            db.execute("UPDATE jobs SET state='failed',error=? WHERE id=? AND state='running'",(message,job))

    def submit(self,account,kind,ident,uploads,key,retry):
        if not self.upload_slot.acquire(blocking=False):
            fail(503,'SERVICE_BUSY',BUSY)
        try:
            return self._submit(account,kind,ident,uploads,key,retry)
        finally:
            self.upload_slot.release()

    def _submit(self,account,kind,ident,uploads,key,retry):
        if kind not in FILE_LIMITS:
            fail(404,'NOT_FOUND','未找到题卷')
        if key is not None and not re.fullmatch(r'[A-Za-z0-9._-]{8,128}',key):
            fail(422,'INVALID_IDEMPOTENCY_KEY','请求标识无效')
        with self.store.read() as db:
            target=self.standards.resolve(find(db,kind,ident))
            if retry and not db.execute("SELECT 1 FROM jobs WHERE id=? AND account=? AND kind=? AND target=? AND state='failed'",(retry,account,kind,ident)).fetchone():
                fail(404,'NOT_FOUND','未找到可重试任务')
            blocked=unavailable(db,self.store,account,target,self.ready())
            replay=key and db.execute('SELECT 1 FROM jobs WHERE account=? AND request_key=?',(account,key)).fetchone()
            if not replay:
                if blocked:
                    fail(*blocked)
                if kind=='paper' and self.pdf_converter is render_pdf and not renderer_available():
                    fail(503,'SERVICE_BUSY',BUSY)
        data=files_for(kind,uploads)
        digest=sha256(json.dumps([kind,ident,retry,[sha256(blob).hexdigest() for blob in data]],separators=(',',':')).encode()).hexdigest()
        with self.condition, self.store.tx() as db:
            if self.store.deleted(account) or not db.execute('SELECT 1 FROM accounts WHERE id=?',(account,)).fetchone():
                fail(401,'AUTH_REQUIRED','请登陆后使用')
            if key:
                old=db.execute('SELECT id,request_hash FROM jobs WHERE account=? AND request_key=?',(account,key)).fetchone()
                if old:
                    if old['request_hash']!=digest:
                        fail(409,'IDEMPOTENCY_MISMATCH','请求标识已用于其他答卷')
                    return old['id']
            target=self.standards.resolve(find(db,kind,ident))
            blocked=unavailable(db,self.store,account,target,self.ready())
            if blocked:
                fail(*blocked)
            if self.standards.active or self.stopping or not self.thread or len(self.pending)+int(self.active)>=2:
                fail(503,'SERVICE_BUSY',BUSY)
            job=id_token()
            db.execute('INSERT INTO jobs(id,account,kind,target,day,state,created,retry_of,request_key,request_hash) VALUES(?,?,?,?,?,?,?,?,?,?)',
                       (job,account,kind,ident,business_day(self.store.now()),'accepted',self.store.now(),retry,key,digest))
            db.commit()
            self.pending.append((job,account,kind,ident,json.loads(target['rubric']),data))
            self.condition.notify()
            return job


def add_grading(router,store,identity,worker):
    def submit(request, kind, target, files, retry=None):
        user=identity(request,True)['id']
        return JSONResponse({'jobId':worker.submit(user,kind,target,files,request.headers.get('idempotency-key'),retry)},status_code=202)

    @router.post('/grading/jobs',status_code=202)
    def new_job(request:Request,targetType:Annotated[str,Form()],targetId:Annotated[str,Form()],files:Annotated[list[UploadFile],File()]):
        return submit(request,targetType,targetId,files)

    @router.post('/grading/jobs/{job}/retry',status_code=202)
    def retry_job(job:str,request:Request,targetType:Annotated[str,Form()],targetId:Annotated[str,Form()],files:Annotated[list[UploadFile],File()]):
        return submit(request,targetType,targetId,files,job)

    def public(row):
        result={key:row[key] for key in ('id','kind','target','created','state','title','error')}
        if row['report_id']:
            result['report']={'id':row['report_id'],'url':PREFIX+'/grading/reports/'+row['report_id']}
        return result

    query='''SELECT j.*,t.title,r.id AS report_id FROM jobs j JOIN targets t ON t.kind=j.kind AND t.id=j.target
             LEFT JOIN reports r ON r.job=j.id WHERE j.account=?'''

    @router.get('/grading/jobs')
    def jobs(request:Request,cursor:str|None=None):
        user=identity(request)['id']; after=cursor_decode(cursor)
        clause=' AND (j.created,j.id)<(?,?)' if after else ''
        with store.read() as db:
            rows=db.execute(query+clause+' ORDER BY j.created DESC,j.id DESC LIMIT 31',(user,*(after or ()))).fetchall()
        return {'items':[public(item) for item in rows[:30]],'next':cursor_encode((rows[29]['created'],rows[29]['id'])) if len(rows)>30 else None}

    @router.get('/grading/jobs/{job}')
    def status(job:str,request:Request):
        user=identity(request)['id']
        with store.read() as db:
            row=db.execute(query+' AND j.id=?',(user,job)).fetchone()
        if not row:
            fail(404,'NOT_FOUND','未找到任务')
        return public(row)

    @router.get('/grading/reports/{report_id}')
    def get_report(report_id:str,request:Request,question:str|None=None):
        user=identity(request)['id']
        with store.read() as db:
            if question is None:
                row=db.execute('SELECT markdown,score,maximum FROM reports WHERE id=? AND account=?',(report_id,user)).fetchone()
            else:
                row=db.execute('SELECT markdown,score,maximum FROM mapped WHERE report=? AND account=? AND target=?',(report_id,user,question)).fetchone()
        if not row:
            fail(404,'NOT_FOUND','未找到报告')
        return dict(row)
