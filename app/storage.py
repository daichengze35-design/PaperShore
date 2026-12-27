import sqlite3
import time
from contextlib import contextmanager
from pathlib import Path

SCHEMA = '''
CREATE TABLE IF NOT EXISTS accounts(
 id TEXT PRIMARY KEY, phone TEXT NOT NULL UNIQUE, nickname TEXT NOT NULL,
 password TEXT NOT NULL, avatar BLOB, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions(
 token TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 expires INTEGER NOT NULL, csrf TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_account ON sessions(account);
CREATE TABLE IF NOT EXISTS sms(
 id TEXT PRIMARY KEY, phone TEXT NOT NULL, purpose TEXT NOT NULL, account TEXT,
 created INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, consumed INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sms_phone ON sms(phone, created);
CREATE TABLE IF NOT EXISTS attempts(bucket TEXT NOT NULL, created INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS attempts_bucket ON attempts(bucket, created);
CREATE TABLE IF NOT EXISTS targets(
 kind TEXT NOT NULL, id TEXT NOT NULL, subject TEXT NOT NULL, title TEXT NOT NULL,
 locator TEXT NOT NULL, tags TEXT NOT NULL, rubric TEXT, PRIMARY KEY(kind,id)
);
CREATE TABLE IF NOT EXISTS favorites(
 account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, kind TEXT NOT NULL,
 target TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(account,kind,target),
 FOREIGN KEY(kind,target) REFERENCES targets(kind,id)
);
CREATE TABLE IF NOT EXISTS progress(
 account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE, kind TEXT NOT NULL,
 target TEXT NOT NULL, manual INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL,
 PRIMARY KEY(account,kind,target), FOREIGN KEY(kind,target) REFERENCES targets(kind,id)
);
CREATE TABLE IF NOT EXISTS jobs(
 id TEXT PRIMARY KEY, account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, target TEXT NOT NULL, day TEXT NOT NULL, state TEXT NOT NULL,
 created INTEGER NOT NULL, retry_of TEXT, request_key TEXT, request_hash TEXT, error TEXT,
 UNIQUE(account,request_key), FOREIGN KEY(kind,target) REFERENCES targets(kind,id)
);
CREATE UNIQUE INDEX IF NOT EXISTS one_active ON jobs(account) WHERE state IN ('accepted','running');
CREATE INDEX IF NOT EXISTS jobs_daily ON jobs(account,day,kind,state);
CREATE TABLE IF NOT EXISTS reports(
 id TEXT PRIMARY KEY, job TEXT NOT NULL UNIQUE REFERENCES jobs(id) ON DELETE CASCADE,
 account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, target TEXT NOT NULL, created INTEGER NOT NULL,
 markdown TEXT NOT NULL, score TEXT, maximum TEXT, UNIQUE(account,kind,target)
);
CREATE TABLE IF NOT EXISTS mapped(
 report TEXT NOT NULL REFERENCES reports(id) ON DELETE CASCADE,
 account TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
 target TEXT NOT NULL, created INTEGER NOT NULL, markdown TEXT NOT NULL,
 score TEXT, maximum TEXT, PRIMARY KEY(report,target)
);
CREATE INDEX IF NOT EXISTS mapped_user_target ON mapped(account,target,created);
PRAGMA user_version=1;
'''


class Store:
    def __init__(self, path, ledger=None, now=None):
        self.path = Path(path)
        self.ledger = Path(ledger or self.path.with_suffix('.deletions.sqlite3'))
        self.now = now or (lambda: int(time.time()))
        self.path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        for path in (self.path, self.ledger):
            with self.connect(path) as db:
                db.execute('PRAGMA journal_mode=WAL')
                if path == self.path:
                    if db.execute('PRAGMA user_version').fetchone()[0] not in (0, 1):
                        raise RuntimeError('Unsupported database schema')
                    db.executescript(SCHEMA)
                else:
                    db.execute('CREATE TABLE IF NOT EXISTS deletions(id TEXT PRIMARY KEY, deleted INTEGER NOT NULL)')
        self.scrub_deleted()

    @staticmethod
    def connect(path):
        db = sqlite3.connect(path, timeout=5, factory=ClosingConnection)
        db.row_factory = sqlite3.Row
        db.execute('PRAGMA foreign_keys=ON')
        db.execute('PRAGMA synchronous=FULL')
        return db

    @contextmanager
    def tx(self):
        with self.connect(self.path) as db:
            db.execute('BEGIN IMMEDIATE')
            yield db

    def read(self):
        return self.connect(self.path)

    def deleted(self, account):
        with self.connect(self.ledger) as ledger:
            return ledger.execute('SELECT 1 FROM deletions WHERE id=?', (account,)).fetchone() is not None

    def tombstone(self, account):
        with self.connect(self.ledger) as ledger:
            ledger.execute('INSERT OR IGNORE INTO deletions VALUES (?,?)', (account, self.now()))

    def scrub_deleted(self):
        with self.connect(self.ledger) as ledger, self.tx() as db:
            for row in ledger.execute('SELECT id FROM deletions'):
                db.execute('DELETE FROM sms WHERE account=? OR phone=(SELECT phone FROM accounts WHERE id=?)', (row[0], row[0]))
                db.execute('DELETE FROM accounts WHERE id=?', (row[0],))


class ClosingConnection(sqlite3.Connection):
    def __exit__(self, *args):
        try:
            return super().__exit__(*args)
        finally:
            self.close()
