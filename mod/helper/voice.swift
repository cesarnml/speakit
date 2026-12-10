// The Mac-voice fallback: when SayIt is not installed, `speakit-helper voice <command>` answers the
// commands the mod gives SayIt's own CLI (speak, status, jobs, pause, resume, seek, stop), with
// Apple's voices (AVSpeechSynthesizer). The player's pause, seek, speed and time all keep working.
//
// Each command is a short-lived client. The first `speak` starts a background speaker (`voice
// serve`), detached from the session, that owns the voice and answers clients on a socket in
// ~/.claude/speakit. It quits by itself after a while with nothing to say.
//
// Times: Apple's voices report which word they are on, not how far into the audio they are, so
// time here is the text's position at a steady pace of CHARS_PER_SECOND at 1× (SayIt's "audio
// seconds"). The mod's clock counts on between checks and each check corrects it.
//
// SPEAKIT_VOICE_MUTE=1 speaks at volume 0 (for trying it without sound).

import AppKit
import AVFoundation
import Darwin

let socketPath = stateDir.appendingPathComponent("voice.sock").path
let CHARS_PER_SECOND = 15.0
let IDLE_QUIT_S = 300.0 // nothing playing or paused for this long: the speaker quits
let PAUSED_QUIT_S = 1800.0 // paused this long: it quits too

/**
 * The voice to read with: the best one installed for the Mac's language. Premium, then Enhanced,
 * then compact, never the novelty ones, and never Siri's: Apple keeps those for its own features
 * and hands other apps a compact voice instead. The Mac's own choice wins only when it is as good,
 * and a background process is often told a compact default even when Siri is chosen.
 */
func bestVoice() -> AVSpeechSynthesisVoice? {
  let preferred = AVSpeechSynthesisVoice(language: nil)
  let lang = preferred?.language ?? AVSpeechSynthesisVoice.currentLanguageCode()
  let base = String(lang.prefix(2))
  let usable = AVSpeechSynthesisVoice.speechVoices().filter { v in
    v.language.hasPrefix(base)
      && !v.identifier.contains(".siri.")
      && !v.identifier.contains("eloquence") // Eddy, Flo, Grandma and the rest
      && !v.identifier.hasPrefix("com.apple.speech.synthesis.voice.") // Bells, Zarvox and the like
      && !isNovelty(v)
  }
  let best = usable.max { a, b in
    if a.quality != b.quality { return a.quality.rawValue < b.quality.rawValue }
    return (a.language == lang ? 1 : 0) < (b.language == lang ? 1 : 0) // the Mac's own accent wins a tie
  }
  if let p = preferred, !p.identifier.contains(".siri."), p.quality.rawValue >= (best?.quality.rawValue ?? 0) { return p }
  return best ?? preferred
}

func isNovelty(_ v: AVSpeechSynthesisVoice) -> Bool {
  if #available(macOS 14, *) { return v.voiceTraits.contains(.isNoveltyVoice) }
  return false
}

func runVoice(_ args: [String]) -> Never {
  logName = "voice.log"
  if args.first == "serve" { serve() }
  exit(client(args))
}

// ── The client ───────────────────────────────────────────────────────────────────────────────

struct Request: Codable { var command: String; var args: [String]; var text: String? }
struct Reply: Codable { var code: Int32; var out: String; var err: String }

func client(_ args: [String]) -> Int32 {
  guard let command = args.first else {
    FileHandle.standardError.write("usage: speakit-helper voice speak|status|jobs|pause|resume|seek|stop\n".data(using: .utf8)!)
    return 64
  }
  // As with SayIt, the text comes on stdin, so its length and leading dashes never meet argv.
  let text = command == "speak" ? String(data: FileHandle.standardInput.readDataToEndOfFile(), encoding: .utf8) : nil
  let request = Request(command: command, args: Array(args.dropFirst()), text: text)
  var reply = ask(request)
  if reply == nil {
    // Nobody is speaking yet: a speak starts the speaker; anything else has nothing to act on.
    guard command == "speak" else { return answerWithoutSpeaker(command) }
    startSpeaker()
    for _ in 0..<100 where reply == nil {
      usleep(30_000)
      reply = ask(request)
    }
  }
  guard let r = reply else {
    FileHandle.standardError.write("The Mac voice did not start.\n".data(using: .utf8)!)
    return 69
  }
  if !r.out.isEmpty { FileHandle.standardOutput.write((r.out + "\n").data(using: .utf8)!) }
  if !r.err.isEmpty { FileHandle.standardError.write((r.err + "\n").data(using: .utf8)!) }
  return r.code
}

