// English copy for the public site. Portuguese stays next to each component.
// One named export per component keeps client bundles limited to what they use.
import type { AgendaCopy } from "../contato/agenda";
import type { FormCopy } from "../contato/form";
import type { PricingCopy } from "../brasil";
import type { RolesCopy } from "../cargos";
import type { ExamplesCopy } from "../exemplos";
import type { FlowCopy } from "../fluxo";
import type { LegalCopy } from "../legal-intl";
import type { LandingCopy, PricingPageCopy } from "../landing-intl";
import type { RequestCopy } from "../precos/implantacao";
import type { MeetingCopy } from "../reuniao";

export const meeting: MeetingCopy = {
  steps: ["Objection", "Question", "Proposal"],
  dialogue: [
    ["Lia", "I'm Lia, a virtual assistant. What did you think?"],
    ["Customer", "Too expensive. The other company charges less."],
    ["Lia", "And team training, is it included?"],
    ["Customer", "Oh, over there it's charged separately."],
    ["Lia", "Here it's already included. Shall we start with your team?"],
    ["Customer", "Go ahead and send the proposal."],
  ],
  heading: "Sales example",
  video: "Simulated meeting between Lia and a fictional customer",
  watch: "Watch the meeting",
  failed: ["The video did not load. Read the conversation below or ", "try again", "."],
  foot: "Simulation recorded with AI · Fictional characters",
  read: "Read the conversation",
  chapters: "Jump to a part of the meeting",
  live: "I want to talk to Lia",
  captions: { lang: "en", label: "English", src: "/assets/digital-human/reuniao.en.vtt", note: "Audio in Portuguese, captions in English" },
};

export const flow: FlowCopy = {
  kicker: "How it works · Sample conversation",
  title: ["Before the discount, ", "one question."],
  lead: "Lia understands the comparison, explains the difference and asks for a decision.",
  turns: [
    ["Customer", "I got a cheaper proposal."],
    ["AI agent", "In that proposal, who installs the system and trains your team?"],
    ["Lia · AI", "Here, installation and training are already included. Shall we start with this plan?"],
  ],
};

export const examples: ExamplesCopy = {
  choose: "Choose an industry",
  customer: "Customer",
  agent: "AI agent",
  list: [
    {
      sector: "Solar energy",
      question: "How much will I save per month?",
      answer: "The estimate depends on your usage and the space available for the panels. Would you like me to explain how the team runs that calculation?",
    },
    {
      sector: "Insurance",
      question: "Can I buy the policy right now?",
      answer: "I can explain the coverage. To get a quote and buy, you need to speak with a licensed professional. Would you like to talk to one of them?",
    },
    {
      sector: "Software",
      question: "Can I bring over the contacts from my CRM?",
      answer: "Which CRM do you use today? With that information, our team can check which data can be imported before preparing the proposal.",
    },
  ],
};

