import { isUuidV7 } from "@axtro/domain";

export const MARY_DISCLOSURE = {
  version: "mary-life-pt-v1",
  title: "Mary é a assistente de inteligência artificial da Billion Insurance Group.",
  detail: "A videochamada dura até 10 minutos. Serviços externos transmitem o áudio e o vídeo e processam o texto da conversa com IA. Mary explica seguros de vida. Cotações, recomendações pessoais e contratação ficam com um agente licenciado. Evite informar documentos, dados médicos ou bancários.",
  purposes: {
    disclosure: "Entendi que vou conversar com uma IA.",
    essentialProcessing: "Autorizo o processamento de áudio e vídeo necessário à chamada.",
    recording: "Autorizo a gravação da conversa para revisão do atendimento.",
    transcription: "Autorizo salvar a transcrição no histórico de atendimento.",
    behavioralAnalysis: "Autorizo a análise de sinais da conversa, como pausas e tom de voz, para ajustar o ritmo.",
    visualAnalysis: "Autorizo a análise de sinais visuais da câmera, como gestos e expressões, durante a chamada.",
  },
} as const;

// One approved tenant/agent/persona tuple. Never choose an identity from a request.
export function maryConfig(env: NodeJS.ProcessEnv) {
  const tenantId = env.MARY_VIDEO_TENANT_ID;
  const agentId = env.MARY_VIDEO_AGENT_ID;
  const personaId = env.MARY_VIDEO_PERSONA_ID;
  const apiKey = env.TAVUS_API_KEY?.trim();
  if (env.MARY_VIDEO_ENABLED !== "true" || env.PORTAL_FAKE_PROVIDERS?.trim() === "1"
    || tenantId !== env.BILLION_INSURANCE_TENANT_ID
    || env.PORTAL_RUNTIME_BRIDGE_ENABLED !== "true" || !env.OPENROUTER_API_KEY?.trim()
    || !isUuidV7(tenantId) || !isUuidV7(agentId) || !personaId || !/^[a-z0-9]{6,64}$/.test(personaId)
    || !apiKey || apiKey.length < 10) return null;
  return { tenantId, agentId, personaId, apiKey };
}
