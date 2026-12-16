// The helper's key mode: holds ⌃⌥P while Claude is the app in front, and prints `press` on each
// press for the mod that started it. The mod reads its output; nothing else talks to it.
//
// - A plain hotkey (Carbon's RegisterEventHotKey) needs no Accessibility or Input Monitoring grant.
// - The key is held while Claude is frontmost, and in every app while a reply is playing or
//   paused in any session (that session writes its Claude process's pid to
//   ~/.claude/speakit/keys.global), so you can pause Claude, or silence a session you moved away
//   from, from wherever you are. Idle and away from Claude, ⌃⌥P does what it always did.
// - One helper holds the key: a new one (the session just shown) retires the last one, by the pid
//   it left in ~/.claude/speakit/keys.pid.
// - It quits when the session that started it ends, or when a newer helper takes over.
//
// Output, one word per line: `ready <pid>`, `press`, `taken` (another app holds the key), `busy`.
//
// `--resume <pid>`: started again after the mod reloaded. Goes on only if the key is free or was
// held by helper <pid> (this session's last one); else says `busy` and quits, so a reload in a
// session not on screen takes no key from the one that is.

import AppKit
import Carbon
import Darwin

let claudeBundleID = "com.anthropic.claudefordesktop"
let keyCode = UInt32(kVK_ANSI_P)
let modifiers = UInt32(controlKey | optionKey)

func say(_ word: String) {
  FileHandle.standardOutput.write((word + "\n").data(using: .utf8)!)
  note(word)
}

// ── One helper at a time ────────────────────────────────────────────────────────────────────

let pidFile = stateDir.appendingPathComponent("keys.pid")

/** Whether `pid` is a running SpeakIt key helper (not some other process that reused the pid). */
func isHelper(_ pid: pid_t) -> Bool {
  guard pid > 0, pid != getpid(), kill(pid, 0) == 0 else { return false }
  var path = [CChar](repeating: 0, count: Int(MAXPATHLEN))
  guard proc_pidpath(pid, &path, UInt32(path.count)) > 0 else { return false }
  return (String(cString: path) as NSString).lastPathComponent == helperName
}

func retirePrevious() {
  guard let text = try? String(contentsOf: pidFile, encoding: .utf8),
        let old = pid_t(text.trimmingCharacters(in: .whitespacesAndNewlines)),
        isHelper(old) else { return }
  kill(old, SIGTERM)
  // Wait for it to let go of the key, so ours can take it: up to 2 s, for a busy Mac.
  for _ in 0..<200 where kill(old, 0) == 0 { usleep(10_000) }
}

/**
 * Runs `body` while holding ~/.claude/speakit/keys.lock, so helpers starting at the same moment
 * (every session reloading the mod at once, after an update) take turns: check, retire, claim.
 */
func whileLocked(_ body: () -> Void) {
  try? FileManager.default.createDirectory(at: stateDir, withIntermediateDirectories: true)
  let fd = open(stateDir.appendingPathComponent("keys.lock").path, O_CREAT | O_RDWR, 0o644)
  if fd >= 0 { flock(fd, LOCK_EX) }
  body()
  if fd >= 0 { flock(fd, LOCK_UN); close(fd) }
}

/** Whether keys.pid names this helper. */
func isHolder() -> Bool {
  guard let text = try? String(contentsOf: pidFile, encoding: .utf8) else { return false }
  return pid_t(text.trimmingCharacters(in: .whitespacesAndNewlines)) == getpid()
}

func claimPidFile() {
  try? FileManager.default.createDirectory(at: stateDir, withIntermediateDirectories: true)
  try? "\(getpid())\n".write(to: pidFile, atomically: true, encoding: .utf8)
}

func releasePidFile() {
  if let text = try? String(contentsOf: pidFile, encoding: .utf8),
     pid_t(text.trimmingCharacters(in: .whitespacesAndNewlines)) == getpid() {
    try? FileManager.default.removeItem(at: pidFile)
  }
}

func quit(_ why: String) -> Never {
  note("quit: \(why)")
  releasePidFile()
  exit(0)
}

// ── The key ──────────────────────────────────────────────────────────────────────────────────

var hotKey: EventHotKeyRef?
var saidTaken = false

func holdKey() {
  guard hotKey == nil else { return }
  let id = EventHotKeyID(signature: OSType(0x5350_4B49), id: 1) // "SPKI"
  let status = RegisterEventHotKey(keyCode, modifiers, id, GetApplicationEventTarget(), 0, &hotKey)
  if status != noErr {
    hotKey = nil
    if !saidTaken { say("taken") } // once: it is checked again each time Claude comes to the front
    saidTaken = true
  }
}

