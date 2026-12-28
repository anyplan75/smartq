// verify-swift-sdk.ts가 sdk/ShowClient.swift와 함께 컴파일해서 씁니다.
import Foundation

struct Case: Codable {
    let map: SongMap
    let state: SongState
    let hubMs: Double
    let targetSec: Double
    let afterMs: Double
    let leadBeats: Double
    let delayMs: Double
}

struct Answer: Codable {
    let position: Double?
    let beat: Double?
    let fire: Double?
}

func say(_ line: String) {
    FileHandle.standardOutput.write(Data((line + "\n").utf8))
}

@main
struct SwiftSdkCheck {
    static func main() throws {
        let args = CommandLine.arguments
        if args[1] == "math" {
            let cases = try JSONDecoder().decode([Case].self, from: Data(contentsOf: URL(fileURLWithPath: args[2])))
            let answers = cases.map { item in
                var song = SongFollower()
                song.map = item.map
                song.state = item.state
                let timing = SongTiming(leadBeats: item.leadBeats, delayMs: item.delayMs)
                return Answer(
                    position: song.position(at: item.hubMs),
                    beat: song.beat(at: item.hubMs, timing: timing),
                    fire: song.fireMs(item.targetSec, timing: timing, afterMs: item.afterMs)
                )
            }
            say(String(decoding: try JSONEncoder().encode(answers), as: UTF8.self))
            return
        }

        let client = ShowClient(hubHost: "127.0.0.1", role: .lighting, port: Int(args[2])!)
        client.onConnectionChange = { say("link \($0)") }
        client.onGo = { _, _ in say("go") }
        client.song.onNews = { say("news \($0.rawValue)") }
        client.song.schedule((0..<200).map { Double($0) * 0.1 }) { say("beat \(Int(($0.targetSec * 10).rounded()))") }
        client.connect()
        withExtendedLifetime(client) { RunLoop.main.run() }
    }
}
