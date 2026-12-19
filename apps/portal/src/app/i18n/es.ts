// Textos en español (América Latina) del sitio público. El portugués queda
// junto a cada componente. Un export por componente limita lo que cada pieza carga.
import type { AgendaCopy } from "../contato/agenda";
import type { FormCopy } from "../contato/form";
import type { PricingCopy } from "../brasil";
import type { RolesCopy } from "../cargos";
import type { ExamplesCopy } from "../exemplos";
import type { FlowCopy } from "../fluxo";
import type { LandingCopy, PricingPageCopy } from "../landing-intl";
import type { RequestCopy } from "../precos/implantacao";
import type { MeetingCopy } from "../reuniao";

export const meeting: MeetingCopy = {
  steps: ["Objeción", "Pregunta", "Propuesta"],
  dialogue: [
    ["Lia", "Soy Lia, asistente virtual. ¿Qué te pareció?"],
    ["Cliente", "Está caro. La otra empresa cobra menos."],
    ["Lia", "¿Y la capacitación del equipo está incluida?"],
    ["Cliente", "Ah, allá se cobra aparte."],
    ["Lia", "Aquí ya está incluida. ¿Empezamos con el equipo?"],
    ["Cliente", "Puedes enviarme la propuesta."],
  ],
  heading: "Ejemplo de venta",
  video: "Reunión simulada de Lia con un cliente ficticio",
  watch: "Ver la reunión",
  failed: ["El video no cargó. Lee la conversación abajo o ", "inténtalo de nuevo", "."],
  foot: "Simulación grabada con IA · Personajes ficticios",
  read: "Leer la conversación",
  chapters: "Ir a una parte de la reunión",
  live: "Quiero conversar con Lia",
  captions: { lang: "es", label: "Español", src: "/assets/digital-human/reuniao.es.vtt", note: "Audio en portugués, subtítulos en español" },
};

export const flow: FlowCopy = {
  kicker: "Cómo funciona · Ejemplo de conversación",
  title: ["Antes del descuento, ", "una pregunta."],
  lead: "Lia entiende la comparación, explica la diferencia y pide una decisión.",
  turns: [
    ["Cliente", "Recibí una propuesta más barata."],
    ["Agente de IA", "En esa propuesta, ¿quién instala el sistema y capacita a tu equipo?"],
    ["Lia · IA", "Aquí la instalación y la capacitación ya están incluidas. ¿Empezamos con este plan?"],
  ],
};

export const examples: ExamplesCopy = {
  choose: "Elige un sector",
  customer: "Cliente",
  agent: "Agente de IA",
  list: [
    {
      sector: "Energía solar",
      question: "¿Cuánto voy a ahorrar al mes?",
      answer: "La estimación depende de tu consumo y del espacio disponible para los paneles. ¿Quieres que te explique cómo hace ese cálculo el equipo?",
    },
    {
      sector: "Seguros",
      question: "¿Puedo contratar el seguro ahora?",
      answer: "Puedo explicarte las coberturas. Para cotizar y contratar necesitas hablar con un profesional con licencia. ¿Quieres conversar con uno de ellos?",
    },
    {
      sector: "Software",
      question: "¿Puedo traer los contactos de mi CRM?",
      answer: "¿Qué CRM usas hoy? Con esa información, nuestro equipo puede verificar qué datos se pueden importar antes de preparar la propuesta.",
    },
  ],
};

