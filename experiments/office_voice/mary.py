"""Ephemeral multilingual internal pilot. No tools or customer transcript storage."""
import hashlib
import logging
import re
import unicodedata

from consultation import LANG, LINES, BRIDGES, speech
from interpreter import TOPICS
from crm import Coach, _RPC, _uuid

MARY = "6552866a-f1ff-481b-88df-e8093fc65d73"  # reserved route, never a credential
PHOTO = "https://billioncrm.com/closer/mary.webp"
HELLO = speech("hello", "pt")
log = logging.getLogger("office")


def fold(text):
    return " ".join(re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()))


def language(line, current):
    for lang, pattern in (("en", "english|ingles"), ("es", "espanol|espanhol|spanish"),
                          ("pt", "portugues|portuguese")):
        if matches(pattern, line):
            return lang
    for lang, pattern in (
        ("en", r"yes|i agree|can you|could you|what|my|please|you|i want|how|i need|i have|i do|tell me"),
        ("es", r"si|puedes|quiero|explicame|mi|tengo|cuanto|hijos|puede|estoy|necesito"),
        ("pt", r"sim|meu|minha|voce|quero|pode|tenho|filhos|como funciona|quanto"),
    ):
        if re.search(r"\b(?:" + pattern + r")\b", line):
            return lang
    return current


def product(line):
    term = re.search(r"\b(term|termo|temporario|temporal|prazo|plazo|terme|terma)\b", line)
    iul = re.search(r"\b(iul|i u l|ai u el|aiu el|indexado|permanente|universal|indexed)\b", line)
    if (term and iul) or re.search(r"\b(comparar|compare|compara|diferenca|diferencia|different|difference|os dois|ambos|both|los dos)\b", line):
        return "compare"
    if iul:
        return "iul"
    if term:
        return "term"


# High precision cases override the model. The model never grants permission.
RULES = (
    ("partner", "conversar com|falar com (?:minha|meu)|hablar con mi|talk to my|ask my"),
    ("coverage", "ja tenho|ya tengo|already have|emprego|empleo|empresa|jobs?|employer|trabalho|work coverage"),
    ("sustainable", "no futuro|longo prazo|a futuro|long run|in the future|keep paying"),
    ("price", "caro|preco|precio|orcamento|quanto custa|cuanto cuesta|nao cabe|mensalidade|nao posso pagar|expensive|afford|budget|presupuesto|how much"),
    ("time", "pensar|depois|sem tempo|amanha|think about|sleep on it|mas tarde|pensarlo"),
    ("illustration", "ilustracao|illustration|ilustracion|projecao|projection|proyeccion"),
    ("risk", "garanti[a-z]*|ris[ck]s?|riscos?|riesgo|perder|rendimento|retorno|juros|taxas?|custos?|saldo|guarantee[a-z]*|lose|fees|market|intereses|costos"),
    ("renewal", "renovar|renovacao|conversao|acaba|termina|vencer|vence|expires?|renew|conversion"),
    ("duration", r"(?:[0-9]+|vinte|dez|twenty|ten|veinte) (?:anos|years)"),
    ("mortgage", "hipoteca|mortgage|casa|home loan"),
    ("family", "filh[oa]s?|familia|family|children|kids|hij[oa]s?|espos[oa]|wife|husband"),
    ("income", "renda|income|ingresos"),
    ("trust", "confiar|trust|golpe|scam|estafa"),
)
FOLLOW = dict(discover="clarify", term="renewal", renewal="compare", iul="risk",
              risk="illustration", family="income", coverage="income", mortgage="income",
              duration="renewal", price="sustainable", compare="clarify", income="duration")
OBJECTIONS = dict(price="price", sustainable="price", coverage="coverage", time="time",
                  partner="time", risk="risk", trust="risk")


def matches(pattern, line):
    return re.search(r"\b(?:" + pattern + r")\b", line) is not None


