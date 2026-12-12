import { maryTurn } from "../../apps/portal/src/lib/presentation/mary-guide.ts";
import { buildLifeDeck } from "../../apps/portal/src/lib/presentation/life-deck.ts";
import { explainLifeChoice, maryReviewReply } from "../../apps/portal/src/lib/brain/life-insurance.ts";

const deck = buildLifeDeck({agentName:"Mary", tenantName:"Billion Insurance Group", language:"portuguese"});
const cues = new Map([["term","hipoteca"], ["budget","orçamento"], ["existing","já tenho seguro"], ["iul","vida toda"]]);

export function answer(text, previous) {
  const input = text.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase()
    .replace(/\b(?:i u (?:l|ele)|ai iu (?:el|ele)|iu l|i ul|iuel|iuele|iule)\b/g,"iul")
    .replace(/\b(?:termo|term|ter|turn|terme) (?:life|laife|laif|live)\b/g,"term life");
  const turn = maryTurn(input, previous ? {topic:previous, ended:previous === "stop"} : undefined);
  if (!turn.ended) {
    const choice = explainLifeChoice(input, cues.has(previous) ? [cues.get(previous)] : [], "portuguese");
    if (maryReviewReply(input,"portuguese")) {
      Object.assign(turn, maryTurn("Quero uma cotação"), {
        speech:"Para cotar e contratar, é preciso conversar com um agente licenciado. Neste ensaio você pode simular o pedido de revisão. Nada será enviado.",
        review:true,
      });
    } else if (choice) {
      Object.assign(turn, maryTurn("Comparar Term Life e IUL"), {speech:choice});
    } else if (/\b(?:beneficiari[oa]s?|quem recebe)\b/.test(input)) {
      Object.assign(turn, maryTurn("Proteger minha família"), {
        speech:"Em caso de morte coberta, o benefício vai para os beneficiários indicados na apólice, conforme o contrato. Confira com o agente se as indicações estão atualizadas. Quer comparar os dois tipos de seguro?",
      });
    }
  }
  return {...turn, card:deck.slides.find(item => item.id === turn.slide) ?? null};
}

export const maxBytes = 16_000 * 2 * 15;
export function wave(pcm) {
  if (pcm.length < 3200 || pcm.length % 2 || pcm.length > maxBytes) throw Error("audio");
  const header = Buffer.alloc(44);
  header.write("RIFF"); header.writeUInt32LE(36 + pcm.length,4);
  header.write("WAVEfmt ",8); header.writeUInt32LE(16,16);
  header.writeUInt16LE(1,20); header.writeUInt16LE(1,22);
  header.writeUInt32LE(16000,24); header.writeUInt32LE(32000,28);
  header.writeUInt16LE(2,32); header.writeUInt16LE(16,34);
  header.write("data",36); header.writeUInt32LE(pcm.length,40);
  return Buffer.concat([header,pcm]);
}