export const pricing: PricingCopy = {
  kicker: { br: "Piloto Brasil · Precios en reales", latam: "Piloto · Precios en dólares para América Latina", us: "Piloto · Precios en dólares" },
  heading: "¿Cuántas conversaciones quieres probar?",
  intro: ["Empieza con una agente, un producto y una conversación a la vez. La implementación de ", "{setup}, una sola vez", ", incluye guion, respuestas aprobadas y un ensayo con tu equipo."],
  names: { Essencial: "Esencial", Comercial: "Comercial", Equipe: "Equipo" },
  purposes: { Essencial: "Primeras conversaciones", Comercial: "Demostraciones semanales", Equipe: "Atención frecuente" },
  yours: "Tu escenario",
  initial: "Ejemplo inicial",
  perMonth: "/ mes",
  calls: "{calls} conversaciones al mes",
  upTo: "de hasta {minutes} minutos cada una",
  firstMonth: "Primer mes con implementación",
  ask: "Pedir propuesta {plan}",
  legal: "Valores de referencia para piloto por propuesta, sujetos a validación técnica y a la disponibilidad de video. El plan Esencial puede mostrar la marca del proveedor. Las integraciones, las reuniones más largas y el volumen adicional tienen presupuesto propio. Sin cobro automático en el piloto.",
  region: {
    br: "Precios en reales para empresas en Brasil.",
    latam: "Precios en dólares estadounidenses para América Latina. No incluyen impuestos locales.",
    us: "Precios en dólares estadounidenses. No incluyen impuestos.",
  },
  dedicated: {
    name: "Operación dedicada",
    tag: "Después del piloto",
    purpose: "Para quien ya validó a la agente y quiere atención todos los días, con la identidad de la empresa.",
    minutes: "{minutes} minutos al mes",
    meeting: "Reuniones de hasta {minutes} minutos",
    identity: "Avatar y voz propios, con autorización de imagen y voz",
    extra: "Minuto adicional por {price}",
    setup: "Implementación única de {price}",
    cta: "Quiero la Operación dedicada",
  },
  calc: {
    kicker: "Simulador",
    title: "¿Cuántas ventas cubren el plan?",
    calls: "Conversaciones al mes",
    over: "Más de 70",
    length: "Duración por conversación",
    lengths: ["Hasta 5 minutos", "Hasta 7 minutos", "Más de 7 minutos"],
    margin: "Margen por venta ({currency})",
    note: "Usa lo que queda de cada venta después de los costos variables. Los números de la simulación se quedan en este navegador.",
    fit: "Plan más pequeño que alcanza · {plan}",
    monthly: "{price} al mes",
    cover: ["Para cubrir la mensualidad necesitas ", " al mes."],
    first: ["Primer mes con implementación de {setup}. Para cubrir {total}, cuenta con ", "."],
    invalid: { BRL: "Ingresa el margen en reales enteros, mayor que cero.", USD: "Ingresa el margen en dólares enteros, mayor que cero." },
    balance: "Es un cálculo de punto de equilibrio. No hay garantía de ventas.",
    sale: "{count} venta adicional",
    sales: "{count} ventas adicionales",
    custom: "Proyecto a medida",
    sizing: "Lo dimensionamos juntos.",
    beyond: "El volumen o la duración supera el piloto estándar. La Operación dedicada cubre hasta {minutes} minutos al mes. Para otros escenarios, el equipo evalúa tu operación antes de estimar un precio.",
    ask: "Quiero una propuesta para este escenario →",
  },
};

export const request: RequestCopy = {
  pilot: { br: "Piloto Brasil · {plan}", latam: "Piloto · {plan}", us: "Piloto · {plan}" },
  advance: "¿Cómo quieres avanzar?",
  choose: "Recibe la propuesta por correo o elige un horario libre para conversar con un especialista.",
  noMeeting: "Sin reunión obligatoria. Pedir la propuesta no genera suscripción ni cobro.",
  specialist: "Especialista de Axtro",
  when: "¿Cuándo podemos llamarte?",
  help: "En 30 minutos, un especialista de Axtro te ayuda a elegir el plan y te muestra cómo Lia puede responder a las objeciones de tus clientes.",
  slot: "Los horarios están en hora de Brasilia y tu hora local aparece al elegir uno. Llamamos al número que indiques, sin compromiso de compra.",
  mail: "Abrir el pedido en el correo",
};