func answerWithoutSpeaker(_ command: String) -> Int32 {
  switch command {
  case "status": print(#"{"playback":{"state":"idle","elapsed":0,"spokenChunks":[]}}"#); return 0
  case "jobs": print("[]"); return 0
  case "stop", "clear": return 0
  default:
    FileHandle.standardError.write("Nothing is playing.\n".data(using: .utf8)!)
    return 1
  }
}

func unixAddress() -> sockaddr_un {
  var addr = sockaddr_un()
  addr.sun_family = sa_family_t(AF_UNIX)
  withUnsafeMutableBytes(of: &addr.sun_path) { raw in
    let bytes = Array(socketPath.utf8.prefix(raw.count - 1))
    raw.copyBytes(from: bytes)
    raw[bytes.count] = 0
  }
  return addr
}

/** One request to the speaker and its reply; nil when no speaker answers. */
func ask(_ request: Request) -> Reply? {
  let fd = socket(AF_UNIX, SOCK_STREAM, 0)
  guard fd >= 0 else { return nil }
  defer { close(fd) }
  var addr = unixAddress()
  let connected = withUnsafePointer(to: &addr) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
  }
  guard connected == 0, var data = try? JSONEncoder().encode(request) else { return nil }
  data.append(0x0A)
  guard writeAll(fd, data) else { return nil }
  shutdown(fd, SHUT_WR)
  guard let line = readAll(fd) else { return nil }
  return try? JSONDecoder().decode(Reply.self, from: line)
}

func writeAll(_ fd: Int32, _ data: Data) -> Bool {
  data.withUnsafeBytes { raw in
    var sent = 0
    while sent < raw.count {
      let n = write(fd, raw.baseAddress! + sent, raw.count - sent)
      if n <= 0 { return false }
      sent += n
    }
    return true
  }
}

func readAll(_ fd: Int32) -> Data? {
  var data = Data()
  var buffer = [UInt8](repeating: 0, count: 65_536)
  while true {
    let n = read(fd, &buffer, buffer.count)
    if n < 0 { return nil }
    if n == 0 { break }
    data.append(buffer, count: n)
    if data.count > 64 * 1024 * 1024 { return nil }
  }
  return data
}

/** Starts `voice serve` on its own: its own session, no tie to this client's output. */
func startSpeaker() {
  guard let me = Bundle.main.executablePath else { return }
  var attr: posix_spawnattr_t?
  posix_spawnattr_init(&attr)
  posix_spawnattr_setflags(&attr, Int16(POSIX_SPAWN_SETSID))
  var files: posix_spawn_file_actions_t?
  posix_spawn_file_actions_init(&files)
  for fd: Int32 in [0, 1, 2] {
    posix_spawn_file_actions_addopen(&files, fd, "/dev/null", fd == 0 ? O_RDONLY : O_WRONLY, 0)
  }
  var pid: pid_t = 0
  let argv: [UnsafeMutablePointer<CChar>?] = [strdup(me), strdup("voice"), strdup("serve"), nil]
  let spawned = posix_spawn(&pid, me, &files, &attr, argv, environ)
  argv.forEach { free($0) }
  posix_spawn_file_actions_destroy(&files)
  posix_spawnattr_destroy(&attr)
  note(spawned == 0 ? "client: started speaker \(pid)" : "client: could not start speaker (\(spawned))")
}

// ── The speaker ──────────────────────────────────────────────────────────────────────────────

final class Job {
  let id: String
  let text: NSString
  let title: String
  var state: String
  var rate: Double
  init(id: String, text: String, rate: Double) {
    self.id = id
    self.text = text as NSString
    self.title = Job.firstSentence(text)
    self.state = "playing"
    self.rate = rate
  }

  static func firstSentence(_ text: String) -> String {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if let r = trimmed.range(of: #"^[\s\S]*?[.!?](?=\s|$)"#, options: .regularExpression) {
      return String(trimmed[r]).trimmingCharacters(in: .whitespacesAndNewlines)
    }
    return String(trimmed.prefix(80))
  }
}

final class Speaker: NSObject, AVSpeechSynthesizerDelegate {
  var jobs: [Job] = [] // newest first, a few kept
  var active: Job?
  var synth: AVSpeechSynthesizer?
  var utterance: AVSpeechUtterance?
  var base = 0 // where in the job's text the utterance speaking now starts (UTF-16)
  var spoken = 0 // the text position reached, from the voice's word callbacks
  var startOnResume = false // a seek while paused: the next resume speaks from `base`
  var lastActivity = Date()
  var count = 0

