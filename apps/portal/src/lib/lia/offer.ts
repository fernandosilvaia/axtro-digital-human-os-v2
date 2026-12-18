// Solicitação comercial. Não representa limite, reserva ou preço do Stripe.
export const SETUP = 990;
export const OFFERS = [
  { name: "Essencial", monthly: 397, calls: 15, minutes: 5, purpose: "Primeiras conversas" },
  { name: "Comercial", monthly: 897, calls: 35, minutes: 7, purpose: "Demonstrações semanais" },
  { name: "Equipe", monthly: 1597, calls: 70, minutes: 7, purpose: "Atendimento frequente" },
] as const;
