"""Loopback reader. The question bank is distributed through GitHub Releases only."""
import argparse
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import os
from pathlib import Path
import sys
import tarfile
import threading
from urllib.error import HTTPError
from urllib.parse import unquote, urlsplit

from bank import install, public_files, safe_path
from limits import limit_resources

ROOT = Path(__file__).resolve().parents[1]
ROUTES = {'/': 'index.html', '/account': 'account-ui/account.html'}
for subject in ('biology', 'chemistry', 'geography', 'history', 'math', 'physics', 'politics'):
    ROUTES[f'/{subject}.html'] = 'assets/reader/page.html'


class LoopbackServer(ThreadingHTTPServer):
    """Keep browser preconnects from blocking the next request, without unbounded threads."""
    request_queue_size = 16

    def __init__(self, address, handler):
        self.slots = threading.BoundedSemaphore(8)
        super().__init__(address, handler)

    def process_request(self, request, client_address):
        self.slots.acquire()
        try:
            super().process_request(request, client_address)
        except BaseException:
            self.slots.release()
            raise

    def process_request_thread(self, request, client_address):
        try:
            super().process_request_thread(request, client_address)
        finally:
            self.slots.release()


class PublicFiles(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript',
                      '.json': 'application/json', '.webp': 'image/webp', '.gz': 'application/gzip'}

    def __init__(self, *args, media, manifest):
        self.media, self.manifest = media, manifest
        super().__init__(*args, directory=str(ROOT / 'web'))

    def setup(self):
        super().setup()
        self.connection.settimeout(15)

    def log_message(self, *_):
        pass

    def translate_path(self, raw):
        path = unquote(urlsplit(raw).path)
        rel = ROUTES.get(path, path.removeprefix('/'))
        if rel in self.manifest:
            return str(safe_path(self.media, rel))
        if rel == 'index.html' or rel.startswith(('assets/', 'account-ui/')):
            return str(safe_path(Path(self.directory), rel))
        raise ValueError('Not a public route')

    def send_head(self):
        try:
            if self.headers.get('Host', '').lower() not in {
                    f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}:
                self.send_error(400)
                return None
            if urlsplit(self.path).path == '/api/account/v1/me':
                body = b'{"code":"READER_ONLY"}'
                self.send_response(503)
                self.send_header('Content-Type', 'application/json')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                if self.command != 'HEAD':
                    self.wfile.write(body)
                return None
            if not Path(self.translate_path(self.path)).is_file():
                raise ValueError('Not a file')
        except (ValueError, OSError):
            self.send_error(404)
            return None
        return super().send_head()

    def end_headers(self):
        self.send_header('X-Content-Type-Options', 'nosniff')
        super().end_headers()


def main():
    limit_resources()
    parser = argparse.ArgumentParser()
    parser.add_argument('--media', type=Path, default=Path(os.getenv('PAPERSHORE_MEDIA', ROOT / '.media')))
    parser.add_argument('--bundles', type=Path, help='install from local Release assets instead of downloading')
    parser.add_argument('--install-only', action='store_true', help='provision the bank without starting a server')
    parser.add_argument('--verify', action='store_true', help='recheck every installed file against the Release')
    parser.add_argument('--port', type=int, default=8000)
    args = parser.parse_args()
    media = args.media.resolve()
    try:
        if not media.exists():
            install(media, args.bundles.resolve() if args.bundles else None)
        manifest = public_files(media, args.verify)
    except HTTPError as exc:
        raise SystemExit(f'GitHub Release HTTP {exc.code}. Retry later or use --bundles.') from None
    except (OSError, EOFError, ValueError, tarfile.TarError) as exc:
        raise SystemExit(f'Bank installation failed: {exc}. Correct the issue and restart.') from None
    if args.install_only:
        sys.stderr.write(f'Bank ready: {len(manifest)} public files.\n')
        return

    def handler(*params):
        return PublicFiles(*params, media=media, manifest=manifest)

    threading.stack_size(1024 * 1024)
    with LoopbackServer(('127.0.0.1', args.port), handler) as server:
        sys.stderr.write(f'PaperShore: http://127.0.0.1:{server.server_port}/\n')
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            return


if __name__ == '__main__':
    main()