  // Requests and the voice's callbacks all run on the main queue.

  func handle(_ r: Request) -> Reply {
    lastActivity = Date()
    switch r.command {
    case "speak": return speak(r)
    case "status": return Reply(code: 0, out: statusJSON(), err: "")
    case "jobs": return Reply(code: 0, out: jobsJSON(), err: "")
    case "pause":
      guard let job = active, job.state == "playing" else { return nothing() }
      job.state = "paused"
      synth?.pauseSpeaking(at: .immediate)
      return ok()
    case "resume":
      guard let job = active, job.state == "paused" else { return nothing() }
      job.state = "playing"
      if startOnResume || synth?.continueSpeaking() != true { speakFrom(base) }
      startOnResume = false
      return ok()
    case "seek":
      guard let job = active, let t = r.args.compactMap(Double.init).first else { return nothing() }
      let at = wordStart(job.text, Int(max(0, t) * CHARS_PER_SECOND))
      if job.state == "paused" {
        stopVoice()
        base = at
        spoken = at
        startOnResume = true
      } else {
        speakFrom(at)
      }
      return ok()
    case "stop", "clear":
      if let job = active { job.state = "canceled" }
      active = nil
      stopVoice()
      return ok()
    default:
      return Reply(code: 64, out: "", err: "unknown command \(r.command)")
    }
  }

  func ok() -> Reply { Reply(code: 0, out: "", err: "") }
  func nothing() -> Reply { Reply(code: 1, out: "", err: "Nothing is playing.") }

  func speak(_ r: Request) -> Reply {
    let text = r.text ?? ""
    if text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty { return Reply(code: 1, out: "", err: "Nothing to read.") }
    var rate = 1.0
    if let i = r.args.firstIndex(of: "--rate"), i + 1 < r.args.count, let v = Double(r.args[i + 1]) { rate = min(3, max(0.5, v)) }
    if let old = active { old.state = "canceled" } // SayIt's default: a new job interrupts
    count += 1
    let job = Job(id: "mac-\(getpid())-\(count)", text: text, rate: rate)
    jobs.insert(job, at: 0)
    if jobs.count > 10 { jobs.removeLast(jobs.count - 10) }
    active = job
    startOnResume = false
    speakFrom(0)
    let out = (try? String(data: JSONSerialization.data(withJSONObject: ["id": job.id, "state": "queued", "title": job.title]), encoding: .utf8)) ?? "{}"
    return Reply(code: 0, out: out, err: "")
  }

  /** Speaks the active job from `at`, on a fresh synthesizer (the old one is stopped and let go). */
  func speakFrom(_ at: Int) {
    guard let job = active else { return }
    stopVoice()
    base = min(max(0, at), job.text.length)
    spoken = base
    let rest = job.text.substring(from: base)
    if rest.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
      job.state = "completed"
      active = nil
      return
    }
    let u = AVSpeechUtterance(string: rest)
    u.voice = bestVoice()
    note("speak: voice \(u.voice?.identifier ?? "the Mac's default")")
    u.rate = utteranceRate(job.rate)
    if ProcessInfo.processInfo.environment["SPEAKIT_VOICE_MUTE"] == "1" { u.volume = 0 }
    let s = AVSpeechSynthesizer()
    s.delegate = self
    synth = s
    utterance = u
    s.speak(u)
  }

  func stopVoice() {
    let s = synth
    synth = nil
    utterance = nil
    s?.stopSpeaking(at: .immediate)
  }

  /** The playing speed as Apple's rate: 1× is the voice's default; 3× is its fastest. */
  func utteranceRate(_ r: Double) -> Float {
    let d = Double(AVSpeechUtteranceDefaultSpeechRate)
    let hi = Double(AVSpeechUtteranceMaximumSpeechRate)
    let lo = Double(AVSpeechUtteranceMinimumSpeechRate)
    let x = r <= 1 ? d * r : d + (hi - d) * (r - 1) / 2
    return Float(min(hi, max(lo, x)))
  }

  /** The start of the word at `at`: speech starts on a whole word. */
  func wordStart(_ text: NSString, _ at: Int) -> Int {
    var i = min(max(0, at), text.length)
    let spaces = CharacterSet.whitespacesAndNewlines
    while i > 0, let scalar = UnicodeScalar(text.character(at: i - 1)), !spaces.contains(scalar) { i -= 1 }
    return i
  }