export const pricing: PricingCopy = {
  kicker: { br: "Brazil pilot · Prices in reais", latam: "Pilot · Latin America prices in US dollars", us: "Pilot · Prices in US dollars" },
  heading: "How many conversations do you want to test?",
  intro: ["Start with one agent, one product and one conversation at a time. The setup fee of ", "{setup}, paid once", ", covers the script, approved answers and a rehearsal with your team."],
  names: { Essencial: "Essential", Comercial: "Commercial", Equipe: "Team" },
  purposes: { Essencial: "First conversations", Comercial: "Weekly demos", Equipe: "Frequent customer contact" },
  yours: "Your scenario",
  initial: "Starting example",
  perMonth: "/ month",
  calls: "{calls} conversations per month",
  upTo: "of up to {minutes} minutes each",
  firstMonth: "First month with setup",
  ask: "Request {plan} proposal",
  legal: "Reference prices for a pilot by proposal, subject to technical validation and video availability. Essential may show the provider's brand. Integrations, longer meetings and extra volume are quoted separately. No automatic charges during the pilot.",
  region: {
    br: "Prices in Brazilian reais for companies in Brazil.",
    latam: "Prices in US dollars for Latin America. Local taxes are not included.",
    us: "Prices in US dollars. Taxes are not included.",
  },
  dedicated: {
    name: "Dedicated operation",
    tag: "After the pilot",
    purpose: "For teams that have validated the agent and want it working every day, with the company's own identity.",
    minutes: "{minutes} minutes per month",
    meeting: "Meetings of up to {minutes} minutes",
    identity: "Your own avatar and voice, with image and voice authorization",
    extra: "Extra minute at {price}",
    setup: "One-time setup of {price}",
    cta: "I want the Dedicated operation",
  },
  calc: {
    kicker: "Calculator",
    title: "How many sales cover the plan?",
    calls: "Conversations per month",
    over: "More than 70",
    length: "Length of each conversation",
    lengths: ["Up to 5 minutes", "Up to 7 minutes", "More than 7 minutes"],
    margin: "Margin per sale ({currency})",
    note: "Use what is left from each sale after variable costs. The numbers in this calculator stay in this browser.",
    fit: "Smallest plan that fits · {plan}",
    monthly: "{price} per month",
    cover: ["To cover the monthly fee, you need ", " per month."],
    first: ["First month with a setup fee of {setup}. To cover {total}, plan for ", "."],
    invalid: { BRL: "Enter the margin in whole reais, above zero.", USD: "Enter the margin in whole dollars, above zero." },
    balance: "This is a break-even estimate. Sales are not guaranteed.",
    sale: "{count} additional sale",
    sales: "{count} additional sales",
    custom: "Custom project",
    sizing: "Let's size it together.",
    beyond: "The volume or the length goes beyond the standard pilot. The Dedicated operation covers up to {minutes} minutes per month. For other scenarios, the team reviews your operation before estimating a price.",
    ask: "I want a proposal for this scenario →",
  },
};

export const request: RequestCopy = {
  pilot: { br: "Brazil pilot · {plan}", latam: "Pilot · {plan}", us: "Pilot · {plan}" },
  advance: "How would you like to move forward?",
  choose: "Get the proposal by email or pick an open time to talk to a specialist.",
  noMeeting: "No meeting required. Requesting the proposal does not create a subscription or a charge.",
  specialist: "Axtro specialist",
  when: "When can we call you?",
  help: "In 30 minutes, an Axtro specialist helps you choose the plan and shows how Lia can answer your customers' objections.",
  slot: "Times are listed in Brasília time, and your local time appears once you pick a slot. We call the number you provide, with no commitment to buy.",
  mail: "Open the request in your email",
};

export const form: FormCopy = {
  when: "{date} at {time} (Brasília)",
  local: "{time} your time",
  booked: "Call booked for {when}.",
  call: "An Axtro specialist will call the phone number you provided. Set aside 30 minutes.",
  calendar: "Add to calendar",
  invite: { summary: "Call with an Axtro specialist", description: "The Closer team will call the phone number you provided." },
  change: ["To reschedule or cancel, write to ", "."],
  uncertain: ["The team received the request, but we could not verify the booking. Check with ", " before trying again."],
  sent: "Request sent.",
  reply: "The Axtro team may reply to the email address you provided.",
  label: "Contact Axtro",
  legend: "What are you looking for?",
  specialist: "A specialist",
  proposal: "Proposal",
  info: "Information",
  selection: "30 min call · {when}",
  taken: "That time was just booked. Pick another one.",
  name: "Your name",
  email: "Contact email",
  phone: { br: "Phone with area code", latam: "Phone with country code", us: "Phone with area code" },
  phoneHint: {
    br: "Enter the area code and number. For other countries, start with + and the country code.",
    latam: "Start with + and the country code. Example: +52 55 1234 5678.",
    us: "Enter the area code and number. For other countries, start with + and the country code.",
  },
  company: "Company",
  consent: ["I authorize Axtro to reply to this request ", "by email or phone", "by email", ". "],
  privacy: "Privacy",
  sending: "Sending…",
  confirm: "Confirm booking",
  askProposal: "Request proposal",
  askInfo: "Request information",
  invalid: "Review your contact details and check the authorization.",
  date: "Pick a weekday in the next 60 days, starting tomorrow, and a time.",
  unavailable: ["We could not confirm the request was sent. If you need to, write to ", "."],
};

