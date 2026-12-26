"""Audio bytes behind one small interface. Local disk today; an object store needs only these methods."""

import hashlib
import os
import re
import shutil
import tempfile
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Protocol

from .config import get_settings

KEY = re.compile(r"^[a-z0-9][a-z0-9/_.-]{1,118}$")


class TooLarge(Exception):
    pass


class Storage(Protocol):
    async def write(self, key: str, chunks: AsyncIterator[bytes], limit: int) -> tuple[int, str]: ...
    def path(self, key: str) -> Path: ...
    def put_file(self, key: str, source: Path) -> None: ...
    def delete(self, key: str) -> None: ...
    def delete_prefix(self, prefix: str) -> None: ...


class LocalStorage:
    def __init__(self, root: Path):
        self.root = root.resolve()
        self.root.mkdir(parents=True, exist_ok=True)

    def path(self, key: str) -> Path:
        # keys are built by the server, but a path must never leave the root whatever is passed in
        p = (self.root / key).resolve()
        if not KEY.match(key) or not p.is_relative_to(self.root):
            raise ValueError("bad storage key")
        return p

    async def write(self, key: str, chunks: AsyncIterator[bytes], limit: int) -> tuple[int, str]:
        dest = self.path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp = tempfile.mkstemp(dir=dest.parent, prefix=".up-")
        size, digest = 0, hashlib.sha256()
        try:
            with os.fdopen(fd, "wb") as f:
                async for c in chunks:
                    size += len(c)
                    if size > limit:
                        raise TooLarge
                    digest.update(c)
                    f.write(c)
            Path(tmp).replace(dest)
        except BaseException:
            Path(tmp).unlink(missing_ok=True)
            raise
        return size, digest.hexdigest()

    def put_file(self, key: str, source: Path) -> None:
        dest = self.path(key)
        dest.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(source, dest)

    def delete(self, key: str) -> None:
        self.path(key).unlink(missing_ok=True)

    def delete_prefix(self, prefix: str) -> None:
        shutil.rmtree(self.path(prefix), ignore_errors=True)


def get_storage() -> Storage:
    return LocalStorage(get_settings().storage_dir)