func releaseKey() {
  if let key = hotKey { UnregisterEventHotKey(key) }
  hotKey = nil
}

var pressed = EventTypeSpec(eventClass: OSType(kEventClassKeyboard), eventKind: UInt32(kEventHotKeyPressed))

var claudeInFront = false
var isGlobal = false // keys.global names a live Claude: a reply is playing or paused

let globalFile = stateDir.appendingPathComponent("keys.global")

/** Holds the key while Claude is in front or a reply is playing or paused; else lets it go. */
func apply() {
  if claudeInFront || isGlobal { holdKey() } else { releaseKey() }
}

func follow(_ app: NSRunningApplication?) {
  claudeInFront = app?.bundleIdentifier == claudeBundleID
  lookAtGlobal() // and again at each switch, in case the Claude it names has ended
  apply()
  note("front: \(claudeInFront ? "Claude" : "another app") global: \(isGlobal) holds key: \(hotKey != nil)")
}

/** Reads keys.global again: whether it names a Claude process that still runs. */
func lookAtGlobal() {
  let text = (try? String(contentsOf: globalFile, encoding: .utf8)) ?? ""
  let pid = pid_t(text.trimmingCharacters(in: .whitespacesAndNewlines)) ?? 0
  let now = pid > 0 && kill(pid, 0) == 0 // a session that crashed leaves no key held
  guard now != isGlobal else { return }
  isGlobal = now
  apply()
  note("global: \(isGlobal) holds key: \(hotKey != nil)")
}

var dirWatch: DispatchSourceFileSystemObject?

/** Watches ~/.claude/speakit: the mod writes keys.global by a rename, and removes it, both seen here. */
func watchGlobal() {
  try? FileManager.default.createDirectory(at: stateDir, withIntermediateDirectories: true)
  let fd = open(stateDir.path, O_EVTONLY)
  guard fd >= 0 else { return note("global: can't watch \(stateDir.path)") }
  let source = DispatchSource.makeFileSystemObjectSource(fileDescriptor: fd, eventMask: .write, queue: .main)
  source.setEventHandler { lookAtGlobal() }
  source.setCancelHandler { close(fd) }
  source.resume()
  dirWatch = source
  lookAtGlobal()
}

// ── Start ─────────────────────────────────────────────────────────────────────────────────────

/** The key mode: `speakit-helper [--resume <pid>]`. */
func runKeys(_ args: [String]) -> Never {
  logName = "keys.log"
  InstallEventHandler(GetApplicationEventTarget(), { _, _, _ in
    // Only the helper keys.pid names acts on a press; any other let go of the key long ago.
    if !isHolder() { releaseKey(); quit("pressed, but another helper holds the key") }
    say("press")
    return noErr
  }, 1, &pressed, nil, nil)


  let parent = getppid()
  note("start: \(CommandLine.arguments.dropFirst().joined(separator: " ")) parent \(parent)")
  if parent == 1 { note("quit: no parent"); exit(0) } // started by nobody, or the session already ended

  var isBusy = false
  whileLocked {
    if let i = args.firstIndex(of: "--resume"), i + 1 < args.count {
      let mine = pid_t(args[i + 1])
      if let text = try? String(contentsOf: pidFile, encoding: .utf8),
         let holder = pid_t(text.trimmingCharacters(in: .whitespacesAndNewlines)),
         holder != mine, isHelper(holder) {
        isBusy = true
        return
      }
    }
    retirePrevious()
    claimPidFile()
  }
  if isBusy { say("busy"); exit(0) }

  // The session that started us ends: so do we. Waiting on it costs nothing.
  let parentWatch = DispatchSource.makeProcessSource(identifier: parent, eventMask: .exit, queue: .main)
  parentWatch.setEventHandler { quit("its session ended") }
  parentWatch.resume()

  // A newer helper took over, or the mod stopped us.
  signal(SIGTERM, SIG_IGN)
  let termWatch = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
  termWatch.setEventHandler { releaseKey(); quit("stopped (a newer helper took over, or the mod)") }
  termWatch.resume()

  NSWorkspace.shared.notificationCenter.addObserver(
    forName: NSWorkspace.didActivateApplicationNotification, object: nil, queue: .main
  ) { note in
    follow(note.userInfo?[NSWorkspace.applicationUserInfoKey] as? NSRunningApplication)
  }
  follow(NSWorkspace.shared.frontmostApplication)
  watchGlobal()
  say("ready \(getpid())")

  let app = NSApplication.shared
  app.setActivationPolicy(.prohibited) // no Dock icon, no menu bar
  app.run()
  exit(0)
}
