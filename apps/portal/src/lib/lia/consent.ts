import schema from "./consent.schema.json" with { type: "json" };

export type LiaLanguage = "pt" | "zh";
export function consentFor(requestId: string, language?: LiaLanguage) {
  return { version: schema.properties.version.const, requestId, aiDisclosure: true, voiceProcessing: true, ...(language ? { language } : {}) } as const;
}

export type LiaConsent = ReturnType<typeof consentFor>;

const id = new RegExp(schema.properties.requestId.pattern);
export function validConsent(input: unknown): input is LiaConsent {
  if (!input || typeof input !== "object" || Array.isArray(input)) return false;
  const values = input as Record<string, unknown>;
  if (typeof values.requestId !== "string" || !id.test(values.requestId)) return false;
  const language = values.language;
  if (language !== undefined && language !== "pt" && language !== "zh") return false;
  const expected = consentFor(values.requestId, language);
  return Object.keys(values).length === Object.keys(expected).length &&
    Object.entries(expected).every(([key, value]) => values[key] === value);
}
