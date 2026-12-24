// `speakit-helper mic`: runs while a reply is read and says when an app turns the mic on, so the
// reading pauses instead of being recorded. Output, one line each:
//
//   ready on|off     the watch has begun, and whether the mic was in use already
//   on <app> ...     an app that was not recording a moment ago now is
//
// macOS tells it of each change; it never polls. It ends when the mod lets it go, or with the
// session that started it.

import CoreAudio
import Foundation

/** Who is recording: process objects, or, before macOS 14.2, the input devices in use. */
func recorders() -> [AudioObjectID: String] {
  var found: [AudioObjectID: String] = [:]
  if let processes = audioProcesses() {
    for p in processes where flag(p, kAudioProcessPropertyIsRunningInput) {
      let id = bundleID(p) ?? ""
      if !isOwn(id) { found[p] = id.isEmpty ? "unknown" : id }
    }
  } else {
    for d in devices() where hasStreams(d, input: true) && flag(d, kAudioDevicePropertyDeviceIsRunningSomewhere) {
      found[d] = "device"
    }
  }
  return found
}

var recording: [AudioObjectID: String] = [:]
var listened: Set<AudioObjectID> = []

/** Has macOS call `noticed` on each change of `selector`; dead objects drop their own listeners. */
func listen(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) {
  var addr = address(selector, scope)
  AudioObjectAddPropertyListenerBlock(object, &addr, .main) { _, _ in noticed() }
}

/**
 * Listens to the processes and input devices that are new since the last look. macOS sends nothing
 * when a process's IsRunningInput changes (checked on macOS 27), so that flag is only read. What it
 * does send, within milliseconds: the process's input devices changing, and a device starting.
 */
func listenToNew() {
  let inputs = devices().filter { hasStreams($0, input: true) }
  let processes = audioProcesses() ?? []
  for d in inputs where !listened.contains(d) { listen(d, kAudioDevicePropertyDeviceIsRunningSomewhere) }
  if #available(macOS 14.2, *) {
    for p in processes where !listened.contains(p) { listen(p, kAudioProcessPropertyDevices, kAudioObjectPropertyScopeInput) }
  }
  listened = Set(inputs + processes)
}

/** Looks now, and twice more: the flag can turn a moment after the notification. */
func noticed() {
  look()
  for ms in [50, 250] { DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(ms)) { look() } }
}

func look() {
  listenToNew()
  let now = recorders()
  let new = now.filter { recording[$0.key] == nil }.values.sorted()
  recording = now
  if !new.isEmpty { tell("on \(new.joined(separator: " "))") }
}

func tell(_ line: String) {
  // The mod is gone: nobody is left to tell.
  do { try FileHandle.standardOutput.write(contentsOf: (line + "\n").data(using: .utf8)!) } catch { exit(0) }
}

func runMic() -> Never {
  signal(SIGPIPE, SIG_IGN)
  let parent = getppid()
  if parent == 1 { exit(0) }
  let parentWatch = DispatchSource.makeProcessSource(identifier: parent, eventMask: .exit, queue: .main)
  parentWatch.setEventHandler { exit(0) }
  parentWatch.resume()

  let system = AudioObjectID(kAudioObjectSystemObject)
  if #available(macOS 14.2, *) { listen(system, kAudioHardwarePropertyProcessObjectList) }
  listen(system, kAudioHardwarePropertyDevices)
  listenToNew()
  recording = recorders()
  tell("ready \(recording.isEmpty ? "off" : "on")")
  dispatchMain()
}
