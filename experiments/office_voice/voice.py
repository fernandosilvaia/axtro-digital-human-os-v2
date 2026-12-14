"""Offline Brazilian Portuguese speech. One bounded CPU worker for the pilot."""
import asyncio
import concurrent.futures
import hashlib
from pathlib import Path

import numpy as np
from kokoro_onnx import Kokoro
from pronunciation import phonetic

FILES = {
    "kokoro-v1.0.onnx": "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}


class Voice:
    def __init__(self, directory):
        paths = []
        for name, digest in FILES.items():
            path = Path(directory) / name
            with path.open("rb") as source:
                if hashlib.file_digest(source, "sha256").hexdigest() != digest:
                    raise ValueError("Unrecognized speech model")
            paths.append(str(path))
        self.model = Kokoro(*paths)
        # Keep the Brazilian base and interpolate two stock styles for a softer delivery.
        self.coach = (.54*self.model.voices["pf_dora"] + .22*self.model.voices["af_nicole"]
                      + .24*self.model.voices["af_heart"])
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)

    def render(self, line, speaker="pf_dora"):
        if speaker == "office_coach":
            sounds = phonetic(self.model.tokenizer, line)
            if not sounds or len(sounds) > 500:
                raise ValueError("Unusable speech")
            samples, rate = self.model.create(sounds, voice=self.coach, speed=1.01, lang="pt-br",
                                              is_phonemes=True, sentence_pause=.24, clause_pause=.10)
        else:
            samples, rate = self.model.create(line, voice=speaker, speed=1.0, lang="pt-br")
        if rate != 24000 or not 0 < len(samples) <= 24000 * 45 or not np.isfinite(samples).all():
            raise ValueError("Invalid local synthesis")
        return (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()

    async def speak(self, line, speaker="pf_dora"):
        async with asyncio.timeout(15):
            return await asyncio.get_running_loop().run_in_executor(self.pool, self.render, line, speaker)

    def close(self):
        self.pool.shutdown(wait=False, cancel_futures=True)
