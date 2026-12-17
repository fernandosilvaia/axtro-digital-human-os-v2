// Build with swiftc native_voice.swift -o ../../../../artifacts/local/closer-pt/native-voice
// One bounded utterance via pipes. Never call speak(), which would use the speakers.
import AVFoundation
import Foundation

let input = FileHandle.standardInput.readDataToEndOfFile()
guard input.count <= 1024, let text = String(data: input, encoding: .utf8), !text.isEmpty,
      let voice = AVSpeechSynthesisVoice.speechVoices().first(where: {
        $0.language == "pt-BR" && $0.name == "Luciana"
      }) else { exit(2) }

let synth = AVSpeechSynthesizer()
let utterance = AVSpeechUtterance(string: text)
utterance.voice = voice
utterance.rate = AVSpeechUtteranceDefaultSpeechRate
let output = FileHandle.standardOutput
var sampleRate: Double = 0
var size = 0
synth.write(utterance) { raw in
    guard let buffer = raw as? AVAudioPCMBuffer else { exit(3) }
    let frames = Int(buffer.frameLength)
    if frames == 0 { exit(size > 0 ? 0 : 4) }
    guard let samples = buffer.floatChannelData, buffer.format.channelCount == 1 else { exit(5) }
    if sampleRate == 0 {
        sampleRate = buffer.format.sampleRate
        var header = UInt32(sampleRate).littleEndian
        output.write(Data(bytes: &header, count: 4))
    }
    size += frames
    guard buffer.format.sampleRate == sampleRate, size <= Int(sampleRate)*45 else { exit(6) }
    output.write(Data(bytes: samples[0], count: frames * MemoryLayout<Float>.size))
}
DispatchQueue.main.asyncAfter(deadline: .now() + 8) { exit(7) }
RunLoop.main.run()
