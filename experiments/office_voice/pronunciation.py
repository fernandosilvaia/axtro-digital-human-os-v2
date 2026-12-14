"""Spoken form only. Keep the CRM response and on-screen captions intact."""
import re

# Stock Brazilian voice with a small English phonetic lexicon for the Office.
# IPA accepted by the pinned Kokoro tokenizer. Use boundaries, never substrings.
_SOUNDS = {
    "mary": "mˈɛɹi",
    "martin": "mˈaɹtʃin",
    "donna": "dˈɔnɐ",
    "bob": "bˈɔb",
    "axe": "ˈæks",
    "axel": "ˈæksəl",
    "wendy": "wˈɛndi",
    "billion": "bˈɪljən",
    "insurance": "ɪnʃˈʊɹəns",
    "group": "ɡɹˈuːp",
    "iul": "ˈaɪ jˈuː ˈɛl",
    "term life": "tˈɜɹm lˈaɪf",
    "whole life": "hˈoʊl lˈaɪf",
    "indexed universal life": "ˈɪndɛkst jˌuːnɪvˈɜɹsəl lˈaɪf",
    "life insurance": "lˈaɪf ɪnʃˈʊɹəns",
    "follow-up": "fˈɑloʊ ˈʌp",
    "lead": "lˈiːd",
    "leads": "lˈiːdz",
    "role-play": "ɹˈoʊl plˈeɪ",
    "coach": "kˈoʊtʃ",
    "coaching": "kˈoʊtʃɪŋ",
    "crm": "sˌe ɛʁi ˈemi",
    "sdr": "ˌɛsi dˌe ˈɛʁi",
    "ia": "ˌi ˈa",
}
_WORD = re.compile(r"(?<!\w)(" + "|".join(map(re.escape, sorted(_SOUNDS, key=len, reverse=True))) + r")(?!\w)", re.I)


def normalize(line):
    line = re.sub(r"[*_#`]+", "", line)
    line = re.sub(r"\bI[.]\s*U[.]\s*L\b", "IUL", line, flags=re.I)
    line = re.sub(r"\b(follow|role)[ -](up|play)\b", r"\1-\2", line, flags=re.I)
    line = re.sub(r"(?<=\d)\s*%", " por cento", line)
    line = re.sub(r"(?<!\w)(US\$|R\$|\$)\s*([0-9]+)(?![0-9]|[.,][0-9])",
                  lambda m: m[2] + (" reais" if m[1] == "R$" else " dólares"), line)
    return " ".join(line.split())


def phonetic(tokenizer, text, lang="pt-br"):
    parts = []
    for i, word in enumerate(_WORD.split(normalize(text))):
        if not word.strip():
            continue
        if i % 2 and (word.lower() != "ia" or word == "IA"):
            parts.append(_SOUNDS[word.lower()])
        elif re.search(r"\w", word):
            parts.append(tokenizer.phonemize(word, lang=lang))
        else:
            parts.append(word.strip())
    return re.sub(r" +([.,:?!;])", r"\1", " ".join(parts)).strip()


def phrases(text):
    """Keep short sentences in a single take. Prefer a clause break for long ones."""
    line = " ".join(text.split())
    while len(line) > 158:
        prefix = line[:159]
        boundaries = [m.start() for m in re.finditer(r"(?<=[.?!;:,]) ", prefix) if m.start() >= 40]
        end = boundaries[-1] if boundaries else prefix.rfind(" ")
        if end < 1:
            end = 158
        for m in _WORD.finditer(line):
            if m.start() < end < m.end():
                end = m.start()
                break
        yield line[:end].strip()
        line = line[end:].lstrip()
    if line:
        yield line
