// `speakit-helper busy`: whether the Mac is listening or playing, so a reply that finishes then waits
// instead of talking over it. Prints one line of JSON:
//
//   {"mic":true,"output":false,"micApps":["com.anthropic.claudefordesktop"],"outputApps":[]}
//
// `mic`: an app is recording (dictation, a call: the same signal as the menu bar's orange dot).
// `output`: an app other than the voices SpeakIt reads with is playing sound. Apps list who, when
// macOS says (14.2 and later, per process); before that, the devices alone answer, and `output`
// cannot tell SpeakIt's own voice from anyone else's.

import CoreAudio
import Foundation

/** Apps whose sound is SpeakIt's own reading, never a reason to wait. */
let ownAudio = ["sh.sayit", "com.apple.speech", "com.apple.SpeechSynthesis"]

func runBusy() -> Never {
  let (micApps, outputApps, mic, output) = audioInUse()
  let list = { (a: [String]) in "[" + a.map { "\"\($0)\"" }.joined(separator: ",") + "]" }
  print(#"{"mic":\#(mic),"output":\#(output),"micApps":\#(list(micApps)),"outputApps":\#(list(outputApps))}"#)
  exit(0)
}

func audioInUse() -> (micApps: [String], outputApps: [String], mic: Bool, output: Bool) {
  var mic = false
  var output = false
  var micApps: [String] = []
  var outputApps: [String] = []
  if let processes = audioProcesses() {
    for p in processes {
      let id = bundleID(p) ?? ""
      if isOwn(id) { continue }
      if flag(p, kAudioProcessPropertyIsRunningInput) { mic = true; micApps.append(id) }
      if flag(p, kAudioProcessPropertyIsRunningOutput) { output = true; outputApps.append(id) }
    }
  } else {
    mic = devices().contains { hasStreams($0, input: true) && flag($0, kAudioDevicePropertyDeviceIsRunningSomewhere) }
    if let out = defaultOutput() { output = flag(out, kAudioDevicePropertyDeviceIsRunningSomewhere) }
  }
  return (micApps, outputApps, mic, output)
}

func isOwn(_ id: String) -> Bool {
  if id.isEmpty { return false }
  return ownAudio.contains { id == $0 || id.hasPrefix($0 + ".") } || id.contains("speakit")
}

func address(_ selector: AudioObjectPropertySelector, _ scope: AudioObjectPropertyScope = kAudioObjectPropertyScopeGlobal) -> AudioObjectPropertyAddress {
  AudioObjectPropertyAddress(mSelector: selector, mScope: scope, mElement: kAudioObjectPropertyElementMain)
}

func flag(_ object: AudioObjectID, _ selector: AudioObjectPropertySelector) -> Bool {
  var addr = address(selector)
  var value: UInt32 = 0
  var size = UInt32(MemoryLayout<UInt32>.size)
  return AudioObjectGetPropertyData(object, &addr, 0, nil, &size, &value) == noErr && value != 0
}

func objects(_ selector: AudioObjectPropertySelector) -> [AudioObjectID]? {
  var addr = address(selector)
  var size: UInt32 = 0
  let system = AudioObjectID(kAudioObjectSystemObject)
  guard AudioObjectGetPropertyDataSize(system, &addr, 0, nil, &size) == noErr else { return nil }
  var ids = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
  guard AudioObjectGetPropertyData(system, &addr, 0, nil, &size, &ids) == noErr else { return nil }
  return ids
}

/** The processes using audio, or nil where macOS keeps no such list (before 14.2). */
func audioProcesses() -> [AudioObjectID]? {
  if #available(macOS 14.2, *) { return objects(kAudioHardwarePropertyProcessObjectList) }
  return nil
}

func bundleID(_ process: AudioObjectID) -> String? {
  guard #available(macOS 14.2, *) else { return nil }
  var addr = address(kAudioProcessPropertyBundleID)
  var value: Unmanaged<CFString>?
  var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
  guard AudioObjectGetPropertyData(process, &addr, 0, nil, &size, &value) == noErr, let s = value else { return nil }
  return s.takeRetainedValue() as String
}

func devices() -> [AudioObjectID] { objects(kAudioHardwarePropertyDevices) ?? [] }

func hasStreams(_ device: AudioObjectID, input: Bool) -> Bool {
  var addr = address(kAudioDevicePropertyStreams, input ? kAudioObjectPropertyScopeInput : kAudioObjectPropertyScopeOutput)
  var size: UInt32 = 0
  return AudioObjectGetPropertyDataSize(device, &addr, 0, nil, &size) == noErr && size > 0
}

func defaultOutput() -> AudioObjectID? {
  var addr = address(kAudioHardwarePropertyDefaultOutputDevice)
  var id = AudioObjectID(0)
  var size = UInt32(MemoryLayout<AudioObjectID>.size)
  let ok = AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &id)
  return ok == noErr && id != 0 ? id : nil
}
