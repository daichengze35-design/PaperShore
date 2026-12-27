"""Single-account deletion through a private local socket, never a public API in the reader."""
import os
from pathlib import Path
import re
import socket
import socketserver
import stat
import struct
import threading
from contextlib import contextmanager
from app import digest


def erase(store,db,account,phone):
    store.tombstone(account)
    db.execute('DELETE FROM sms WHERE account=? OR phone=?',(account,phone))
    db.execute('DELETE FROM attempts WHERE bucket IN (?,?)',('login-phone:'+digest(phone),'criteria:'+digest(account)))
    db.execute('DELETE FROM accounts WHERE id=?',(account,))


def request_removal(db_path,account):
    with socket.socket(socket.AF_UNIX) as sock:
        sock.settimeout(9)
        sock.connect(str(Path(db_path).with_name('account-removal.sock')))
        sock.sendall(account.encode('ascii')+b'\n')
        return sock.makefile('rb').readline(16).strip()


@contextmanager
def listener(store,worker):
    class Handler(socketserver.StreamRequestHandler):
        timeout=3
        def handle(self):
            _,uid,_=struct.unpack('3i',self.request.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))
            raw=self.rfile.readline(64)
            if uid!=os.getuid() or not re.fullmatch(rb'[A-Za-z0-9_-]{32}\n',raw):return
            account=raw[:-1].decode('ascii')
            with store.tx() as db:
                row=db.execute('SELECT phone FROM accounts WHERE id=?',(account,)).fetchone()
                if not row:
                    self.wfile.write(b'missing\n');return
                erase(store,db,account,row['phone'])
            worker.cancel_account(account)
            self.wfile.write(b'ok\n')
    path=store.path.with_name('account-removal.sock')
    if path.exists():
        info=path.lstat()
        if not stat.S_ISSOCK(info.st_mode) or info.st_uid!=os.getuid():raise RuntimeError('Invalid socket')
        path.unlink()
    with socketserver.UnixStreamServer(str(path),Handler) as server:
        path.chmod(0o600)
        thread=threading.Thread(target=server.serve_forever,daemon=True,name='admin-removal')
        thread.start()
        try:yield
        finally:
            server.shutdown();thread.join(timeout=5);path.unlink(missing_ok=True)