export const agenda: AgendaCopy = {
  group: "Pick the date of the call",
  previous: "Previous month",
  next: "Next month",
  week: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
  pick: "Pick a weekday. Times are in Brasília time.",
  loading: "Checking available times…",
  failed: "We could not check the schedule.",
  free: "Open times on {date} · Brasília time",
  full: "This day is full. Pick another date.",
  retry: "Check again",
  times: "Open times",
};

export const roles: RolesCopy = {
  kicker: "Roles · An AI employee on video",
  title: ["Closer today. ", "The whole team next."],
  lead: "The agent that closes sales can take on other customer-facing roles on video. You start with one, measure the result and expand.",
  ready: "Pilot ready",
  project: "Custom project",
  groups: [
    {
      name: "Revenue",
      roles: [
        { title: "Closer", ready: true, text: "Joins the meeting, presents the offer, answers objections with approved content and asks for the decision." },
        { title: "Inbound SDR", ready: true, text: "Greets people who arrive from the site or an ad, qualifies them with questions and routes them to the right salesperson." },
        { title: "Product demo specialist", ready: false, text: "Shows the product at the customer's pace, at any hour, and records the questions left open." },
        { title: "Deal recovery", ready: false, text: "Picks up stalled proposals and missed meetings through the link your team sends." },
        { title: "Renewal and expansion", ready: false, text: "Talks to customers before renewal and presents the next plan." },
      ],
    },
    {
      name: "Customers",
      roles: [
        { title: "Onboarding", ready: false, text: "Guides new customers through the first steps and confirms what was agreed in the sale." },
        { title: "Customer success", ready: false, text: "Runs the check-in conversations and records risk signals so your team can act." },
        { title: "First-line support", ready: false, text: "Answers frequent questions on video and hands the case to a person when needed." },
        { title: "Friendly collections", ready: false, text: "Reminds customers of the due date, explains the available options and records what was agreed." },
      ],
    },
    {
      name: "Operations and people",
      roles: [
        { title: "Reception and scheduling", ready: false, text: "Welcomes people, understands why they are calling, books and confirms appointments." },
        { title: "Candidate screening", ready: false, text: "Runs the first conversation with the same script for everyone and gives the recruiter a summary." },
        { title: "Sales trainer", ready: false, text: "Your team rehearses objections against the AI before talking to customers." },
      ],
    },
  ],
  legend: "Pilot ready goes live with the standard setup. Custom project uses the same system, with its own scope, timeline and budget.",
  note: "In regulated industries such as insurance, credit, healthcare and legal, the agent explains, collects information and schedules. A licensed professional concludes. In every role, it identifies itself as AI and follows only the content your team approved.",
  cta: "I want a role for my company",
};

