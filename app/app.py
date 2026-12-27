from collections import Counter
from contextlib import asynccontextmanager
from datetime import datetime, timedelta
from hashlib import sha256
from hmac import compare_digest
from io import BytesIO
import re
import secrets
from zoneinfo import ZoneInfo

from fastapi import APIRouter, FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field

from passwords import Passwords
from sms import AliyunSms
from storage import Store

PREFIX = '/api/account/v1'
COOKIE = '__Host-papershore'
ZONE = ZoneInfo('Asia/Shanghai')
PROTECTED = {'change-password', 'old-phone', 'new-phone', 'delete-account'}
PURPOSES = PROTECTED | {'register', 'login', 'reset-password'}
SESSION_AGE = 7 * 86400
AUTH_ERROR = '凭据无效或已过期'
AVATAR_BOUND = 24 * 1024 * 1024  # Local deployment operation ceiling, not a product limit.
LIMITS = {'paper': 3, 'question': 10}


class Failure(Exception):
    def __init__(self, status, code, message):
        self.status, self.code, self.message = status, code, message


def fail(status, code, message):
    raise Failure(status, code, message)


def invalid_auth():
    fail(400, 'INVALID_CREDENTIALS', AUTH_ERROR)


def id_token():
    return secrets.token_urlsafe(24)


def digest(value):
    return sha256(value.encode('utf-8')).hexdigest()


def business_day(now):
    return datetime.fromtimestamp(now, ZONE).date().isoformat()


class Otp(BaseModel):
    challenge_id: str = Field(min_length=8, max_length=128)
    code: str = Field(pattern=r'^[0-9]{4,8}$')


class Send(BaseModel):
    phone: str = Field(pattern=r'^1[0-9]{10}$')
    purpose: str


class OpenAccount(Otp):
    phone: str = Field(pattern=r'^1[0-9]{10}$')
    nickname: str = Field(min_length=1, max_length=40)
    password: str = Field(min_length=8, max_length=128)


class Login(BaseModel):
    phone: str = Field(pattern=r'^1[0-9]{10}$')
    password: str | None = Field(None, min_length=1, max_length=128)
    otp: Otp | None = None


class ChangePassword(Otp):
    password: str = Field(min_length=8, max_length=128)


class Reset(ChangePassword):
    phone: str = Field(pattern=r'^1[0-9]{10}$')


class PhoneChange(BaseModel):
    phone: str = Field(pattern=r'^1[0-9]{10}$')
    old: Otp
    new: Otp


class Nickname(BaseModel):
    nickname: str = Field(min_length=1, max_length=40)


def name(value):
    value = value.strip()
    if not value or any(ord(c) < 32 for c in value):
        fail(422, 'INVALID_NICKNAME', '昵称无效')
    return value


def client_ip(request):
    return request.client.host if request.client else 'unknown'


