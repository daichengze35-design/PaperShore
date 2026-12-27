from pathlib import Path
import os
import sys
from urllib.parse import urlsplit

ROOT=Path(__file__).resolve().parent
sys.path.insert(0,str(ROOT))
STATE=Path(os.environ.get('PAPERSHORE_STATE', str(ROOT.parent/'.state'))).resolve()
DATABASE=STATE/'db/accounts.sqlite3'
LEDGER=STATE/'ledger/deletions.sqlite3'
PASSWORD_KEY=STATE/'.secrets/passwords.key'
ORIGIN=os.environ.get('PAPERSHORE_ORIGIN','https://localhost')


def password_key():
    from passwords import read_key
    return read_key(PASSWORD_KEY)


def password_cipher():
    from passwords import Passwords
    return Passwords(password_key())


def backend(sms, engine, db=DATABASE, ledger=LEDGER):
    from app import create_app
    from starlette.middleware.trustedhost import TrustedHostMiddleware
    import anyio
    api=create_app(db,sms=sms,engine=engine,ledger=ledger,stage=3,origin=ORIGIN,secure_cookies=True,password_key=password_key())
    api.add_middleware(TrustedHostMiddleware,allowed_hosts=[urlsplit(ORIGIN).hostname])
    @api.middleware('http')
    async def bounded_threads(request,call_next):
        anyio.to_thread.current_default_thread_limiter().total_tokens=3
        return await call_next(request)
    return api


def sms_provider():
    from alibabacloud_dypnsapi20170525.client import Client
    from alibabacloud_tea_openapi.utils_models import Config
    from admin_portal import read_private_json
    from sms import AliyunSms
    options=read_private_json(STATE/'.secrets/sms.json')
    if not all(isinstance(options.get(k),str) and options[k].strip() for k in ('access_key_id','access_key_secret','sign','template')):
        raise RuntimeError('SMS configuration incomplete')
    sdk=Config(access_key_id=options['access_key_id'],access_key_secret=options['access_key_secret'],region_id='cn-beijing',endpoint='dypnsapi.aliyuncs.com')
    return AliyunSms(Client(sdk),options['sign'],options['template'])


def main(mode):
    import uvicorn
    from admin_portal import provision,create_admin
    if os.getuid()==0:
        raise SystemExit('Run as the service user')
    os.umask(0o077)
    admin=STATE/'admin'
    if mode=='init':
        from storage import Store
        from passwords import generate_key
        from admin_portal import private_dir
        from catalog import bank_dir, index, SCORING, SUBJECTS
        if not (SCORING/'short-questions.json').is_file() or not all(
            (bank_dir(name)/'catalog.json').is_file() for name in SUBJECTS
        ):
            raise SystemExit('请先运行 start.sh --install-only 安装完整题库，并核对 PAPERSHORE_MEDIA')
        STATE.mkdir(mode=0o700,parents=True,exist_ok=True)
        private_dir(STATE)
        if DATABASE.exists() or LEDGER.exists() or PASSWORD_KEY.exists():
            raise SystemExit('已有账号数据或密钥，请保留已有状态；init 仅用于首次设置')
        private_dir(LEDGER.parent)
        private_dir(DATABASE.parent)
        private_dir(PASSWORD_KEY.parent)
        generate_key(PASSWORD_KEY)
        store=Store(DATABASE,ledger=LEDGER)
        index(store)
        return
    if mode=='admin-init':
        from getpass import getpass
        if not sys.stdin.isatty() or len(sys.argv)!=3:
            raise SystemExit('需要交互式终端及管理员账号名')
        password=getpass('新管理员密码（至少 14 字符）：')
        if password!=getpass('确认新密码：'):
            raise SystemExit('两次输入不一致')
        provision(admin,sys.argv[2],password)
        return
    if not DATABASE.is_file() or (mode=='api' and not LEDGER.is_file()):
        raise SystemExit('Database or deletion ledger missing')
    if mode=='admin':
        cipher=password_cipher()
        local=create_admin(admin,DATABASE,password_cipher=cipher)
        public=create_admin(admin,DATABASE,origin=ORIGIN,secure=True,password_cipher=cipher)
        async def app(scope,receive,send):
            host=dict(scope.get('headers',())).get(b'host',b'')
            target=local if host in (b'localhost',b'localhost:8776') else public
            await target(scope,receive,send)
    elif mode=='api':
        from engine import Agent
        app=backend(sms_provider(),Agent())
        # Hold an idle connection for WAL sidecars; the admin mount stays read-only.
        from contextlib import asynccontextmanager
        previous=app.router.lifespan_context
        @asynccontextmanager
        async def lifespan(api):
            from account_removal import listener
            with api.state.store.read() as keeper, listener(api.state.store,api.state.worker):
                keeper.execute('SELECT count(*) FROM sqlite_master').fetchone()
                async with previous(api) as state:
                    yield state
        app.router.lifespan_context=lifespan
    else:
        raise SystemExit('Unknown service')
    uvicorn.run(app,host='127.0.0.1',port=8776 if mode=='admin' else 8775,
                proxy_headers=mode=='api',forwarded_allow_ips='127.0.0.1',
                access_log=False,limit_concurrency=12 if mode=='api' else 6,timeout_keep_alive=4)


if __name__=='__main__':
    main(sys.argv[1])