export const landing: LandingCopy = {
  meta: {
    title: "AI Video Closer for Sales Calls | Axtro Closer AI Human",
    description: "“Too expensive.” Now what? An AI agent talks to your customer on video, answers the objection and asks for the decision. From $197/month + $990 setup.",
    keywords: ["AI closer", "AI video closer", "AI sales agent", "AI SDR", "AI video agent", "AI avatar for sales", "digital human sales rep", "AI employee for sales", "AI sales closer", "AI onboarding agent", "AI customer success agent", "bilingual AI sales agent"],
    film: {
      name: "A price objection answered by an AI video closer",
      description: "An 18-second simulation recorded with AI and fictional characters. The customer says it is too expensive, and the AI agent Lia asks the question that gets him to request the proposal. Audio in Portuguese with English captions.",
    },
    tagline: "AI video closer",
    site: "Axtro Closer AI Human: an AI video closer with authorized context and a traceable operation.",
    software: "AI video closer with AI disclosure, authorized sources and team supervision.",
    organization: "Company behind Axtro Closer AI Human and Axtro Digital Human OS.",
    features: ["Configurable video experience", "Authorized context and sources", "Artificial intelligence disclosure", "Operational record per conversation", "Handoff to your team"],
    og: { kicker: "AI VIDEO CLOSER", quote: "“Too expensive.”", question: "Now what?", line: "The AI agent that answers the objection and asks for the decision.", cta: "Watch it in 18 seconds", note: "Simulation recorded with AI" },
  },
  nav: {
    home: "Axtro Closer AI Human, home",
    label: "Home page navigation",
    how: "How it works",
    roles: "Roles",
    examples: "Examples",
    pricing: "Pricing",
    calculator: "Calculator",
    faq: "FAQ",
    account: "Account actions",
    signIn: "Sign in",
    book: "Book a call",
  },
  hero: {
    eyebrow: "AI video closer",
    quote: "“Too expensive.”",
    question: "Now what?",
    lead: "The customer found a cheaper offer. In 18 seconds, watch the question Lia asks that gets him to request the proposal.",
    book: "Book a specialist call",
    plans: "See plans",
    anchor: ["Pilot from ", "{from}/month", " + {setup} one-time setup."],
    proof: ["AI always identified", "Proposal without a meeting"],
  },
  lia: {
    kicker: "Lia · Artificial intelligence",
    title: "Now the objection is yours.",
    objections: "“I need to talk to my partner.” “I already have a sales team.” Bring the objection you hear most in your sales and see how Lia answers.",
    plan: "To choose a plan, tell her how many conversations you expect per month and how long each one lasts.",
    compare: "Compare plans",
    alt: "Lia, Axtro's AI closer",
  },
  examples: {
    kicker: "Examples by industry",
    title: "What if it were your customer?",
    lead: "Pick an industry. See what the agent can explain and when it needs to bring a specialist into the conversation.",
    link: "See plans for my company",
  },
  setup: {
    kicker: "What setup includes",
    title: "Your best salesperson already knows what to say.",
    lead: "Bring one offer and the questions that person hears every week. Together we turn that knowledge into the agent's first script.",
    steps: [
      ["You approve the answers.", "You choose what the AI can explain and which materials it can draw from."],
      ["Your team rehearses.", "They test the hard questions and decide when a person should take over."],
      ["The customer chooses to continue.", "The agent identifies itself as AI and the customer can stop the conversation."],
    ],
  },
  faq: {
    kicker: "Straight answers",
    title: "What you need to know before you start",
    lead: "Understand the role of the AI, the limits of the service and what stays under your team's responsibility.",
    items: [
      { question: "What is Axtro Closer AI Human?", answer: "It is a platform for creating AI agents that present products and answer questions on video. Each company chooses the information sources and sets the limits of the conversation." },
      { question: "What is an AI video closer?", answer: "It is an artificial intelligence agent with a face and a voice that talks to the customer on video, answers objections with content approved by the company and asks for the decision. It identifies itself as AI from the start and hands the conversation to a salesperson when the script requires it." },
      { question: "How much does an AI video closer cost?", answer: "The pilot starts at {essential} per month, with a one-time setup of {setup}. The Commercial plan costs {commercial} and the Team plan costs {team} per month. The Dedicated operation, with your own avatar and voice, costs {dedicated} per month. These are reference prices for a proposal, before taxes." },
      { question: "What is the difference between an AI video closer and a chatbot?", answer: "A chatbot answers in text. An AI video closer talks by voice and video in real time, follows the sales script approved by the company, works through the objection and asks for the decision. With the Closer, the customer always knows they are talking to an AI." },
      { question: "Am I talking to Lia live?", answer: "When the “Talk to Lia” button is available, click it and speak in your language. You can switch languages during the conversation and Lia follows without restarting. The conversation lasts up to two minutes. Lia uses your microphone, not your camera. The 18-second video at the top of the page is a fictional scene recorded with AI, with audio in Portuguese and captions in English." },
      { question: "Does the AI closer close sales on its own?", answer: "Lia understands the volume and length of your conversations, recommends the smallest plan that fits your operation and asks whether you want to move forward. You can request a proposal directly or talk to a specialist. Hiring depends on your approval." },
      { question: "How does the company keep control of the conversation?", answer: "Your team chooses the materials, the permissions and the actions that require approval. After the conversation, it can review what was recorded with the customer's consent." },
      { question: "What does Axtro do during setup?", answer: "We prepare the script with your team, organize the approved answers and rehearse when a salesperson should take over. In the pilot, setup for one product costs {setup} once, on top of the monthly fee of the plan you choose." },
      { question: "What other roles can the agent take on?", answer: "Closer and inbound SDR are ready for a pilot. Onboarding, customer success, first-line support, scheduling, candidate screening and sales training use the same system and are scoped as a project. In regulated industries, a licensed professional concludes the service." },
      { question: "Which languages does it work in?", answer: "The site and the sales team work in English, Spanish and Portuguese. Lia follows the language you speak during the conversation. The languages of your own agent are defined in the proposal." },
      { question: "Why do prices change by country?", answer: "Prices follow the market of the company hiring: Brazilian reais in Brazil and US dollars in other countries, with a specific table for Latin America. Plan allowances are the same in every market." },
      { question: "Can I integrate the Closer with my CRM?", answer: "We review the system you use, which data can be sent and which actions need approval. The proposal details what is feasible and how much the integration costs." },
      { question: "How does video activation work?", answer: "Video availability depends on account activation. The live demo with Lia depends on available slots. The Axtro team validates the video configuration for each project." },
      { question: "How does the demo work?", demo: true, answer: "You explore an isolated simulation with fictional data, without opening an account, paying or starting a video call. Progress is kept temporarily in this browser. The demo interface is in Portuguese." },
    ],
  },
  closing: {
    mark: "Next conversation",
    title: "Which question does your team hear every day?",
    lead: "Choose your conversation volume and request a proposal to put Lia to work in your operation.",
    cta: "Choose my plan",
    demo: ["Prefer to explore the portal on your own? Use the simulation with fictional data and no real effects. Its interface is in Portuguese.", "Explore the demo", "No sign-up, card or video call."],
    account: ["Prefer to look around the platform on your own? Creating an account is free. Plans are contracted by proposal, with our team. The portal interface is in Portuguese and video depends on activation.", "Create my account", "No card needed to explore the platform. The site does not charge automatically."],
  },
  footer: { pricing: "Plans and pricing", terms: "Terms of Use", privacy: "Privacy" },
};

