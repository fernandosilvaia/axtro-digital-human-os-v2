// Offline parity check. Only reads the named CRM modules and the reviewed portal sources.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { deepStrictEqual } from "node:assert";
import { buildLifeDeck } from "../apps/portal/src/lib/presentation/life-deck.ts";

const crm = process.argv[2];
if (!crm) throw Error("Provide the path of the Billion CRM checkout");
const read = file => readFileSync(join(crm, "src/lib", file), "utf8");
const deck = buildLifeDeck({agentName:"Mary", tenantName:"Billion Insurance Group", language:"portuguese"});
deepStrictEqual(JSON.parse(read("maryDeck.json")), deck, "Slides diverged");
for (const file of ["brain/mary-products.ts","brain/mary-scripts.ts","presentation/mary-guide.ts"]) {
  const canonical = readFileSync(new URL("../apps/portal/src/lib/"+file, import.meta.url),"utf8");
  const expected = canonical.replaceAll(/"\.\.\/brain\/(mary-[a-z]+)\.ts"/g, '"./$1"');
  deepStrictEqual(read("maryLocal/"+file.split("/")[1]),expected,"Source diverged: "+file);
}
console.log("Verified Mary CRM slides and three guided conversation modules.");
