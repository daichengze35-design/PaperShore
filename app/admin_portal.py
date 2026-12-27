"""Separate loopback-only management service. Never mounted on the question site."""
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import sqlite3
import stat
import tempfile
import threading
import time
from contextlib import closing
from hmac import compare_digest

from argon2 import PasswordHasher
from argon2.exceptions import VerificationError
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel, Field, SecretStr
from starlette.middleware.trustedhost import TrustedHostMiddleware

UI = Path(__file__).resolve().parent / 'ui'
ORIGIN = 'http://localhost:8776'
COOKIE = 'papershore-admin'
EFFORTS = {'default','low','medium','high'}
HASHER = PasswordHasher(memory_cost=65536,parallelism=1)


def private_dir(path):
    path.mkdir(mode=0o700,exist_ok=True)
    info = path.lstat()
    if not stat.S_ISDIR(info.st_mode) or info.st_uid!=os.geteuid() or stat.S_IMODE(info.st_mode)!=0o700:
        raise ValueError('管理员私有目录必须由当前用户持有且为 0700')
    return path


def read_private_json(path):
    with os.fdopen(os.open(path,os.O_RDONLY|os.O_NOFOLLOW|os.O_NONBLOCK), 'r', encoding='utf-8') as stream:
        info=os.fstat(stream.fileno())
        if not stat.S_ISREG(info.st_mode) or info.st_uid!=os.geteuid() or stat.S_IMODE(info.st_mode)!=0o600 or info.st_size>16384:
            raise ValueError('管理员配置必须为私有的普通文件')
        return json.load(stream)


def write_private_json(path,data):
    with tempfile.NamedTemporaryFile(mode='w',encoding='utf-8',dir=path.parent,delete=False) as stream:
        scratch=Path(stream.name)
        try:
            json.dump(data,stream,ensure_ascii=False)
            stream.flush(); os.fsync(stream.fileno())
            os.replace(scratch,path)
        finally:
            scratch.unlink(missing_ok=True)


