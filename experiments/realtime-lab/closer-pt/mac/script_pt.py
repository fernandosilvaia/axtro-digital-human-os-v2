"""Curated sales rehearsal. All phrases are fictional and carry no authority."""
import re
import unicodedata

LINES = {
    "hello": "Oi! Sou a Lia, assistente virtual da Axtro. Você quer mostrar seu produto para mais pessoas ou tirar dúvidas antes da reunião?",
    "offer": "Eu apresento seu produto em vídeo e respondo com as informações que você aprova. Que dúvida o cliente sempre traz antes de comprar?",
    "price": "O valor depende do volume de conversas e do trabalho de configuração. Quantas apresentações sua equipe faz por mês?",
    "cost": "Entendo. Vamos começar com uma única oferta e medir quantas conversas viram reuniões. Quanto uma nova venda deixa para a sua empresa?",
    "crm": "Qual sistema sua equipe usa? A gente precisa conferir a integração e combinar quais dados podem ser enviados.",
    "human": "Claro. Podemos parar por aqui. Para falar com a equipe da Axtro, use o pedido de demonstração no site.",
    "test": "Podemos ensaiar uma conversa em português, com um produto fictício. Experimente me interromper ou perguntar sobre o preço.",
    "unknown": "Essa informação eu ainda não tenho. Quer falar sobre preços, integração ou como testar?",
    "stop": "Combinado. Vou encerrar a simulação agora.",
}


def classify(text):
    words = set(re.findall("[a-z]+", unicodedata.normalize("NFD", text.casefold())
                          .encode("ascii", "ignore").decode()))
    for topic, triggers in (
        ("stop", "parar pare encerre encerrar sair desligar tchau cancelar"),
        ("human", "pessoa humano atendente vendedor consultor especialista equipe"),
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