export const pricingPage: PricingPageCopy = {
  title: "AI Video Closer Pricing and Plans | Axtro Closer AI Human",
  description: "AI video closer plans from $197 per month plus a one-time $990 setup. Estimate how many sales cover the plan and book a call with a specialist.",
  keywords: ["AI closer pricing", "AI sales agent pricing", "AI video agent plans", "AI SDR cost", "how much does an AI closer cost"],
  service: { name: "Axtro Closer AI Human, AI video closer plans", description: "An AI agent on video for sales conversations, with a monthly allowance of conversations, assisted setup and AI disclosure." },
  crumbs: { home: "Home", pricing: "Pricing" },
  nav: "Plans navigation",
  kicker: { br: "Brazil pilot · Plans and pricing", latam: "Pilot · Plans and pricing for Latin America", us: "Pilot · Plans and pricing" },
  heading: "How many sales cover your pilot?",
  lead: ["See the cost of the first month, ", "run the numbers with your margin", " and ", "book a call", " to test the agent with a specialist."],
  contact: ["Need a different volume or an annual contract?", "Talk to the team"],
};

export const legal: LegalCopy = {
  back: "Back to home",
  reference: "This is a translation. If the versions differ, the Portuguese text prevails.",
  original: "Read the Portuguese version",
  privacyLink: "Privacy Notice",
  terms: {
    title: "Terms of Use",
    description: "Terms of use for {site}.",
    version: "Version 1 · July 31, 2026 · Subject to formal legal review. The reviewed version will replace this one.",
    sections: [
      { heading: "The service.", body: "{site} lets you create and operate digital video employees powered by AI. The evaluation account is free and has protection limits described under Configurações → Plano (Settings → Plan). Production use depends on a commercial agreement." },
      { heading: "Acceptable use.", body: "You may not use the platform to mislead people about the AI nature of the agents (the AI disclosure is inviolable), for illegal content, or to get around the technical limits of the account. You are responsible for the content of the knowledge sources you register and for having the right to use it." },
      { heading: "Availability.", body: "During the evaluation phase the service is provided as is, with no formal SLA: service level agreements are part of the commercial contract." },
      { heading: "Closing your account.", body: "You can close your account at any time by writing to {contact}. Data is handled as described in the {privacy}." },
    ],
  },
  privacy: {
    title: "Privacy Notice",
    description: "How {site} handles personal data.",
    version: "Version 4 · December 19, 2026 · This notice describes what the platform actually does and will go through formal legal review. The reviewed version will replace this one.",
    sections: [
      { heading: "Who we are.", body: "{site} is operated by Axtro AI (contact: {contact}) and lets you create digital video employees for sales conversations." },
      { heading: "What we collect.", body: "Account data (email, password protected by a hash), workspace data you register (company name, agents, knowledge sources), persistent transcripts only when that purpose is specifically consented to, and usage records (AI tokens, video conversations) for metering and plan limits." },
      { heading: "Lia on the home page.", body: "When you choose “Talk to Lia”, you authorize external services to process your voice so you can receive video answers from the AI. We use the microphone only. Speech recognition and automatic language detection process the audio in the United States. We do not enable the camera, emotion analysis, recording or persistent transcription in this experience. These services may keep technical operating logs. Do not share customer or payment data. The Portal limits attempts per network address in memory and stores a random identifier, the time and the version of the acceptance to control use. Click “End” to stop the transmission. The limit is two minutes. You can also request a proposal without taking part in the conversation." },
      { heading: "Language and prices by country.", body: "The public site exists in Portuguese, English and Spanish. To open in the language and the price table of your country, the Portal looks up the country associated with your network address in a local database, without sending the address to third parties and without storing the result. The live conversation with Lia receives only the language and the price table, never your network address. If you choose a language in the switcher, a cookie stores only that choice for 180 days. The contact request records the language and the price table shown, so the team can answer under the conditions you saw." },
      { heading: "Sample video and contact request.", body: "The meeting on the home page is a pre-recorded simulation with fictional characters generated by AI. Watching it does not turn on your camera or microphone. When you request a proposal, information or an appointment, we use your name, your email and the plan you are interested in, if any. For a conversation with the specialist, we ask for a phone number, a date and a time to schedule the call. The Portal's calendar holds only the date, the time, a random identifier and the moments of booking and confirmation. We do not show contacts in the public calendar. For other requests, we ask for the company. The message is sent through the Resend email service to Axtro's sales inbox, where it stays until it is deleted manually. The Portal uses temporary sending limits to prevent abuse. The request does not create an account or subscribe you to campaigns." },
      { heading: "Conversations in the workspace.", body: "The agents always identify themselves as AI. The text conversation works without requiring any optional purpose. In the workspace, the video conversation (voice and image processed in real time to carry out the conversation) currently requires simultaneous consent to all the optional purposes below. It is not possible to start a video conversation consenting to only some of them. Visual or behavioral analysis is declared in that consent and is not used for biometric identification." },
      { heading: "Conversation history.", body: "When you consent to persistent transcription (today, always together with the other optional video purposes), the platform retains the transcript of the interaction for review in the workspace. The text conversation never creates this history. Access to the history follows the workspace permissions." },
      { heading: "Who we share with.", body: "Axtro hires services to host the system, authenticate users, store data and send emails. For AI conversations, external services process the voice, text and video needed to generate the answers and transmit the call. Persistent transcription requires specific consent. External meeting services only receive data when the integration is enabled and the applicable individual consent exists. To find out which companies process your data and for what purpose, write to {mail}. We do not sell personal data." },
      { heading: "Your rights (LGPD, the Brazilian data protection law).", body: "You can request access, correction or deletion of your data (including the conversation history) at any time by writing to {contact}. Knowledge sources can be revoked directly in the portal, with immediate effect (the agents stop citing them right away). Permanent deletion of the data follows the formal request for disposal of the account's data, under Configurações (Settings)." },
      { heading: "Retention.", body: "Account data remains for as long as the account exists. When there is consent for persistent transcription, the history follows the consented purpose (with no automatic deletion by time yet). Usage records are kept for audit and billing." },
    ],
  },
};
