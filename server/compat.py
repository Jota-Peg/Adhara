"""Before Python 3.13, Path.resolve raises RuntimeError for symlink loops. Callers expect OSError."""
from __future__ import annotations

import os
import pathlib
import sys


def _resolve(self, strict=False):
    return type(self)(os.path.realpath(self, strict=strict))


def patch(cls=pathlib.Path) -> None:
    cls.resolve = _resolve


if sys.version_info < (3, 13):
    patch()
