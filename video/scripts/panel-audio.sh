#!/bin/sh
# Turns the SpeakIt Panel tour's WAV clips into AAC and writes their lengths to src/panel/panel-audio.json.
# Clips: s0…s9 (the reply, one per sentence, SayIt Phonon "Russell") and intro, modes, outro (narrator, "Harper"),
# as WAVs in public/audio/panel/. Record them with record-panel.sh, from Terminal.app.
cd "$(dirname "$0")/.." || exit 1
D=public/audio/panel
printf '{' > src/panel/panel-audio.json
sep=''
for n in s0 s1 s2 s3 s4 s5 s6 s7 s8 s9 intro modes outro; do
  afconvert -f m4af -d aac -b 64000 "$D/$n.wav" "$D/$n.m4a" || exit 1
  d=$(afinfo "$D/$n.m4a" | awk '/estimated duration/ {print $3}')
  printf '%s"%s":%s' "$sep" "$n" "$d" >> src/panel/panel-audio.json; sep=','
done
echo '}' >> src/panel/panel-audio.json
cat src/panel/panel-audio.json