class Conversation:
    def __init__(self):
        self.seq, self.slide = 0, 1
        self.stage, self.outcome, self.objection = "consent", "open", "none"
        self.lang, self.topic, self.goal = "pt", "hello", None
        self.pending_product = None

    def packet(self):
        return dict(kind="mary", seq=self.seq, slide=self.slide, stage=self.stage,
                    outcome=self.outcome, objection=self.objection)

    def turn(self, text, *, delivered=True, inferred=None):
        if self.stage == "closed" or self.seq >= 64:
            raise PermissionError("Closed")
        self.seq += 1
        line = fold(text)
        previous = self.lang
        self.lang = language(line, self.lang)

        def has(pattern):
            return matches(pattern, line)

        def say(topic, stage="explain"):
            self.stage, self.topic, self.slide = stage, topic, LINES[topic][0]
            return speech(topic, self.lang)

        def close(outcome):
            self.outcome = outcome
            return say("requested" if outcome == "review" else outcome, "closed")

        if has("pare|parar|encerre|encerrar|desligue|cancela|revogo|nao autorizo|nao permito|nao concordo|nao quero continuar|nao grave|nao analise|nao quero que analise|retire minha autorizacao|chega|stop|end the call|hang up|withdraw|do not consent|don t consent|do not analyze|don t analyze|no analices|no autorizo|no acepto|terminar la llamada|detente|cuelga"):
            return close("stop")
        yes = line in ("sim", "sim pode", "pode sim", "concordo", "eu concordo", "autorizo",
                       "sim eu autorizo", "sim eu concordo", "pode continuar", "pode explicar", "sim claro",
                       "yes", "i agree", "yes i agree", "yes please", "si", "si acepto", "si claro", "acepto")
        if self.stage == "consent":
            if has("nao|talvez|depois|not|don t|maybe|later|despues|quizas|tampouco|nunca") or line.startswith(("no ", "nope")) or line == "no" or (self.lang != "pt" and has("no")):
                return close("stop")
            if not delivered or self.lang != previous:
                self.pending_product = None
                return say("hello", "consent")
            requested = product(line)
            explicit = re.fullmatch(
                r"(?:sim|si|yes)(?: eu concordo| i agree| aceito| acepto)? "
                r"(?:quero entender|me explique|me explica|quero comparar|quero saber|pode explicar|"
                r"can you explain|please explain|i want to compare|quiero entender|explicame|quiero comparar)"
                r"(?: [a-z0-9]+){0,14}", line)
            if yes or (explicit and requested and not has("mas|se|sem|exceto|so|but|unless|without|if|except|pero|sin|excepto|apenas|only|consentimento|gravar|analise|restricao|desde que|condicao|record|analyze|grabacion|analizar")):
                return say(requested or self.pending_product or "discover", "discovery")
            self.pending_product = requested
            return say("ask", "consent")
        if has("nao tenho interesse|sem interesse|nao quero mais|agora nao|prefiro nao|nao me ligue|not interested|no me interesa|no quiero seguir|no thanks|no gracias") or line in ("nao", "no", "nao quero", "nao obrigado", "nao obrigada", "no quiero", "no thank you"):
            return close("declined")
        if self.stage == "handoff" and has("nao quero|nao preciso|no quiero|don t want|do not want"):
            return close("declined")
        if self.stage == "handoff" and line in ("nao agora", "agora nao", "not now", "ahora no"):
            return close("declined")
        if self.stage == "handoff" and (yes or line in ("sim quero", "quero essa revisao", "quero falar com o agente")):
            confirmed = line in ("sim", "sim quero", "quero essa revisao", "sim eu concordo", "quero falar com o agente",
                                 "yes", "yes please", "yes i agree", "si", "si acepto")
            return close("review") if delivered and confirmed and self.lang == previous else say("review", "handoff")
        if has("minhas tarefas|senha|documentos|cpf|social security|saude|diagnostico|doenca|banco|medicamento|password|ssn|medical|bank|salud|contrasena"):
            return say("private", "handoff")
        if has("contratar|comprar|cotacao|cotizacion|proposta|fechar|humano|agente|agent|quote|sign up|buy|qual o melhor|melhor pra mim|recomenda|best for me|mejor para mi"):
            if has("nao quero|nao preciso|no quiero|don t want|do not want"):
                return close("declined")
            return say("review", "handoff")
        if has("repete|repetir|nao entendi|mais devagar|repeat|otra vez|repite") or (
                previous != self.lang and has("english|ingles|espanhol|espanol|spanish|portugues|portuguese")
                and not product(line)):
            return say(self.topic, self.stage)
        if yes or line in ("continue", "continuar", "seguir", "proximo", "go on", "continua"):
            target = FOLLOW.get(self.topic, "clarify")
        else:
            target = next((topic for topic, pattern in RULES if has(pattern)), None)
            if product(line) == "compare" and target in ("family", "mortgage", "income", "duration"):
                if target in BRIDGES:
                    self.goal = target
                target = "compare"
            target = target or product(line) or (inferred if inferred in TOPICS else "clarify")
        if target == self.topic:
            target = FOLLOW.get(target, "clarify" if target != "clarify" else "discover")
        if target in BRIDGES:
            self.goal = target
        self.objection = OBJECTIONS.get(target, self.objection)
        bridge = self.goal and self.topic != self.goal and target in ("term", "compare", "duration")
        stage = "handoff" if target in ("illustration", "sustainable") else "check" if target in (
            "price", "coverage", "clarify", "time", "partner", "trust", "family") else "explain"
        answer = say(target, stage)
        if bridge:
            return BRIDGES[self.goal][LANG.index(self.lang)] + " " + answer
        return answer


class Mary(Coach):
    allow_tasks = False
    photo = PHOTO
    greeting = HELLO
    delivered = False

    def __init__(self, *args):
        super().__init__(*args)
        self.flow = Conversation()
        self.interpreter = None
        self.pending = None

    async def authorize(self):
        data = await self._json(_RPC+"mary_assisted_access", {})
        account, user = _uuid(data.get("account_id")), _uuid(data.get("actor_id"))
        member = hashlib.sha256(f"{account}:{user}".encode()).hexdigest()
        if self._allowed != (account, MARY) or self._member not in (None, member):
            raise PermissionError("Wrong operation")
        self._member = member
        return member

    async def preflight(self):
        if not self._member:
            raise PermissionError("No member")

    async def reply(self, text, check):
        check()
        inferred = None
        if self.interpreter and self.flow.stage in ("discovery", "explain", "check") and not matches(
                "pare|stop|detente|senha|cpf|ssn|saude|password|medical|[0-9]{4,}", fold(text)):
            try:
                inferred = await self.interpreter.choose(fold(text), self.flow.topic, self.flow.goal)
            except Exception as exc:
                log.warning("mary local interpreter fallback %s", type(exc).__name__)
            check()
        self.pending = self.flow.turn(text, delivered=self.delivered, inferred=inferred)
        self.delivered = False
        return self.pending

    async def claim_speech(self, answer):
        expected, self.pending = self.pending, None
        if not expected or expected != answer:
            raise PermissionError("Stale reply")
        return answer
