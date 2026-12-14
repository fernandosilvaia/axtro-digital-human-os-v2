"""Ephemeral, closed vocabulary pilot. No customer transcript, tools or provider call."""
import hashlib
import re
import unicodedata
from crm import Coach, _RPC, _uuid

MARY = "6552866a-f1ff-481b-88df-e8093fc65d73"  # reserved route, never a credential
PHOTO = "https://billioncrm.com/closer/mary.webp"
HELLO = ("Oi, sou a Mary, representante virtual da Billion Insurance Group. Sou uma IA. "
         "Posso explicar os seguros e analisar suas respostas sem gravar a conversa?")
SLIDES = (
    HELLO,
    "Quem você quer proteger, e por quanto tempo essa pessoa dependeria da sua renda?",
    "O Term Life protege por um prazo definido. Em geral não acumula valor em dinheiro. Qual prazo faria sentido?",
    "Quando o prazo acaba, a proteção pode terminar. Renovação e conversão dependem da apólice. Quer comparar com o IUL?",
    "No IUL, os juros podem acompanhar parte da variação de um índice. A proteção depende de manter a apólice em vigor. Vamos falar dos custos?",
    "Mesmo sem juros negativos, os custos podem reduzir o saldo e a cobertura pode acabar. Quer comparar os dois seguros?",
    "O Term Life cobre um período. O IUL pode durar mais, mas tem custos e projeções sem garantia. Qual diferença pesa mais para você?",
    "O que ainda ficou em dúvida? Podemos revisar o prazo, os custos ou as garantias.",
    "Se quiser, um agente licenciado pode avaliar suas necessidades e preparar uma cotação. Quer essa revisão?",
)


def fold(text):
    return " ".join(re.findall(r"[a-z0-9]+", unicodedata.normalize("NFKD", text.lower()).encode("ascii", "ignore").decode()))


class Conversation:
    def __init__(self):
        self.seq, self.slide = 0, 1
        self.stage, self.outcome, self.objection = "consent", "open", "none"

    def packet(self):
        return dict(kind="mary", seq=self.seq, slide=self.slide, stage=self.stage,
                    outcome=self.outcome, objection=self.objection)

    def turn(self, text, *, delivered=True):
        if self.stage == "closed" or self.seq >= 64:
            raise PermissionError("Closed")
        self.seq += 1
        line = fold(text)
        def has(pattern):
            return re.search(r"\b(?:" + pattern + r")\b", line) is not None

        def say(slide, answer=None, stage="explain"):
            self.stage, self.slide = stage, slide
            return answer or SLIDES[slide-1]

        def close(outcome, answer):
            self.outcome = outcome
            return say(9, answer, "closed")

        yes = line in ("sim", "sim pode", "pode sim", "concordo", "eu concordo", "autorizo",
                       "sim eu autorizo", "sim eu concordo", "pode continuar", "pode explicar", "sim claro")
        if (has("pare|parar|encerre|encerrar|desligue|cancela|revogo|nao autorizo|nao concordo|nao quero continuar|nao grave|nao analise|chega")
                or (self.stage == "consent" and has("nao|talvez|depois"))):
            return close("stop", "Tudo bem. Vou encerrar por aqui.")
        if self.stage == "consent":
            return say(2, stage="discovery") if yes and delivered else say(1, stage="consent")
        if has("nao tenho interesse|sem interesse|nao quero|agora nao|prefiro nao|nao me ligue") or line == "nao":
            return close("declined", "Tudo bem. Respeito sua decisão. Obrigada pela conversa.")
        if self.stage == "handoff" and line in ("sim", "sim quero", "quero essa revisao", "sim eu concordo", "quero falar com o agente"):
            if not delivered:
                return say(9,stage="handoff")
            return close("review", "Entendi. Você quer uma revisão com um agente licenciado. A equipe ainda precisa confirmar o próximo passo.")
        if self.stage == "handoff" and yes:
            return say(9,stage="handoff")
        if has("minhas tarefas|senha|documentos|cpf|social security|saude|diagnostico|doenca|banco|medicamento"):
            return say(9, "Não preciso de dados privados aqui. Quer falar com um agente licenciado?", "handoff")
        if has("contratar|comprar|cotacao|proposta|fechar|falar com|humano|agente|qual o melhor|melhor pra mim|recomenda"):
            return say(9, stage="handoff")
        if has("caro|preco|orcamento|quanto custa|nao cabe|mensalidade|nao posso pagar"):
            self.objection = "price"
            return say(6, "Entendo. O que preocupa mais, o custo de hoje ou manter os pagamentos no futuro?", "check")
        if has("ja tenho|outra apolice|empresa"):
            self.objection = "coverage"
            return say(2, "Essa proteção acompanha você se mudar de emprego? Vale revisar a cobertura atual antes de decidir.", "discovery")
        if has("pensar|depois|sem tempo|amanha|conversar com"):
            self.objection = "time"
            return say(8, "Claro, sem pressa. Que informação ajudaria na sua decisão?", "check")
        if has("garantid[oa]s?|riscos?|perder|rendimento|retorno|juros|taxas?|custos?|saldo"):
            self.objection = "risk"
            return say(6)
        if has("repete|repetir|nao entendi|mais devagar"):
            return say(self.slide, stage=self.stage)
        if has("comparar|compare|diferenca|dois|ambos"):
            return say(7)
        if has("renovar|renovacao|conversao|acaba|termina"):
            return say(4)
        if has("iul|i u l|ai u el|indexado|permanente|universal|aiu el"):
            return say(5)
        if has("term|termo|temporario|prazo|term life|termo life|[0-9]+ anos"):
            return say(3)
        if self.stage == "discovery" and has("filh[oa]s?|familia|renda|espos[oa]|casa|divida|hipoteca"):
            return say(2, "Se faltasse essa renda, quais despesas continuariam e por quantos anos?", "check")
        if has("proxim[oa]|avancar|continuar|seguir") or yes:
            slide = min(9, self.slide+1)
            return say(slide, stage={8:"check", 9:"handoff"}.get(slide, "explain"))
        return say(8, "Não quero presumir. Quer entender o Term Life, o IUL ou falar com um agente?", "check")


class Mary(Coach):
    allow_tasks = False
    photo = PHOTO
    greeting = HELLO
    delivered = False

    def __init__(self, *args):
        super().__init__(*args)
        self.flow = Conversation()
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
        self.pending = self.flow.turn(text, delivered=self.delivered)
        self.delivered = False
        return self.pending

    async def claim_speech(self, answer):
        expected, self.pending = self.pending, None
        if not expected or expected != answer:
            raise PermissionError("Stale reply")
        return answer
