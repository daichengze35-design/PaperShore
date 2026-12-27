"""Reversible encryption for account passwords, isolated from session tokens."""
from hmac import compare_digest
import base64
import os
from pathlib import Path
import stat

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


NONCE_SIZE = 12


def read_key(path):
    path = Path(path)
    try:
        with os.fdopen(os.open(path, os.O_RDONLY | os.O_NOFOLLOW, 0), 'rb') as stream:
            info = os.fstat(stream.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_uid != os.geteuid() or stat.S_IMODE(info.st_mode) != 0o600:
                raise ValueError('密码密钥必须是当前服务用户持有的 0600 普通文件')
            raw = stream.read(66)
    except OSError as exc:
        raise ValueError('无法读取密码密钥') from exc
    if len(raw) == 65 and raw.endswith(b'\n'):
        raw = raw[:-1]
    if len(raw) != 64:
        raise ValueError('密码密钥必须是 32 字节的十六进制文本')
    try:
        return bytes.fromhex(raw.decode('ascii'))
    except (UnicodeDecodeError, ValueError) as exc:
        raise ValueError('密码密钥格式无效') from exc


def generate_key(path):
    path = Path(path)
    if path.exists():
        raise ValueError('密码密钥已存在，拒绝覆盖')
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    descriptor = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL | os.O_NOFOLLOW, 0o600)
    with os.fdopen(descriptor, 'wb') as stream:
        stream.write(os.urandom(32).hex().encode('ascii'))
        stream.flush()
        os.fsync(stream.fileno())


class Passwords:
    def __init__(self, key):
        if len(key) != 32:
            raise ValueError('密码密钥长度无效')
        self._cipher = AESGCM(key)

    def encrypt(self, value):
        nonce = os.urandom(NONCE_SIZE)
        return 'v1|' + base64.urlsafe_b64encode(nonce + self._cipher.encrypt(nonce, value.encode('utf-8'), None)).decode('ascii')

    def decrypt(self, value):
        if not isinstance(value, str) or not value.startswith('v1|'):
            raise ValueError('密码密文格式无效')
        try:
            raw = base64.urlsafe_b64decode(value[3:].encode('ascii'))
            if len(raw) < NONCE_SIZE + 16:
                raise ValueError('密码密文格式无效')
            return self._cipher.decrypt(raw[:NONCE_SIZE], raw[NONCE_SIZE:], None).decode('utf-8')
        except (InvalidTag, UnicodeDecodeError, ValueError, TypeError) as exc:
            raise ValueError('密码密文无法解密') from exc

    def matches(self, stored, candidate):
        try:
            return compare_digest(self.decrypt(stored).encode('utf-8'), candidate.encode('utf-8'))
        except ValueError:
            return False