def create_app(db_path, *, sms=None, clock=None, origin='https://localhost',
               engine=None, stage=1, ledger=None, secure_cookies=True, password_key=None):
    store = Store(db_path, ledger=ledger, now=clock)
    from urllib.parse import urlsplit
    try:
        origin_url = urlsplit(origin)
        valid_origin = (origin_url.scheme == 'https' and origin_url.hostname
                        and origin == f'https://{origin_url.netloc}'
                        and origin_url.username is None and origin_url.password is None)
    except ValueError:
        valid_origin = False
    if not isinstance(sms, AliyunSms) or not secure_cookies or not valid_origin:
        raise RuntimeError('production SMS and TLS required')
    expected_host = origin_url.netloc
    if password_key is None:
        raise RuntimeError('账号密码加密密钥缺失')
    passwords = Passwords(password_key)

    @asynccontextmanager
    async def lifespan(app):
        if stage >= 3:
            worker.start()
        try:
            yield
        finally:
            if stage >= 3:
                worker.close()

    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)
    router = APIRouter(prefix=PREFIX)
    app.state.store = store
    app.state.sms = sms
    cookie = COOKIE

    @app.exception_handler(Failure)
    async def failure_response(request, exc):
        return JSONResponse({'code': exc.code, 'message': exc.message}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def validation_response(request, exc):
        return JSONResponse({'code': 'INVALID_REQUEST', 'message': '请求参数有误'}, status_code=422)

    @app.middleware('http')
    async def boundaries(request, call_next):
        api = request.url.path.startswith(PREFIX + '/')
        if api and request.method not in {'GET', 'HEAD', 'OPTIONS'}:
            if request.headers.get('host') != expected_host or request.headers.getlist('origin') != [origin]:
                return JSONResponse({'code': 'CSRF', 'message': '请求来源无效'}, status_code=403)
            length = request.headers.get('content-length')
            max_upload = 25 * 1024 * 1024 if 'multipart/form-data' in request.headers.get('content-type', '').lower() else 65536
            if length is None and not (request.headers.get('transfer-encoding') or request.headers.get('content-type')):
                length = '0'
            if length is None or not length.isascii() or not length.isdecimal() or len(length) > 9:
                return JSONResponse({'code': 'INVALID_REQUEST', 'message': '请求长度无效'}, status_code=411)
            if int(length) > max_upload:
                return JSONResponse({'code': 'UPLOAD_TOO_LARGE', 'message': '请求过大'}, status_code=413)
        response = await call_next(request)
        if api:
            response.headers['Cache-Control'] = 'no-store'
            response.headers['X-Content-Type-Options'] = 'nosniff'
        return response

    def identity(request, mutate=False):
        token = request.cookies.get(cookie, '')
        if not token or len(token) > 128:
            fail(401, 'AUTH_REQUIRED', '请登陆后使用')
        with store.read() as db:
            current = db.execute('SELECT accounts.*, sessions.csrf FROM sessions JOIN accounts ON accounts.id=sessions.account WHERE token=? AND expires>?', (digest(token), store.now())).fetchone()
        if not current or store.deleted(current['id']):
            fail(401, 'AUTH_REQUIRED', '请登陆后使用')
        if mutate and not compare_digest((request.headers.get('x-csrf-token') or '').encode(), current['csrf'].encode()):
            fail(403, 'CSRF', '请求来源无效')
        return current

    def session(db, account, status=200):
        db.execute('DELETE FROM sessions WHERE expires<=?', (store.now(),))
        token, csrf = id_token(), id_token()
        db.execute('INSERT INTO sessions VALUES(?,?,?,?)', (digest(token), account, store.now() + SESSION_AGE, csrf))
        response = JSONResponse({'csrf': csrf}, status_code=status)
        response.set_cookie(cookie, token, max_age=SESSION_AGE, secure=secure_cookies, httponly=True, samesite='lax', path='/')
        return response

    def attempt(bucket, maximum, interval):
        now = store.now()
        with store.tx() as db:
            db.execute('DELETE FROM attempts WHERE created<=?', (now - 86400,))
            if db.execute('SELECT COUNT(*) FROM attempts WHERE bucket=? AND created>?', (bucket, now - interval)).fetchone()[0] >= maximum:
                fail(429, 'RATE_LIMIT', '请求过于频繁，请稍后再试')
            db.execute('INSERT INTO attempts VALUES(?,?)', (bucket, now))

    def otp_matches(db, otp, phone, purpose, account):
        return db.execute('SELECT * FROM sms WHERE id=? AND phone=? AND purpose=? AND account IS ? AND consumed=0 AND created>?',
                          (otp.challenge_id, phone, purpose, account, store.now() - 300)).fetchone()

    def check_otp(otp, phone, purpose, account=None):
        with store.tx() as db:
            row = otp_matches(db, otp, phone, purpose, account)
            if not row or row['attempts'] >= 5:
                invalid_auth()
            db.execute('UPDATE sms SET attempts=attempts+1 WHERE id=?', (otp.challenge_id,))
        try:
            valid = sms.verify(phone, otp.challenge_id, otp.code)
        except Exception:
            fail(503, 'SMS_UNAVAILABLE', '当前服务繁忙，请稍后再试')
        if not valid:
            invalid_auth()

    def consume(db, otp, phone, purpose, account=None):
        if not otp_matches(db, otp, phone, purpose, account):
            invalid_auth()
        db.execute('UPDATE sms SET consumed=1 WHERE id=?', (otp.challenge_id,))

    @router.post('/sms/challenges', status_code=201)
    def send(body: Send, request: Request):
        if body.purpose not in PURPOSES:
            fail(422, 'INVALID_REQUEST', '验证码用途无效')
        actor = None
        if body.purpose in PROTECTED:
            current = identity(request, True)
            actor = current['id']
            if (body.purpose == 'new-phone') == (current['phone'] == body.phone):
                fail(422, 'INVALID_PHONE', '手机号与当前操作不符')
        attempt('sms-ip:' + digest(client_ip(request)), 30, 3600)
        now = store.now()
        challenge = id_token()
        with store.tx() as db:
            db.execute('DELETE FROM sms WHERE created<=?', (now - 86400,))
            count, latest = db.execute('SELECT COUNT(*),MAX(created) FROM sms WHERE phone=? AND created>?', (body.phone, now - 86400)).fetchone()
            if count >= 15 or latest is not None and now - latest < 60:
                fail(429, 'RATE_LIMIT', '至少 60 秒后再试')
            db.execute('UPDATE sms SET consumed=1 WHERE phone=? AND purpose=? AND account IS ?', (body.phone, body.purpose, actor))
            db.execute('INSERT INTO sms(id,phone,purpose,account,created) VALUES(?,?,?,?,?)', (challenge, body.phone, body.purpose, actor, now))
        try:
            sms.send(body.phone, challenge)
        except Exception:
            with store.tx() as db:
                db.execute('UPDATE sms SET consumed=1 WHERE id=?', (challenge,))
            fail(503, 'SMS_UNAVAILABLE', '当前服务繁忙，请稍后再试')
        out = {'challenge_id': challenge, 'expires': now + 300, 'retry_after': 60}
        return out

    @router.post('/accounts', status_code=201)
    def register(body: OpenAccount):
        check_otp(body, body.phone, 'register')
        password_value = passwords.encrypt(body.password)
        with store.tx() as db:
            consume(db, body, body.phone, 'register')
            if db.execute('SELECT 1 FROM accounts WHERE phone=?', (body.phone,)).fetchone():
                invalid_auth()
            account = id_token()
            db.execute('INSERT INTO accounts(id,phone,nickname,password,created) VALUES(?,?,?,?,?)', (account, body.phone, name(body.nickname), password_value, store.now()))
            return session(db, account, 201)

    @router.post('/sessions')
    def login(body: Login, request: Request):
        if (body.password is None) == (body.otp is None):
            invalid_auth()
        attempt('login-ip:' + digest(client_ip(request)), 30, 900)
        attempt('login-phone:' + digest(body.phone), 10, 900)
        with store.read() as db:
            account = db.execute('SELECT id,password FROM accounts WHERE phone=?', (body.phone,)).fetchone()
        if body.password is not None:
            stored = account['password'] if account else 'v1|invalid'
            if not passwords.matches(stored, body.password):
                invalid_auth()
        else:
            check_otp(body.otp, body.phone, 'login')
        if not account or store.deleted(account['id']):
            invalid_auth()
        with store.tx() as db:
            current = db.execute('SELECT password FROM accounts WHERE id=? AND phone=?', (account['id'], body.phone)).fetchone()
            if not current or not compare_digest(current['password'].encode('utf-8'), account['password'].encode('utf-8')):
                invalid_auth()
            if body.otp:
                consume(db, body.otp, body.phone, 'login')
            return session(db, account['id'])

    @router.delete('/sessions/current')
    def logout(request: Request):
        identity(request, True)
        with store.tx() as db:
            db.execute('DELETE FROM sessions WHERE token=?', (digest(request.cookies[cookie]),))
        response = Response(status_code=204)
        response.delete_cookie(cookie, path='/', secure=secure_cookies, httponly=True, samesite='lax')
        return response

    @router.post('/password-resets')
    def reset(body: Reset):
        check_otp(body, body.phone, 'reset-password')
        pw = passwords.encrypt(body.password)
        with store.tx() as db:
            consume(db, body, body.phone, 'reset-password')
            account = db.execute('SELECT id FROM accounts WHERE phone=?', (body.phone,)).fetchone()
            if account:
                db.execute('UPDATE accounts SET password=? WHERE id=?', (pw, account['id']))
                db.execute('DELETE FROM sessions WHERE account=?', (account['id'],))
        return Response(status_code=204)

    @router.get('/me')
    def me(request: Request):
        current = identity(request)
        day = business_day(store.now())
        with store.read() as db:
            counts = Counter({row[0]: row[1] for row in db.execute("SELECT kind,COUNT(*) FROM jobs WHERE account=? AND day=? AND state IN ('succeeded','needs_review') GROUP BY kind", (current['id'], day))})
        midnight = (datetime.fromtimestamp(store.now(), ZONE) + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
        return {'nickname': current['nickname'], 'phone': current['phone'][:3] + '****' + current['phone'][-4:],
                'avatar': PREFIX + '/me/avatar' if current['avatar'] else None, 'csrf': current['csrf'],
                'grading': {kind: {'used': counts[kind], 'max': limit} for kind, limit in LIMITS.items()}, 'refresh': midnight.isoformat()}

    @router.patch('/me')
    def change_name(body: Nickname, request: Request):
        current = identity(request, True)
        with store.tx() as db:
            db.execute('UPDATE accounts SET nickname=? WHERE id=?', (name(body.nickname), current['id']))
        return Response(status_code=204)

    @router.put('/me/avatar')
    def change_avatar(request: Request, avatar: UploadFile = File()):
        current = identity(request, True)
        data = avatar.file.read(AVATAR_BOUND + 1)
        if len(data) > AVATAR_BOUND:
            fail(413, 'UPLOAD_TOO_LARGE', '当前服务繁忙，请稍后再试')
        try:
            with Image.open(BytesIO(data), formats=['JPEG']) as image:
                if image.width * image.height > 24_000_000:
                    fail(503, 'SERVICE_BUSY', '当前服务繁忙，请稍后再试')
                image.load()
                image.draft('RGB', (1024, 1024))
                image.thumbnail((1024, 1024))
                clean = BytesIO()
                image.convert('RGB').save(clean, 'JPEG', quality=88)
        except (OSError, UnidentifiedImageError, Image.DecompressionBombError):
            fail(415, 'UNSUPPORTED_FILE_TYPE', '仅支持 JPG 头像')
        with store.tx() as db:
            db.execute('UPDATE accounts SET avatar=? WHERE id=?', (clean.getvalue(), current['id']))
        return Response(status_code=204)

    @router.get('/me/avatar')
    def avatar(request: Request):
        current = identity(request)
        if not current['avatar']:
            fail(404, 'NOT_FOUND', '未找到头像')
        return Response(current['avatar'], media_type='image/jpeg')

    @router.put('/me/password')
    def change_password(body: ChangePassword, request: Request):
        current = identity(request, True)
        check_otp(body, current['phone'], 'change-password', current['id'])
        pw = passwords.encrypt(body.password)
        with store.tx() as db:
            consume(db, body, current['phone'], 'change-password', current['id'])
            if not db.execute('UPDATE accounts SET password=? WHERE id=? AND phone=?', (pw, current['id'], current['phone'])).rowcount:
                invalid_auth()
            db.execute('DELETE FROM sessions WHERE account=?', (current['id'],))
            return session(db, current['id'])

    @router.put('/me/phone')
    def change_phone(body: PhoneChange, request: Request):
        current = identity(request, True)
        check_otp(body.old, current['phone'], 'old-phone', current['id'])
        check_otp(body.new, body.phone, 'new-phone', current['id'])
        with store.tx() as db:
            consume(db, body.old, current['phone'], 'old-phone', current['id'])
            consume(db, body.new, body.phone, 'new-phone', current['id'])
            if db.execute('SELECT 1 FROM accounts WHERE phone=?', (body.phone,)).fetchone():
                invalid_auth()
            if not db.execute('UPDATE accounts SET phone=? WHERE id=? AND phone=?', (body.phone, current['id'], current['phone'])).rowcount:
                invalid_auth()
            db.execute('DELETE FROM sessions WHERE account=?', (current['id'],))
            return session(db, current['id'])

    @router.delete('/me')
    def delete_account(body: Otp, request: Request):
        current = identity(request, True)
        check_otp(body, current['phone'], 'delete-account', current['id'])
        with store.tx() as db:
            consume(db, body, current['phone'], 'delete-account', current['id'])
            if not db.execute('SELECT 1 FROM accounts WHERE id=? AND phone=?', (current['id'], current['phone'])).fetchone():
                invalid_auth()
            from account_removal import erase
            erase(store,db,current['id'],current['phone'])
        if stage >= 3:
            worker.cancel_account(current['id'])
        response = Response(status_code=204)
        response.delete_cookie(cookie, path='/', secure=secure_cookies, httponly=True, samesite='lax')
        return response

    if stage >= 2:
        from notebook import add_notebook
        add_notebook(router, store, identity, grading_ready=lambda: stage >= 3 and worker.ready())
    if stage >= 3:
        from grading import Worker, add_grading
        worker = Worker(store, engine)
        app.state.worker = worker
        from standards import add_standards
        add_standards(router,store,identity,worker,attempt)
        add_grading(router, store, identity, worker)
    app.include_router(router)
    return app
