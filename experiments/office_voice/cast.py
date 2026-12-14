"""One warm renderer. Never return pixels of a different presenter."""
import asyncio
import hashlib
from pathlib import Path
from presenter import Presenter


class Cast:
    def __init__(self):
        self.current = None
        self.loading = None
        self.key = None

    def get(self, key, asset):
        if self.key == key:
            return self.current
        if self.loading and not self.loading.done():
            return None
        if self.current:
            self.current.close()
        self.current, self.key = None, key
        self.loading = asyncio.create_task(self._load(key, asset))
        return None

    async def _load(self, key, asset):
        path, digest = asset
        try:
            if path.is_symlink() or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
                raise ValueError("Unapproved portrait")
            renderer = await asyncio.to_thread(Presenter, path)
            if key == self.key:
                self.current = renderer
            else:
                renderer.close()
        except Exception:
            # Degrade until the next profile change instead of retrying on each frame.
            self.current = None

    def close(self):
        self.key = None
        if self.current:
            self.current.close()
            self.current = None


def bind(gateway, folder, target):
    path = Path(folder) / (target+".jpg")
    pin = path.with_suffix(".sha256")
    if not all(p.is_file() and not p.is_symlink() for p in (path,pin)):
        return
    url_hash, digest = pin.read_text().split()
    if len(url_hash) != 64 or hashlib.sha256(path.read_bytes()).hexdigest() != digest:
        return
    gateway.presenters[target] = path, digest
    gateway.bindings[target] = url_hash
