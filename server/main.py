#!/usr/bin/env python3
import argparse
import errno
import json
import mimetypes
import os
import secrets
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

sys.path.insert(0, str(Path(__file__).parent))
import compat  # noqa: F401 - first: Path.resolve as on Python 3.13+ (a symlink loop is OSError ELOOP)
from scanner import MAX_ROOTS, ReaderError, find_path
from context import Refused as ContextRefused, STATUS as CONTEXT_STATUS
from workspace import SERVER_LOCK, ContentRefused, StateWriteError, Workspace, blueprint, create_directory, hold_state
from editing import EDITABLE, JSON_NAMES, MAX_BYTES as EDIT_MAX_BYTES, Refusal
from protected import configure_state_dir, default_state_dir, describe
from peer import peer_uid
from texts import is_text, of, say, spelled

PRODUCT = 'adhara'
BODY_LIMIT = 256000
SAVE_ROUTE = '/api/edit/save'
ROUTES = frozenset({
    '/', '/api/session', '/api/workspace', '/api/content', '/api/context', '/api/directories', SAVE_ROUTE, '/api/open',
    '/api/close', '/api/forget', '/api/refresh', '/api/reorder', '/api/reference', '/api/note', '/api/expected',
    '/api/edit/delete/preview', '/api/edit/delete/cancel', '/api/edit/delete',
    '/api/git/status', '/api/git/changes', '/api/git/preview', '/api/git/commit',
    '/api/edit/enable', '/api/edit/disable', '/api/edit/read', '/api/trace', '/api/blueprint', '/api/create'})
SAVE_BODY_LIMIT = 2 * 1024 * 1024

SYSTEM_ERRORS = {
    errno.ENOENT: say('The path given does not exist.'),
    errno.EEXIST: say('A file or folder with that name already exists. Choose another name.'),
    errno.EACCES: say('No permission to access the path given.'),
    errno.EPERM: say('No permission to access the path given.'),
    errno.ENOTDIR: say('The path given is not a folder (or goes through a file).'),
    errno.ENOSPC: say('There is no free space on the disk.'),
    errno.EROFS: say('The file system is read-only.'),
    errno.ENAMETOOLONG: say('A name of the path, or the whole path, is too long.'),
    errno.ELOOP: say('The path goes through a loop of symbolic links (or through a link that cannot be followed).'),
}
GENERIC_ERROR = say('The operation could not be completed. The technical detail was recorded in the server log.')
OTHER_USER = say('Connection refused: the program that connected belongs to another system user.')
UNKNOWN_USER = say('Connection refused: it could not be confirmed that the program that connected belongs to the same system user.')
NO_TEXT = frozenset({'nodes', 'edges', 'objects'})
REFUSED_TIMEOUT = 5
REFUSED_BYTES = 65536
ROUTE_IN_LOG = 200
REFUSAL_LINES = 5
REFUSAL_WINDOW = 60


def peer_refusal(connection, client):
    try:
        uid = peer_uid(client, connection.getsockname())
        # A reset can leave a request readable after another client reuses the same port.
        connection.getpeername()
    except (OSError, ValueError):
        uid = None
    if uid == os.geteuid():
        return None
    if uid is None:
        return UNKNOWN_USER, 'Connection refused: the system user of the program that connected is unknown.'
    return OTHER_USER, f'Connection refused: the program that connected runs as uid {uid}, not as uid {os.geteuid()} of the server.'


class RefusalLines:
    def __init__(self, clock=time.monotonic):
        self.clock, self.lock, self.start, self.seen = clock, threading.Lock(), None, 0

    def take(self, line):
        with self.lock:
            now, lines = self.clock(), []
            if self.start is None or now - self.start >= REFUSAL_WINDOW:
                if self.seen > REFUSAL_LINES:
                    lines.append(f'Connections refused and not logged since the last such line: {self.seen - REFUSAL_LINES}.')
                self.start, self.seen = now, 0
            self.seen += 1
            if self.seen <= REFUSAL_LINES:
                lines.append(line)
            return lines


def log_detail(exc):
    code = getattr(exc, 'errno', None)
    if not isinstance(code, int):
        return f'{type(exc).__name__} in {ReaderError(exc).where}'
    return f'{type(exc).__name__} [Errno {code}] {os.strerror(code)}'


def public_error(exc, body=None):
    if isinstance(exc, StateWriteError):
        return exc.message, log_detail(exc.__cause__ or exc)
    if isinstance(exc, OSError):
        return SYSTEM_ERRORS.get(exc.errno, GENERIC_ERROR), log_detail(exc)
    if isinstance(exc, KeyError) and isinstance(body, dict) and exc.args and exc.args[0] not in body:
        return say('Required field missing: {field}.', field=exc.args[0]), None
    if isinstance(exc, ValueError) and len(exc.args) == 1 and is_text(exc.args[0]):
        return of(exc), None
    if isinstance(exc, (TypeError, ValueError)):
        return say('Invalid request: a field has an unexpected type or format.'), log_detail(exc)
    return GENERIC_ERROR, log_detail(exc)


