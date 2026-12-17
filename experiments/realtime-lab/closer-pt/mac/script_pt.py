"""Curated sales rehearsal. All phrases are fictional and carry no authority."""
import re
import unicodedata

LINES = {
    "hello": "Oi! Sou a Lia, assistente virtual da Axtro. Você quer mostrar seu produto para mais pessoas ou tirar dúvidas antes da reunião?",
    "offer": "Eu apresento seu produto em vídeo e respondo com as informações que você aprova. Que dúvida o cliente sempre traz antes de comprar?",
    "price": "O piloto começa em trezentos e noventa e sete reais por mês, mais novecentos e noventa de implantação. Quantas conversas você gostaria de testar?",
    "cost": "Entendo. Vamos começar com uma única oferta e medir quantas conversas viram reuniões. Quanto uma nova venda deixa para a sua empresa?",
    "crm": "Qual sistema sua equipe usa? A gente precisa conferir a integração e combinar quais dados podem ser enviados.",
    "human": "Claro. Podemos parar por aqui. Para falar com a equipe da Axtro, use o pedido de demonstração no site.",
    "test": "Podemos ensaiar uma conversa em português, com um produto fictício. Experimente me interromper ou perguntar sobre o preço.",
    "team": "Se você já tem vendedores, vale descobrir onde eles perdem tempo. Que explicação a sua equipe repete todo dia?",
    "setup": "A implantação custa novecentos e noventa reais, uma vez. Preparamos o roteiro de um produto e ensaiamos com sua equipe. Por qual produto você começaria?",
    "volume": "No plano Comercial, são trinta e cinco conversas de até sete minutos, por oitocentos e noventa e sete reais por mês, mais a implantação. Esse tempo seria suficiente?",
    "time": "O piloto é para uma primeira conversa de cinco ou sete minutos. Se a negociação demora mais, em qual ponto seu vendedor poderia assumir?",
    "privacy": "Vamos usar um exemplo fictício, sem dados de clientes. No atendimento, a pessoa precisa saber que está falando com uma inteligência artificial.",
    "return": "Se sobram quinhentos reais por venda, uma venda extra cobre a mensalidade de entrada. Para cobrir também a implantação no primeiro mês, seriam três. Qual é a sua margem?",
    "unknown": "Essa informação eu ainda não tenho. Quer falar sobre preços, integração ou como testar?",
    "stop": "Combinado. Vou encerrar a simulação agora.",
}


def classify(text):
    words = set(re.findall("[a-z]+", unicodedata.normalize("NFD", text.casefold())
                          .encode("ascii", "ignore").decode()))
    if words.intersection("parar pare encerre encerrar sair desligar tchau cancelar".split()):
        return "stop"
    if "se paga" in text.casefold():
        return "return"
    for topic, triggers in (
        ("human", "humano humana atendente consultor especialista"),
        ("return", "retorno margem roi lucro lucratividade"),
        ("setup", "implantacao setup configuracao instalacao"),
        ("privacy", "privacidade lgpd consentimento gravacao dados"),
        ("volume", "volume comercial"),
        ("time", "duracao minutos demoram demoradas"),
        ("team", "vendedores sdr contratar substituir"),
        ("human", "pessoa vendedor equipe"),
        ("cost", "caro cara demais elevado inviavel barato desconto concorrente"),
        ("crm", "crm integrar integracao integra sistema contatos hubspot salesforce"),
        ("price", "custo preco custa custaria mensalidade quanto valor pagar plano planos"),
        ("test", "teste testar agendar agenda reuniao demonstracao simular"),
        ("offer", "como funciona faz produto explica apresentar duvidas vendas vender"),
    ):
        if words.intersection(triggers.split()):
            return topic
    return "unknown"


def response(generation, topic):
    if type(generation) is not int or not 1 <= generation <= 1000 or topic not in LINES:
        raise ValueError("invalid control")
    return {"generation": generation, "topic": topic}