export const form: FormCopy = {
  when: "{date} a las {time} (Brasilia)",
  local: "{time} en tu horario",
  booked: "Conversación agendada para el {when}.",
  call: "Un especialista de Axtro llamará al teléfono que indicaste. Reserva 30 minutos.",
  calendar: "Agregar al calendario",
  invite: { summary: "Conversación con un especialista de Axtro", description: "El equipo de Closer llamará al teléfono que indicaste." },
  change: ["Para reprogramar o cancelar, escribe a ", "."],
  uncertain: ["El equipo recibió el pedido, pero no pudimos verificar la reserva. Consulta a ", " antes de intentarlo de nuevo."],
  sent: "Pedido enviado.",
  reply: "El equipo de Axtro podrá responder al correo que indicaste.",
  label: "Contacto con Axtro",
  legend: "¿Qué buscas?",
  specialist: "Con especialista",
  proposal: "Propuesta",
  info: "Información",
  selection: "Llamada de 30 min · {when}",
  taken: "Ese horario acaba de reservarse. Elige otro.",
  name: "Tu nombre",
  email: "Correo de contacto",
  phone: { br: "Teléfono con código de área", latam: "Teléfono con código de país", us: "Teléfono con código de área" },
  phoneHint: {
    br: "Ingresa el código de área y el número. Para otros países, empieza con + y el código del país.",
    latam: "Empieza con + y el código de tu país. Ejemplo: +52 55 1234 5678.",
    us: "Ingresa el código de área y el número. Para otros países, empieza con + y el código del país.",
  },
  company: "Empresa",
  consent: ["Autorizo a Axtro a responder este pedido ", "por correo o teléfono", "por correo", ". "],
  privacy: "Privacidad (en portugués)",
  sending: "Enviando…",
  confirm: "Confirmar la cita",
  askProposal: "Pedir propuesta",
  askInfo: "Pedir información",
  invalid: "Revisa tus datos de contacto y confirma la autorización.",
  date: "Elige un día de lunes a viernes en los próximos 60 días, a partir de mañana, y un horario.",
  unavailable: ["No pudimos confirmar el envío. Si lo necesitas, escribe a ", "."],
};

export const agenda: AgendaCopy = {
  group: "Elige la fecha de la llamada",
  previous: "Mes anterior",
  next: "Mes siguiente",
  week: ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"],
  pick: "Elige un día hábil. Horarios de Brasilia.",
  loading: "Consultando horarios…",
  failed: "No pudimos consultar la agenda.",
  free: "Horarios libres el {date} · Hora de Brasilia",
  full: "Día completo. Elige otra fecha.",
  retry: "Consultar de nuevo",
  times: "Horarios libres",
};

export const roles: RolesCopy = {
  kicker: "Puestos · Una empleada de IA en video",
  title: ["Closer hoy. ", "Todo el equipo después."],
  lead: "La agente que cierra ventas puede asumir otros puestos de atención en video. Empiezas con uno, mides el resultado y amplías.",
  ready: "Listo para piloto",
  project: "Por proyecto",
  groups: [
    {
      name: "Ingresos",
      roles: [
        { title: "Closer", ready: true, text: "Entra a la reunión, presenta la oferta, responde a las objeciones con contenido aprobado y pide la decisión." },
        { title: "SDR de entrada", ready: true, text: "Atiende a quien llega por el sitio o por el anuncio, califica con preguntas y deriva al vendedor correcto." },
        { title: "Demostradora de producto", ready: false, text: "Muestra el producto al ritmo del cliente, a cualquier hora, y registra las dudas que quedaron." },
        { title: "Recuperación de ventas", ready: false, text: "Retoma propuestas detenidas y reuniones perdidas por el enlace que envía tu equipo." },
        { title: "Renovación y expansión", ready: false, text: "Conversa con los clientes antes del vencimiento y presenta el siguiente plan." },
      ],
    },
    {
      name: "Clientes",
      roles: [
        { title: "Onboarding", ready: false, text: "Guía al cliente nuevo en los primeros pasos y confirma lo acordado en la venta." },
        { title: "Éxito del cliente", ready: false, text: "Hace las conversaciones de seguimiento y registra las señales de riesgo para que tu equipo actúe." },
        { title: "Soporte de primer nivel", ready: false, text: "Responde las dudas frecuentes en video y pasa el caso a una persona cuando hace falta." },
        { title: "Cobranza amigable", ready: false, text: "Recuerda el vencimiento, explica las opciones disponibles y registra lo acordado." },
      ],
    },
    {
      name: "Operación y personas",
      roles: [
        { title: "Recepción y agenda", ready: false, text: "Recibe, entiende el motivo del contacto, agenda y confirma horarios." },
        { title: "Filtro de candidatos", ready: false, text: "Hace la primera conversación con el mismo guion para todos y entrega un resumen al reclutador." },
        { title: "Entrenadora de ventas", ready: false, text: "Tu equipo ensaya objeciones contra la IA antes de hablar con el cliente." },
      ],
    },
  ],
  legend: "Listo para piloto sale al aire con la implementación estándar. Por proyecto usa el mismo sistema, con alcance, plazo y presupuesto propios.",
  note: "En sectores regulados, como seguros, crédito, salud y legal, la agente explica, recoge información y agenda. Un profesional habilitado concluye. En cualquier puesto se identifica como IA y sigue solo el contenido aprobado por tu equipo.",
  cta: "Quiero un puesto para mi empresa",
};