  func speechSynthesizer(_ s: AVSpeechSynthesizer, willSpeakRangeOfSpeechString range: NSRange, utterance u: AVSpeechUtterance) {
    guard u === utterance else { return }
    spoken = base + range.location
  }

  func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
    guard u === utterance, let job = active else { return }
    job.state = "completed"
    active = nil
    utterance = nil
    synth = nil
    lastActivity = Date()
  }

  // ── Reports, in SayIt's shapes ──────────────────────────────────────────────────────────────

  func jobsJSON() -> String {
    let list = jobs.map { ["id": $0.id, "state": $0.state, "title": $0.title] }
    return (try? String(data: JSONSerialization.data(withJSONObject: list), encoding: .utf8)) ?? "[]"
  }

  func statusJSON() -> String {
    var playback: [String: Any] = ["state": "idle", "elapsed": 0, "spokenChunks": []]
    if let job = active {
      let duration = Double(job.text.length) / CHARS_PER_SECOND
      playback = [
        "state": job.state,
        "currentTitle": job.title,
        "elapsed": Double(spoken) / CHARS_PER_SECOND,
        "estimatedDuration": duration,
        "generatedDuration": duration,
        "rate": job.rate,
        "spokenText": job.text as String,
        "spokenChunks": chunks(job.text),
      ]
    }
    return (try? String(data: JSONSerialization.data(withJSONObject: ["playback": playback]), encoding: .utf8)) ?? "{}"
  }

  /** One chunk per sentence, timed at the steady pace. */
  func chunks(_ text: NSString) -> [[String: Double]] {
    var starts = [0]
    let pattern = try! NSRegularExpression(pattern: #"[.!?]\s+|\n+"#)
    for m in pattern.matches(in: text as String, range: NSRange(location: 0, length: text.length)) {
      let end = m.range.location + m.range.length
      if end < text.length { starts.append(end) }
    }
    return starts.enumerated().map { i, start in
      let end = i + 1 < starts.count ? starts[i + 1] : text.length
      return [
        "textStart": Double(start), "textEnd": Double(end),
        "audioStart": Double(start) / CHARS_PER_SECOND, "audioEnd": Double(end) / CHARS_PER_SECOND,
      ]
    }
  }

  /** Quits after a while with nothing to say. */
  func shouldQuit() -> Bool {
    let quiet = Date().timeIntervalSince(lastActivity)
    if let job = active { return job.state == "paused" && quiet > PAUSED_QUIT_S }
    return quiet > IDLE_QUIT_S
  }
}

func serve() -> Never {
  note("serve: start")
  try? FileManager.default.createDirectory(at: stateDir, withIntermediateDirectories: true)
  // A speaker already answering: this one is not needed.
  if ask(Request(command: "jobs", args: [], text: nil)) != nil { note("serve: one already runs"); exit(0) }
  unlink(socketPath)
  let listener = socket(AF_UNIX, SOCK_STREAM, 0)
  var addr = unixAddress()
  let bound = withUnsafePointer(to: &addr) {
    $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(listener, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) }
  }
  guard listener >= 0, bound == 0, listen(listener, 16) == 0 else { note("serve: cannot listen"); exit(1) }
  chmod(socketPath, 0o600) // this user's alone

  let speaker = Speaker()
  let accepts = DispatchSource.makeReadSource(fileDescriptor: listener, queue: .main)
  accepts.setEventHandler {
    let fd = accept(listener, nil, nil)
    guard fd >= 0 else { return }
    defer { close(fd) }
    var timeout = timeval(tv_sec: 2, tv_usec: 0) // a client that never finishes its request is dropped
    setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &timeout, socklen_t(MemoryLayout<timeval>.size))
    guard let data = readAll(fd), let request = try? JSONDecoder().decode(Request.self, from: data) else { return }
    let reply = speaker.handle(request)
    if var out = try? JSONEncoder().encode(reply) {
      out.append(0x0A)
      _ = writeAll(fd, out)
    }
  }
  accepts.resume()

  let idle = DispatchSource.makeTimerSource(queue: .main)
  idle.schedule(deadline: .now() + 30, repeating: 30)
  idle.setEventHandler {
    if speaker.shouldQuit() {
      note("serve: quit, nothing to say")
      unlink(socketPath)
      exit(0)
    }
  }
  idle.resume()

  signal(SIGPIPE, SIG_IGN)
  signal(SIGTERM, SIG_IGN)
  let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
  term.setEventHandler { unlink(socketPath); exit(0) }
  term.resume()

  let app = NSApplication.shared
  app.setActivationPolicy(.prohibited) // no Dock icon, no menu bar
  app.run()
  exit(0)
}
