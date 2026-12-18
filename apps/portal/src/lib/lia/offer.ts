// Solicitação comercial. Não representa limite, reserva ou preço do Stripe.
export const SETUP = 990;
export const OFFERS = [
  { name: "Essencial", monthly: 397, calls: 15, minutes: 5, purpose: "Primeiras conversas" },
  { name: "Comercial", monthly: 897, calls: 35, minutes: 7, purpose: "Demonstrações semanais" },
  { name: "Equipe", monthly: 1597, calls: 70, minutes: 7, purpose: "Atendimento frequente" },
] as const;

// Catálogo por preço crescente. Cada conversa precisa caber inteira na franquia.
export function recommendOffer(calls: number, minutes: number) {
  if (!Number.isInteger(calls) || calls < 1 || !Number.isFinite(minutes) || minutes <= 0) return;
  return OFFERS.find(item => item.calls >= calls && item.minutes >= minutes);
}
