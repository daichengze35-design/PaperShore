"""Same-origin visitor counter; persistent data is kept outside the web root."""
import json
import re
import secrets
import sqlite3
import sys
from contextlib import closing
from http.cookies import CookieError, SimpleCookie
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

COOKIE = '__Host-paper_shore_visitor'
TOKEN = re.compile(r'[A-Za-z0-9_-]{22}')
COOKIE_TTL = 365 * 24 * 60 * 60


class VisitorHandler(BaseHTTPRequestHandler):
    def do_POST(self):
        if self.path != '/api/visitors':
            self.send_error(404)
            return
        origin = self.headers.get('Origin')
        if self.headers.get('Sec-Fetch-Site') not in (None, 'same-origin') or (
            origin is not None and origin != f'https://{self.headers.get("Host")}'
        ):
            self.send_error(403)
            return
        if self.headers.get('Content-Length', '0') != '0' or self.headers.get('Transfer-Encoding'):
            self.send_error(400)
            return

        cookies = SimpleCookie()
        try:
            cookies.load(self.headers.get('Cookie', ''))
        except CookieError:
            cookies.clear()
        cookie = cookies.get(COOKIE)
        token = cookie.value if cookie and TOKEN.fullmatch(cookie.value) else secrets.token_urlsafe(16)
        try:
            with closing(sqlite3.connect(self.server.db_path)) as db, db:
                db.execute('INSERT OR IGNORE INTO visitor (token) VALUES (?)', (token,))
                total = db.execute('SELECT COALESCE(MAX(id), 0) FROM visitor').fetchone()[0]
        except sqlite3.Error:
            self.send_error(503)
            return

        body = json.dumps({'total': total}).encode('utf-8')
        self.send_response(200)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Cache-Control', 'no-store')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Set-Cookie', f'{COOKIE}={token}; Max-Age={COOKIE_TTL}; Path=/; Secure; HttpOnly; SameSite=Lax')
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        # The counter stores only its opaque cookie identifier, not a request log.
        pass


def main():
    path = Path(sys.argv[1])
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8766
    with closing(sqlite3.connect(path)) as db, db:
        db.execute('CREATE TABLE IF NOT EXISTS visitor (id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE)')
    with ThreadingHTTPServer(('127.0.0.1', port), VisitorHandler) as server:
        server.db_path = path
        server.serve_forever()


if __name__ == '__main__':
    main()