def provision(directory, username, password):
    if not re.fullmatch(r'[A-Za-z0-9_.-]{1,64}',username) or not 14<=len(password)<=128:
        raise ValueError('账号名无效，或密码不足 14 字符')
    path=private_dir(directory)/'identity.json'
    if path.exists():
        raise ValueError('管理员已初始化，网页及该初始化命令均不修改密码')
    # O_EXCL prevents concurrent initializers from replacing an identity.
    payload={'username':username,'hash':HASHER.hash(password)}
    fd=os.open(path,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    with os.fdopen(fd,'w',encoding='utf-8') as stream:
        json.dump(payload,stream); stream.flush(); os.fsync(stream.fileno())


class Login(BaseModel):
    username: str = Field(max_length=64)
    password: SecretStr


class ConfirmRemoval(BaseModel):
    password: SecretStr
    confirm_id: str = Field(pattern=r'^[A-Za-z0-9_-]{32}$')


class Settings(BaseModel):
    model: str = Field(pattern=r'^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,99}$')
    effort: str
    api_key: SecretStr | None = None


def create_admin(directory,account_db,*,origin=ORIGIN,secure=False,clock=time.time,password_cipher=None):
    if not secure and origin!=ORIGIN:
        raise ValueError('明文管理员预览仅允许固定回环地址')
    if password_cipher is None:
        raise ValueError('账号密码解密器缺失')
    directory=private_dir(Path(directory)); account_db=Path(account_db).resolve()
    admin=read_private_json(directory/'identity.json')
    cfg=directory/'model.json'; audit=directory/'audit.sqlite3'
    lock=threading.RLock(); auth_slot=threading.BoundedSemaphore(1)
    sessions={}; attempts=[]
    app=FastAPI(openapi_url=None,docs_url=None,redoc_url=None)
    app.add_middleware(TrustedHostMiddleware,allowed_hosts=['localhost'] if not secure else [origin.split('://',1)[1].split(':',1)[0]])
    cookie_name='__Secure-papershore-admin' if secure else COOKIE
    cookie_path='/api/admin'

    def error(code,message):
        return JSONResponse({'message':message},status_code=code)

    def record(event,target=''):
        with closing(sqlite3.connect(audit,timeout=4)) as db, db:
            db.execute('CREATE TABLE IF NOT EXISTS events(at INTEGER, actor TEXT, event TEXT, target TEXT)')
            db.execute('INSERT INTO events VALUES(?,?,?,?)',(int(clock()),admin['username'],event,target))

    @app.exception_handler(RequestValidationError)
    async def invalid(request,exc):
        return error(422,'请求参数无效')

    @app.middleware('http')
    async def boundaries(req,call_next):
        path=req.url.path
        if req.method not in {'GET','HEAD'}:
            lengths=req.headers.getlist('content-length')
            if req.headers.get('origin')!=origin:
                return error(403,'请求来源无效')
            if req.headers.get('transfer-encoding') or len(lengths)>1 or lengths and (not re.fullmatch(r'[0-9]{1,4}',lengths[0]) or int(lengths[0])>4096):
                return error(413,'请求过大')
            if req.method in {'POST','PUT','PATCH'} and not lengths:
                return error(411,'请求长度无效')
        if path.startswith('/api/admin/') and path!='/api/admin/session/login':
            token=req.cookies.get(cookie_name,'')
            key=hashlib.sha256(token.encode()).digest() if 1<=len(token)<=128 else None
            with lock:
                session=sessions.get(key)
                if session and session[1]<=clock():
                    sessions.pop(key,None); session=None
            if not session:
                return error(401,'请登录管理页')
            if req.method not in {'GET','HEAD'} and not compare_digest(req.headers.get('x-admin-csrf','').encode(),session[0].encode()):
                return error(403,'请求来源无效')
            req.state.session_key=key; req.state.csrf=session[0]
        response=await call_next(req)
        return response

    @app.middleware('http')
    async def headers(req,call_next):
        response=await call_next(req)
        response.headers.update({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
           'Referrer-Policy':'no-referrer','X-Frame-Options':'DENY',
           'Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"})
        return response

    @app.get('/')
    def page():
        return FileResponse(UI/'admin.html',media_type='text/html')

    @app.get('/ui/{asset}')
    def static(asset:str):
        if asset=='admin.js':return FileResponse(UI/'admin.js',media_type='text/javascript')
        if asset=='ui.css':return FileResponse(UI/'ui.css',media_type='text/css')
        return Response(status_code=404)

    @app.post('/api/admin/session/login')
    def login(body:Login):
        now=clock()
        with lock:
            attempts[:]=[i for i in attempts if i>now-600]
            if len(attempts)>=8:
                return error(429,'尝试次数过多')
            attempts.append(now)
        password=body.password.get_secret_value()
        if len(password)>128 or not auth_slot.acquire(blocking=False):
            return error(400,'凭据无效')
        try:
            try:
                valid=HASHER.verify(admin['hash'],password)
            except VerificationError:
                valid=False
        finally:
            auth_slot.release()
        if not valid or not compare_digest(body.username.encode(),admin['username'].encode()):
            record('login-failed')
            return error(401,'凭据无效')
        token,csrf=secrets.token_urlsafe(32),secrets.token_urlsafe(24)
        record('login')
        with lock:
            attempts.clear();sessions.clear()
            sessions[hashlib.sha256(token.encode()).digest()]=(csrf,now+1800)
        response=JSONResponse({'csrf':csrf});response.set_cookie(cookie_name,token,max_age=1800,path=cookie_path,httponly=True,samesite='strict',secure=secure)
        return response

    @app.get('/api/admin/session')
    def session(req:Request):
        return {'csrf':req.state.csrf,'username':admin['username']}

    @app.delete('/api/admin/session')
    def logout(req:Request):
        with lock:sessions.pop(req.state.session_key,None)
        response=Response(status_code=204);response.delete_cookie(cookie_name,path=cookie_path,httponly=True,samesite='strict',secure=secure)
        return response

    def config():
        try:return read_private_json(cfg)
        except FileNotFoundError:return {'model':'deepseek-flash','effort':'high','api_key':None}

    @app.get('/api/admin/settings')
    def settings():
        current=config()
        return {'model':current['model'],'effort':current['effort'],'has_api_key':bool(current['api_key']) or (directory.parent/'.secrets/cli-proxy.key').is_file(),
                'applied_to_grading':Path('/run/papershore-grader/grade.sock').is_socket()}

    @app.put('/api/admin/settings')
    def save_settings(body:Settings):
        if body.effort not in EFFORTS:
            return error(422,'思考强度无效')
        key=body.api_key.get_secret_value() if body.api_key is not None else None
        if key is not None and not re.fullmatch(r'[A-Za-z0-9_.~+/-]{8,256}={0,2}',key):
            return error(422,'API Key 格式无效')
        with lock:
            previous=config()
            record('save-settings')
            write_private_json(cfg,{'model':body.model,'effort':body.effort,'api_key':key if key is not None else previous['api_key']})
        return Response(status_code=204)

    def read_accounts(sql,params=()):
        if not account_db.is_file():return []
        with closing(sqlite3.connect(account_db.as_uri()+'?mode=ro',uri=True,timeout=4)) as db:
            db.row_factory=sqlite3.Row
            return [dict(r) for r in db.execute(sql,params)]

    @app.post('/api/admin/accounts/list')
    def accounts(after:str=''):
        if len(after)>120:return error(422,'分页参数无效')
        rows=read_accounts('''SELECT id,nickname,phone,created FROM accounts
                              WHERE id>? ORDER BY id LIMIT 31''',(after,))
        visible=rows[:30]
        if visible:
            with closing(sqlite3.connect(audit,timeout=4)) as db,db:
                db.executemany('INSERT INTO events VALUES(?,?,?,?)',
                  [(int(clock()),admin['username'],'list-phone',row['id']) for row in visible])
        return {'items':visible,'next':rows[29]['id'] if len(rows)>30 else None}

    @app.get('/api/admin/accounts/{account}/progress')
    def progress(account:str):
        if len(account)>120:return error(404,'账号不存在')
        if not read_accounts('SELECT id FROM accounts WHERE id=?',(account,)):return error(404,'账号不存在')
        rows=read_accounts('''SELECT t.kind,t.title,t.subject,a.updated,a.manual,a.graded FROM (
          SELECT kind,target,MAX(updated) AS updated,MAX(manual) AS manual,MAX(graded) AS graded FROM (
            SELECT kind,target,updated,manual,0 AS graded FROM progress WHERE account=?
            UNION ALL SELECT kind,target,created,0,1 FROM reports WHERE account=?
            UNION ALL SELECT 'question',target,created,0,1 FROM mapped WHERE account=?
          ) GROUP BY kind,target
          ) a JOIN targets t ON t.kind=a.kind AND t.id=a.target ORDER BY a.updated DESC,t.id LIMIT 101''',(account,account,account))
        return {'items':rows[:100],'more':len(rows)>100}

    @app.post('/api/admin/accounts/{account}/password/reveal')
    def reveal_password(account:str):
        if len(account)>120:return error(404,'账号不存在')
        rows=read_accounts('SELECT password FROM accounts WHERE id=?',(account,))
        if not rows:return error(404,'账号不存在')
        try:password=password_cipher.decrypt(rows[0]['password'])
        except ValueError:return error(409,'该账号密码尚未加密或无法解密')
        record('reveal-password',account)
        return {'password':password}

    @app.post('/api/admin/accounts/{account}/remove')
    def remove(account:str,body:ConfirmRemoval,request:Request):
        from account_removal import request_removal
        if account!=body.confirm_id:return error(400,'目标账号不一致')
        now=clock()
        with lock:
            attempts[:]=[t for t in attempts if t>now-600]
            if len(attempts)>=8:return error(429,'尝试次数过多')
            attempts.append(now)
        if not auth_slot.acquire(blocking=False):return error(429,'请稍后再试')
        try:
            try:
                valid=HASHER.verify(admin['hash'],body.password.get_secret_value())
            except VerificationError:
                valid=False
            if not valid:
                record('remove-denied',account)
                return error(403,'管理员密码不正确')
            with lock:
                session=sessions.get(request.state.session_key)
                if not session or session[1]<=clock():return error(401,'请重新登录')
                record('remove-requested',account)
                try:result=request_removal(account_db,account)
                except OSError:result=b'unavailable'
                if result!=b'ok':
                    record('remove-not-confirmed',account)
                    if result==b'missing':return error(404,'账号不存在')
                    return error(503,'未确认注销结果，请刷新账号列表')
                record('remove-completed',account)
                return Response(status_code=204)
        finally:
            auth_slot.release()

    return app