export const landing: LandingCopy = {
  meta: {
    title: "Closer de IA en video para ventas | Axtro Closer AI Human",
    description: "“Está caro.” ¿Y ahora? Una agente de IA conversa en video con tu cliente, responde la objeción y pide la decisión. Desde US$ 79/mes + US$ 199 de implementación.",
    keywords: ["closer de IA", "closer de IA en video", "vendedor de IA", "SDR de IA", "agente de IA en video", "avatar de IA para ventas", "empleada de IA", "asistente virtual en video", "IA para cierre de ventas", "humano digital para empresas", "onboarding con IA", "éxito del cliente con IA"],
    film: {
      name: "Una objeción de precio respondida por una closer de IA en video",
      description: "Simulación de 18 segundos grabada con IA y personajes ficticios. El cliente dice que está caro, y la agente Lia hace la pregunta que lo lleva a pedir la propuesta. Audio en portugués con subtítulos en español.",
    },
    tagline: "Closer de IA en video",
    site: "Axtro Closer AI Human: closer de IA en video con contexto autorizado y operación trazable.",
    software: "Closer de IA en video con identificación de la IA, fuentes autorizadas y supervisión del equipo.",
    organization: "Empresa responsable de Axtro Closer AI Human y de Axtro Digital Human OS.",
    features: ["Experiencia de video configurable", "Contexto y fuentes autorizados", "Identificación de la inteligencia artificial", "Registro operativo por conversación", "Continuidad con el equipo"],
    og: { kicker: "CLOSER DE IA EN VIDEO", quote: "“Está caro.”", question: "¿Y ahora?", line: "La agente de IA que responde la objeción y pide la decisión.", cta: "Míralo en 18 segundos", note: "Simulación grabada con IA" },
  },
  nav: {
    home: "Axtro Closer AI Human, inicio",
    label: "Navegación de la página inicial",
    how: "Cómo funciona",
    roles: "Roles",
    examples: "Ejemplos",
    pricing: "Precios",
    calculator: "Simular",
    faq: "FAQ",
    account: "Acciones de cuenta",
    signIn: "Ingresar",
    book: "Agendar",
  },
  hero: {
    eyebrow: "Closer de IA en video",
    quote: "“Está caro.”",
    question: "¿Y ahora?",
    lead: "El cliente encontró otra oferta más barata. En 18 segundos, mira la pregunta que hace Lia para que él pida la propuesta.",
    book: "Agendar con especialista",
    plans: "Ver planes",
    anchor: ["Piloto desde ", "{from}/mes", " + {setup} de implementación única."],
    proof: ["IA siempre identificada", "Propuesta sin reunión"],
  },
  lia: {
    kicker: "Lia · Inteligencia artificial",
    title: "Ahora la objeción es tuya.",
    objections: "“Tengo que hablarlo con mi socio.” “Ya tengo un equipo comercial.” Trae la duda que más escuchas en tus ventas y mira cómo responde Lia.",
    plan: "Para elegir un plan, cuéntale cuántas conversaciones esperas al mes y cuánto dura cada una.",
    compare: "Comparar planes",
    alt: "Lia, closer de IA de Axtro",
  },
  examples: {
    kicker: "Ejemplos por sector",
    title: "¿Y si fuera tu cliente?",
    lead: "Elige un sector. Mira qué puede explicar la agente y cuándo necesita traer a un especialista a la conversación.",
    link: "Ver planes para mi empresa",
  },
  setup: {
    kicker: "Qué incluye la implementación",
    title: "Tu mejor vendedor ya sabe qué decir.",
    lead: "Trae una oferta y las dudas que esa persona escucha cada semana. Juntos convertimos ese repertorio en el primer guion de la agente.",
    steps: [
      ["Tú apruebas las respuestas.", "Eliges qué puede explicar la IA y de qué materiales puede tomar información."],
      ["Tu equipo ensaya.", "Prueba las preguntas difíciles y decide cuándo debe asumir una persona."],
      ["El cliente elige continuar.", "La agente se identifica como IA y el cliente puede detener la conversación."],
    ],
  },
  faq: {
    kicker: "Respuestas directas",
    title: "Lo que necesitas saber antes de empezar",
    lead: "Entiende el papel de la IA, los límites de la atención y lo que queda bajo responsabilidad de tu equipo.",
    items: [
      { question: "¿Qué es Axtro Closer AI Human?", answer: "Es una plataforma para crear agentes de IA que presentan productos y responden dudas en video. Cada empresa elige las fuentes de información y define los límites de la conversación." },
      { question: "¿Qué es un closer de IA en video?", answer: "Es una agente de inteligencia artificial con rostro y voz que conversa por video con el cliente, responde objeciones con el contenido aprobado por la empresa y pide la decisión. Se identifica como IA desde el inicio y pasa la conversación a un vendedor cuando el guion lo exige." },
      { question: "¿Cuánto cuesta un closer de IA en video?", answer: "El piloto cuesta desde {essential} al mes, con una implementación única de {setup}. El plan Comercial cuesta {commercial} y el plan Equipo cuesta {team} al mes. La Operación dedicada, con avatar y voz propios, cuesta {dedicated} al mes. Son valores de referencia para propuesta, sin impuestos." },
      { question: "¿Cuál es la diferencia entre un closer de IA en video y un chatbot?", answer: "El chatbot responde por texto. El closer de IA en video conversa por voz y video en tiempo real, sigue el guion de venta aprobado por la empresa, trabaja la objeción y pide la decisión. Con el Closer, el cliente siempre sabe que habla con una IA." },
      { question: "¿Estoy hablando en vivo con Lia?", answer: "Cuando el botón “Conversar con Lia” esté disponible, haz clic y habla en tu idioma. Puedes cambiar de idioma durante la conversación y Lia te sigue sin reiniciar. La conversación dura hasta dos minutos. Lia usa tu micrófono, sin cámara. El video de 18 segundos al inicio de la página es una escena ficticia grabada con IA, con audio en portugués y subtítulos en español." },
      { question: "¿El closer de IA cierra ventas solo?", answer: "Lia entiende el volumen y la duración de tus conversaciones, recomienda el plan más pequeño que alcanza para tu operación y pregunta si quieres avanzar. Puedes pedir una propuesta directamente o conversar con un especialista. La contratación depende de tu aprobación." },
      { question: "¿Cómo mantiene la empresa el control de la conversación?", answer: "Tu equipo elige los materiales, los permisos y las acciones que requieren aprobación. Después de la conversación puede revisar lo registrado con el consentimiento del cliente." },
      { question: "¿Qué hace Axtro en la implementación?", answer: "Preparamos el guion con tu equipo, organizamos las respuestas aprobadas y ensayamos cuándo debe asumir un vendedor. En el piloto, la implementación de un producto cuesta {setup} una sola vez, además de la mensualidad del plan elegido." },
      { question: "¿Qué otros puestos puede asumir la agente?", answer: "Closer y SDR de entrada están listos para piloto. Onboarding, éxito del cliente, soporte de primer nivel, agenda, filtro de candidatos y entrenamiento de ventas usan el mismo sistema y se definen por proyecto. En sectores regulados, un profesional habilitado concluye la atención." },
      { question: "¿En qué idiomas funciona?", answer: "El sitio y el equipo comercial atienden en español, inglés y portugués. Lia sigue el idioma que hablas durante la conversación. Los idiomas de tu propia agente se definen en la propuesta." },
      { question: "¿Por qué cambian los precios según el país?", answer: "Los precios siguen el mercado de la empresa que contrata: reales en Brasil y dólares estadounidenses en los demás países, con una tabla propia para América Latina. Las franquicias de los planes son las mismas en todos los mercados." },
      { question: "¿Puedo integrar el Closer con mi CRM?", answer: "Evaluamos el sistema que usas, qué datos se pueden enviar y qué acciones necesitan aprobación. La propuesta detalla qué es viable y cuánto cuesta la integración." },
      { question: "¿Cómo funciona la activación del video?", answer: "La disponibilidad de video depende de la activación de la cuenta. La demostración en vivo de Lia depende de los cupos disponibles. El equipo de Axtro valida la configuración de video para cada proyecto." },
      { question: "¿Cómo funciona la demostración?", demo: true, answer: "Exploras una simulación aislada con datos ficticios, sin abrir cuenta, pagar ni iniciar una videollamada. El progreso queda temporalmente en este navegador. La interfaz de la demostración está en portugués." },
    ],
  },
  closing: {
    mark: "Próxima conversación",
    title: "¿Qué pregunta escucha tu equipo todos los días?",
    lead: "Elige el volumen de conversaciones y pide una propuesta para poner a Lia en tu operación.",
    cta: "Elegir mi plan",
    demo: ["¿Prefieres explorar el portal por tu cuenta? Usa la simulación con datos ficticios y sin efectos reales. Su interfaz está en portugués.", "Explorar la demostración", "Sin registro, tarjeta ni videollamada."],
    account: ["¿Prefieres configurar tu agente por tu cuenta? El portal ofrece suscripciones de autoservicio en dólares, separadas del piloto. Su interfaz está en portugués y el video depende de la activación.", "Crear mi cuenta", "Sin tarjeta para explorar la plataforma. Eliges el plan después."],
  },
  footer: { pricing: "Planes y precios", terms: "Términos de uso (portugués)", privacy: "Privacidad (portugués)" },
};

export const pricingPage: PricingPageCopy = {
  title: "Precios del closer de IA en video | Axtro Closer AI Human",
  description: "Planes del closer de IA en video desde US$ 79 al mes más US$ 199 de implementación única. Calcula cuántas ventas cubren el plan y agenda una llamada.",
  keywords: ["precio closer de IA", "cuánto cuesta un closer de IA", "planes de agente de IA en video", "vendedor de IA precio", "SDR de IA precio"],
  service: { name: "Axtro Closer AI Human, planes del closer de IA en video", description: "Agente de IA en video para conversaciones comerciales, con un cupo mensual de conversaciones, implementación asistida e identificación de la IA." },
  crumbs: { home: "Inicio", pricing: "Precios" },
  nav: "Navegación de planes",
  kicker: { br: "Piloto Brasil · Planes y precios", latam: "Piloto · Planes y precios para América Latina", us: "Piloto · Planes y precios" },
  heading: "¿Cuántas ventas cubren tu piloto?",
  lead: ["Mira el costo del primer mes, ", "calcula con tu margen", " y ", "agenda una llamada", " para probar a la agente con un especialista."],
  contact: ["¿Necesitas otro volumen o un contrato anual?", "Habla con el equipo"],
};
