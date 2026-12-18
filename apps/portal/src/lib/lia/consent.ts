import schema from "./consent.schema.json" with { type: "json" };

export function consentFor(requestId: string) {
  return { version: schema.properties.version.const, requestId, aiDisclosure: true, voiceToAnam: true } as const;
}

export type LiaConsent = ReturnType<typeof consentFor>;

const id = new RegExp(schema.properties.requestId.pattern);
export function validConsent(input: unknown): input is LiaConsent {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const values = input as Record<string, unknown>;
  if (typeof values.requestId !== "string" || !id.test(values.requestId)) return false;
  const expected = consentFor(values.requestId);
  return Object.keys(values).length === schema.required.length &&
    Object.entries(expected).every(([key, value]) => values[key] === value);
}