def make_handler(workspace, static_dir, token):
    refusals = RefusalLines()

    class Handler(BaseHTTPRequestHandler):
        def handle(self):
            """The default traceback can include document text from the request."""
            try:
                self.refusal = peer_refusal(self.connection, self.client_address)
                if self.refusal:
                    for line in refusals.take(self.refusal[1]):
                        super().log_message('%s', line)
                    self.refuse()
                    return
                super().handle()
            except Exception as exc:
                self.close_connection = True
                self.record('Connection failed: "%s %s" %s', getattr(self, 'command', None) or '-',
                            self.route(), log_detail(exc))

        def refuse(self):
            self.close_connection = True
            self.command, self.path, self.request_version, self.requestline = None, '', 'HTTP/1.0', ''
            deadline, tail, total = time.monotonic() + REFUSED_TIMEOUT, b'', 0
            try:
                while total < REFUSED_BYTES and b'\r\n\r\n' not in tail and b'\n\n' not in tail:
                    self.connection.settimeout(max(deadline - time.monotonic(), 0.001))
                    chunk = self.connection.recv(8192)
                    if not chunk:
                        break
                    total += len(chunk)
                    tail = tail[-3:] + chunk
                self.connection.settimeout(1)
                self.send_data({'error': self.refusal[0]}, 403)
            except OSError:
                pass

        def record(self, fmt, *args):
            if not getattr(self, 'refusal', None):
                super().log_message(fmt, *args)

        def route(self):
            if getattr(self, 'foreign', False):
                return '-'
            route = getattr(self, 'served', None) or (getattr(self, 'path', '') or '').split('?', 1)[0].split('#', 1)[0]
            if route not in ROUTES and route != getattr(self, 'served', None):
                return '-'
            return route if len(route) <= ROUTE_IN_LOG else route[:ROUTE_IN_LOG] + '…'

        def parse_request(self):
            self.foreign, self.served = False, None
            return super().parse_request()

        def version_string(self):
            return PRODUCT

        def send_error(self, code, message=None, explain=None):
            self.close_connection = True
            self.send_data(b'', code, 'text/plain; charset=utf-8')

        def log_message(self, fmt, *args):
            if fmt == '"%s" %s %s' and len(args) == 3:
                self.record('"%s %s" %s %s', self.command, self.route(), args[1], args[2])
            else:
                # Base-handler parse errors can interpolate an untrusted request.
                self.record('Invalid HTTP request.')

        def explain(self, exc, body=None):
            message, detail = public_error(exc, body)
            if detail:
                self.record('Failure in "%s %s": %s', self.command, self.route(), detail)
            return message

        def internal_error(self, exc):
            failure = exc if isinstance(exc, ReaderError) else ReaderError(exc)
            print(f'aae: internal-error: {failure.kind} in {failure.where} ({self.route()})', file=sys.stderr, flush=True)
            self.send_data({'error': say('Internal failure of the reader ({kind}); the scan was not completed. '
                                         'The folder was not changed; reopen the app and, if it persists, report the error.', kind=failure.kind)}, 500)

        def send_data(self, data, status=200, content_type='application/json; charset=utf-8'):
            try:
                self.write_response(data, status, content_type)
            except ConnectionError:
                self.close_connection = True
                self.record('Client disconnected before the answer: "%s %s" %s', self.command, self.route(), status)

        def write_response(self, data, status, content_type):
            if not isinstance(data, bytes):
                data = spelled(data, NO_TEXT)
                text = json.dumps(data, ensure_ascii=False)
                try:
                    data = text.encode()
                except UnicodeEncodeError:
                    data = json.dumps(data).encode()
            self.send_response(status)
            self.send_header('Content-Type', content_type)
            self.send_header('Content-Length', str(len(data)))
            self.send_header('Cache-Control', 'no-store')
            self.send_header('X-Content-Type-Options', 'nosniff')
            self.send_header('X-Frame-Options', 'DENY')
            self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'")
            self.end_headers()
            self.wfile.write(data)

        def guard(self, auth=True):
            host = self.headers.get('Host', '')
            valid = {f'127.0.0.1:{self.server.server_port}', f'localhost:{self.server.server_port}'}
            if os.environ.get('AAE_DEV') == '1':
                valid.update({'127.0.0.1:5173', 'localhost:5173'})
            origin = self.headers.get('Origin')
            if host not in valid or (origin and origin not in {f'http://{h}' for h in valid}) or self.headers.get('Sec-Fetch-Site') == 'cross-site':
                self.foreign = True
                self.send_data({'error': say('Unauthorized origin.')}, 403)
                return False
            if auth and not secrets.compare_digest(self.headers.get('X-AAE-Token', '').encode('utf-8'), token.encode('utf-8')):
                self.send_data({'error': say('Invalid session. Reopen the app.'), 'code': 'session'}, 403)
                return False
            return True

        def target(self):
            try:
                return urlsplit(self.path)
            except ValueError:
                self.send_data({'error': say('Invalid path.')}, 400)
                return None

        def do_GET(self):
            route = self.target()
            if route is None or not self.guard(auth=route.path.startswith('/api/') and route.path != '/api/session'):
                return
            try:
                if route.path == '/api/session':
                    self.send_data({'token': token, 'home': str(Path.home()), 'defaultParent': str(Path.home()), 'product': PRODUCT,
                                    'edit': {'extensions': sorted(EDITABLE), 'names': sorted(JSON_NAMES),
                                             'maxBytes': EDIT_MAX_BYTES}})
                elif route.path == '/api/workspace':
                    with workspace.lock:
                        self.send_data(workspace.snapshot())
                elif route.path == '/api/content':
                    with workspace.lock:
                        self.send_data(workspace.content(parse_qs(route.query).get('path', [''])[0]))
                elif route.path == '/api/context':
                    query = parse_qs(route.query)
                    self.send_data(workspace.context(query.get('harness', [''])[0], query.get('path', [''])[0]))
                elif route.path == '/api/directories':
                    path = Path(workspace._path(parse_qs(route.query).get('path', [str(Path.home())])[0], strict=True))
                    if not path.is_dir():
                        raise ValueError(say('Give a folder.'))
                    entries = sorted([{'name': p.name, 'path': str(p)} for p in path.iterdir() if p.is_dir() and not p.is_symlink()], key=lambda x: x['name'].lower())
                    self.send_data({'path': str(path), 'parent': str(path.parent), 'directories': entries})
                elif route.path.startswith('/api/'):
                    self.send_data({'error': say('Route not found.')}, 404)
                else:
                    target = (static_dir / route.path.lstrip('/')).resolve()
                    if not target.is_relative_to(static_dir.resolve()):
                        self.send_data({'error': say('Invalid path.')}, 403)
                        return
                    if target.is_file():
                        self.served = '/' + target.relative_to(static_dir.resolve()).as_posix()
                    else:
                        target = static_dir / 'index.html'
                    self.send_data(target.read_bytes(), content_type=mimetypes.guess_type(str(target))[0] or 'application/octet-stream')
            except ContextRefused as exc:
                self.send_data({'error': of(exc), 'code': exc.code}, CONTEXT_STATUS[exc.code])
            except ContentRefused as exc:
                self.send_data({'error': of(exc), 'code': exc.code}, 403)
            except ReaderError as exc:
                self.internal_error(exc)
            except (OSError, ValueError, KeyError) as exc:
                self.send_data({'error': self.explain(exc)}, 400)
            except Exception as exc:
                self.internal_error(exc)

        def do_POST(self):
            target = self.target()
            if target is None or not self.guard():
                return
            body = None
            route = target.path
            try:
                try:
                    length = int(self.headers.get('Content-Length', 0))
                except ValueError as exc:
                    raise ValueError(say('Invalid Content-Length header.')) from exc
                limit = SAVE_BODY_LIMIT if route == SAVE_ROUTE else BODY_LIMIT
                if route == SAVE_ROUTE and length > limit:
                    raise Refusal('too-large')
                if self.headers.get('Content-Type', '').split(';')[0] != 'application/json' or not 0 < length <= limit:
                    raise ValueError(say('Invalid or too large JSON request.'))
                try:
                    text = self.rfile.read(length).decode('utf-8')
                except UnicodeDecodeError as exc:
                    raise ValueError(say('The request body is not UTF-8.')) from exc
                try:
                    body = json.loads(text)
                except RecursionError as exc:
                    raise ValueError(say('The JSON request exceeded the depth limit.')) from exc
                except ValueError as exc:
                    raise ValueError(say('The request body is not valid JSON.')) from exc
                if not isinstance(body, dict):
                    raise ValueError(say('JSON object expected.'))
                if route == SAVE_ROUTE:
                    self.send_data(workspace.edit_save(body.get('path'), body.get('baseSha256'), body.get('text')))
                    return
                if route == '/api/git/status':
                    self.send_data(workspace.git_status(body.get('root')))
                    return
                with workspace.lock:
                    if route == '/api/open':
                        result = workspace.open(body['path'], replace=body.get('replace', False), before=body.get('before'))
                    elif route == '/api/close':
                        result = workspace.close(body['path'])
                    elif route == '/api/forget':
                        result = workspace.forget(body['path'], notes=body.get('notes', False), close=body.get('close', False))
                    elif route == '/api/refresh':
                        result = workspace.refresh()
                    elif route == '/api/reorder':
                        result = workspace.reorder(body.get('order'))
                    elif route == '/api/reference':
                        result = workspace.adopt_reference(body['root']) if 'root' in body else workspace.adopt_reference()
                    elif route == '/api/note':
                        result = workspace.note(body['node'], body['body'])
                    elif route == '/api/expected':
                        result = workspace.expect(body.get('root'), body.get('key'), body.get('expected', True), body.get('reason', ''))
                    elif route == '/api/edit/enable':
                        result = workspace.enable_editing(body.get('root'))
                    elif route == '/api/edit/disable':
                        result = workspace.disable_editing(body.get('root'))
                    elif route == '/api/edit/read':
                        result = workspace.edit_read(body.get('path'))
                    elif route == '/api/edit/delete/preview':
                        result = workspace.delete_preview(body.get('path'), body.get('onceRoot'))
                    elif route == '/api/edit/delete/cancel':
                        result = workspace.cancel_delete(body.get('permit'))
                    elif route == '/api/edit/delete':
                        result = workspace.edit_delete(body.get('path'), body.get('baseSha256'), body.get('permit'))
                    elif route == '/api/git/changes':
                        result = workspace.git_changes(body.get('root'), body.get('recent'))
                    elif route == '/api/git/preview':
                        result = workspace.git_preview(body.get('root'), body.get('revision'), body.get('path'))
                    elif route == '/api/git/commit':
                        result = workspace.git_commit(body.get('root'), body.get('revision'), body.get('paths'), body.get('message'))
                    elif route == '/api/trace':
                        conventions = body.get('conventions', False)
                        if not isinstance(conventions, bool):
                            raise ValueError(say('The option to include conventions must be a boolean.'))
                        result = find_path(workspace.model, body['start'], body['end'], body.get('direction', 'directed'), conventions)
                    elif route == '/api/blueprint':
                        result = {'files': blueprint(body)}
                    elif route == '/api/create':
                        if len(workspace.model['roots']) >= MAX_ROOTS:
                            raise ValueError(say('Close a folder before creating another (limit of {max}).', max=MAX_ROOTS))
                        path = create_directory(body)
                        try:
                            result = workspace.open(path)
                        except (OSError, ValueError, KeyError, TypeError) as exc:
                            raise ValueError(say('Folder created at {path}, but the project could not be opened or saved. '
                                                 'The files were kept. Use “Add folder” to open that path '
                                                 'after solving the error: {error}', path=path, error=self.explain(exc))) from exc
                    else:
                        self.send_data({'error': say('Route not found.')}, 404)
                        return
                    self.send_data(result)
            except Refusal as exc:
                # Preserve the unconfirmed code so the client checks the disk before retrying.
                self.send_data({'error': of(exc), 'code': exc.code}, exc.status)
            except ReaderError as exc:
                self.internal_error(exc)
            except (OSError, ValueError, KeyError, TypeError) as exc:
                self.send_data({'error': self.explain(exc, body)}, 400)
            except Exception as exc:
                self.internal_error(exc)
    return Handler


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--port', type=int, default=47831)
    parser.add_argument('--state-dir', default=str(default_state_dir()))
    parser.add_argument('--static-dir', default=str(Path(__file__).resolve().parents[1] / 'dist'))
    args = parser.parse_args()
    configure_state_dir(args.state_dir)
    state = Path(args.state_dir).expanduser().resolve()
    try:
        held = hold_state(state)  # Kept open, and so locked, until the process ends.
    except ValueError as exc:
        raise SystemExit(f'Adhara did not start: {exc}') from None
    except OSError as exc:
        raise SystemExit(f'Adhara did not start: could not lock {state / SERVER_LOCK}: {exc.strerror or exc}.') from None
    if held is None:
        raise SystemExit(f'Adhara did not start: another server is already using the state folder {state}.')
    try:
        workspace = Workspace(args.state_dir)
    except ValueError as exc:
        raise SystemExit(f'Adhara did not start: {exc}') from None
    server = ThreadingHTTPServer(('127.0.0.1', args.port), make_handler(workspace, Path(args.static_dir), secrets.token_urlsafe(32)))
    print(f'Adhara: http://127.0.0.1:{server.server_port}', flush=True)
    try:
        print('Protected paths: ' + '; '.join(describe()), flush=True)
    except ValueError:
        pass
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
