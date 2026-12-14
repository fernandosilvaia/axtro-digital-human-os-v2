import { maryProfile, matchesMaryProfile, verifyMaryProfile } from "../apps/portal/src/lib/closers/mary-premium.ts";
const key = process.env.TAVUS_API_KEY;
if (!key) throw new Error("Missing Tavus credential");
async function api(path, body) {
  const response = await fetch("https://tavusapi.com/v2/pals" + path, {
    headers: { "x-api-key": key, "content-type": "application/json" },
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(15000),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) {
    const message = await response.text();
    const fields = message.match(/\b(?:turn_taking_patience|pal_interruptibility|conversational_flow|voice_id|languages|perception_model|model|greeting|system_prompt|disclosure_type|default_face_id)\b/g);
    throw new Error("Tavus " + response.status + " " + (fields || []).join(","));
  }
  return response.json();
}
const {data,total_count} = await api("?limit=100");
if (data.length !== total_count) throw new Error("Incomplete inventory");
const found = data.filter(p => p.pal_name === maryProfile.pal_name);
if (found.length > 1) throw new Error("Ambiguous Mary profile");
const pal = found[0] ?? (process.argv.includes("--create") ? await api("",maryProfile) : null);
if (!/^p[a-f0-9]{11}$/.test(pal?.pal_id)) throw new Error("Profile not confirmed");
const check = await api("/" + pal.pal_id);
if (!matchesMaryProfile(check, pal.pal_id)) throw new Error("Unexpected native profile");
if (!await verifyMaryProfile(key,pal.pal_id)) throw new Error("Face or voice unconfirmed");
console.log("Verified Mary native video profile",pal.pal_id);
