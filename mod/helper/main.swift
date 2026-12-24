// SpeakIt's helper: one small signed program with a few jobs.
//
//   speakit-helper [--resume <pid>]    holds the ⌃⌥P key for the session on screen (keys.swift)
//   speakit-helper voice <command>     speaks with the Mac's own voices when SayIt is not
//                                      installed, answering SayIt's own commands (voice.swift)
//   speakit-helper busy                says once whether the mic is in use (busy.swift)
//   speakit-helper mic                 says each time an app turns the mic on (mic.swift)

import Foundation

let helperName = "speakit-helper"
let stateDir = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent(".claude/speakit")
var logName = "helper.log"

/** A line in ~/.claude/speakit/<log>, kept short (it starts over past 64 KB), to see what happened. */
func note(_ line: String) {
  let log = stateDir.appendingPathComponent(logName)
  try? FileManager.default.createDirectory(at: stateDir, withIntermediateDirectories: true)
  let size = (try? FileManager.default.attributesOfItem(atPath: log.path)[.size] as? Int) ?? 0
  if size > 65_536 { try? FileManager.default.removeItem(at: log) }
  let stamp = ISO8601DateFormatter().string(from: Date())
  let text = "\(stamp) [\(getpid())] \(line)\n"
  if let h = try? FileHandle(forWritingTo: log) {
    h.seekToEndOfFile(); h.write(text.data(using: .utf8)!); try? h.close()
  } else {
    try? text.write(to: log, atomically: false, encoding: .utf8)
  }
}

let arguments = Array(CommandLine.arguments.dropFirst())
if arguments.first == "voice" {
  runVoice(Array(arguments.dropFirst()))
} else if arguments.first == "busy" {
  runBusy()
} else if arguments.first == "mic" {
  runMic()
} else {
  runKeys(arguments)
}
