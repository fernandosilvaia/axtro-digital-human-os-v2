"""Offline Brazilian Portuguese speech. One bounded CPU worker for the pilot."""
import asyncio
import concurrent.futures
import hashlib
from pathlib import Path

import numpy as np
from kokoro_onnx import Kokoro
from pronunciation import phonetic, phrases
from consultation import LANG, LINES, BRIDGES, speech

FILES = {
    "kokoro-v1.0.onnx": "7d5df8ecf7d4b1878015a32686053fd0eebe2bc377234608764cc0ef3636a6c5",
    "voices-v1.0.bin": "bca610b8308e8d99f32e6fe4197e7ec01679264efed0cac9140fe9c29f1fbf7d",
}


# All voices are stock styles. Never infer a style from names, voices or faces.
STYLES = {
    "office_coach": ("pf_dora", .54, "af_nicole", .22, "af_heart", 1.01),
    "mary": ("pf_dora", .61, "af_heart", .25, "af_bella", 1.02),
    "cs": ("pf_dora", .69, "af_sarah", .20, "af_heart", 1.00),
    "manager": ("pm_alex", .69, "am_michael", .21, "am_onyx", 1.02),
    "reception": ("pf_dora", .59, "af_nova", .26, "af_bella", 1.04),
    "pastor": ("pm_santa", .52, "pm_alex", .34, "am_michael", .95),
    "hr": ("pf_dora", .65, "af_nicole", .17, "af_sarah", .99),
    "sdr": ("pf_dora", .64, "af_bella", .17, "af_nova", 1.04),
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
        v = self.model.voices
        self.styles = {k: (x*v[a] + y*v[b] + (1-x-y)*v[c], speed)
                       for k, (a,x,b,y,c,speed) in STYLES.items()}
        self.localized = {
            "en": (.75*v["af_heart"] + .25*v["af_bella"], 1.0),
            "es": (.76*v["ef_dora"] + .24*v["af_heart"], 1.0),
        }
        self.prepared = {}
        self.pool = concurrent.futures.ThreadPoolExecutor(max_workers=1)

    async def warm(self):
        # Fixed pilot assets only. No inputs or generated speech enter this cache.
        for lang in LANG:
            for topic in list(LINES) + list(BRIDGES):
                text = speech(topic, lang) if topic in LINES else BRIDGES[topic][LANG.index(lang)]
                for fragment in phrases(text):
                    self.prepared[lang, fragment] = await self.speak(fragment, "mary", lang)

    def render(self, line, speaker="pf_dora", language="pt"):
        if speaker in self.styles:
            style, speed = self.styles[speaker]
            lang = "pt-br"
            if speaker == "mary" and language != "pt":
                style, speed = self.localized[language]
                lang = {"en":"en-us", "es":"es"}[language]
            sounds = phonetic(self.model.tokenizer, line, lang)
            if not sounds or len(sounds) > 500:
                raise ValueError("Unusable speech")
            samples, rate = self.model.create(sounds, voice=style, speed=speed, lang=lang,
                                              is_phonemes=True, sentence_pause=.24, clause_pause=.10)
        else:
            samples, rate = self.model.create(line, voice=speaker, speed=1.0, lang="pt-br")
        if rate != 24000 or not 0 < len(samples) <= 24000 * 45 or not np.isfinite(samples).all():
            raise ValueError("Invalid local synthesis")
        return (np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes()

    async def speak(self, line, speaker="pf_dora", language="pt"):
        if speaker == "mary" and (language, line) in self.prepared:
            return self.prepared[language, line]
        async with asyncio.timeout(15):
            return await asyncio.get_running_loop().run_in_executor(self.pool, self.render, line, speaker, language)

    def close(self):
        self.pool.shutdown(wait=False, cancel_futures=True)
