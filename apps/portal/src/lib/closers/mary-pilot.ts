// Server configuration. A pinned agent cannot fall back to a normal room if a gate fails.
type PilotInput = {
  tenantId: string; agentId: string; role: string | undefined; name: string; status: string;
  personaId: string | null | undefined; replicaId: string | null | undefined;
  language: string | null | undefined; vertical: string | null | undefined;
};

export function maryPilot(input: PilotInput, env: NodeJS.ProcessEnv) {
  if (!env.MARY_PILOT_AGENT_ID || input.agentId !== env.MARY_PILOT_AGENT_ID) return null;
  const command = env.MARY_PILOT_COMMAND_ID;
  const ready = env.MARY_PILOT_ENABLED === "true" && env.MARY_PILOT_TENANT_ID === input.tenantId
    && input.role === "tenant_admin" && input.status === "active" && input.name === "Mary"
    && input.vertical === "life_insurance_qualification" && input.language === "portuguese"
    && input.replicaId === "r6ae5b6efc9d" && !!input.personaId && input.personaId === env.MARY_PILOT_PERSONA_ID
    && !["pa2dcc2d9c3e", "p6f9cfb4817e", env.MARY_VIDEO_PERSONA_ID].includes(input.personaId)
    && input.agentId !== env.MARY_VIDEO_AGENT_ID
    && env.PORTAL_RUNTIME_BRIDGE_ENABLED === "true" && env.PORTAL_FAKE_PROVIDERS?.trim() !== "1"
    && (env.MARY_GUIDED_LOOKUP_HASH === undefined ? !!env.OPENROUTER_API_KEY?.trim()
      : /^[a-f0-9]{64}$/.test(env.MARY_GUIDED_LOOKUP_HASH)) && !!env.TAVUS_API_KEY?.trim()
    && env.PORTAL_PUBLIC_URL === "https://closer.axtroai.com"
    && command && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(command);
  const previous = env.MARY_PILOT_RECONCILED_COMMAND_ID;
  const reconciled = ready && previous !== command && previous && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(previous);
  const nativePalId = env.MARY_NATIVE_PAL_ID;
  const nativeCommand = env.MARY_NATIVE_COMMAND_ID;
  if (nativePalId !== undefined || nativeCommand !== undefined) {
    const valid = ready && !!env.MARY_GUIDED_LOOKUP_HASH && nativePalId && /^p[a-f0-9]{11}$/.test(nativePalId)
      && ![input.personaId, env.MARY_VIDEO_PERSONA_ID, "pa2dcc2d9c3e", "p6f9cfb4817e"].includes(nativePalId)
      && nativeCommand && nativeCommand !== command && nativeCommand !== previous
      && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(nativeCommand);
    return valid ? { command: nativeCommand, reconciledCommand: command, nativePalId }
      : { command: null, reconciledCommand: undefined };
  }
  return { command: ready ? command : null, reconciledCommand: reconciled ? previous : undefined };
}
