#!/bin/sh
# Records the SpeakIt Panel tour's voice with SayIt, then runs panel-audio.sh.
# Run it from Terminal.app: SayIt's CLI writes only inside its container, and macOS keeps
# processes started by Claude out of other apps' containers.
S="/Applications/Say It.app/Contents/Helpers/SayItCLI.app/Contents/MacOS/sayit"
C="$HOME/Library/Containers/sh.sayit.mac.cli/Data/tmp"
cd "$(dirname "$0")/.." || exit 1
mkdir -p public/audio/panel
rec() { v=$1; n=$2; shift 2; rm -f "$C/$n.wav"; printf '%s' "$*" | "$S" speak --no-play --model phonon-31m-en --voice "$v" --output "$C/$n.wav" >/dev/null 2>&1 && cp "$C/$n.wav" public/audio/panel/ && echo "ok $n" || echo "FAIL $n"; }
r() { rec Russell "$@"; }
n() { rec Harper "$@"; }
r s0 "Found it."
r s1 "The checkout test was racing the payment mock."
r s2 "The mock answered before the cart finished saving, so about one run in ten read an empty cart."
r s3 "I made the test wait for the cart's save event before it calls the mock, and took out the sleep 500 someone added last spring."
r s4 "That sleep was hiding the race, not fixing it."
r s5 "I ran the suite 50 times."
r s6 "All green."
r s7 "The change is in cart dot test dot T S, eleven lines."
r s8 "One thing for you to decide: the staging seed data still has last year's tax rates."
r s9 "Want me to update them in a separate P R?"
n intro "New in SpeakIt: the panel. Claude's replies, read aloud, right beside your session."
n modes "Have Say It? The panel reads along. No Say It? The panel is the voice."
n outro "Type slash speakit panel, or click the panel button on the player. It's free and open source."
sh scripts/panel-audio.sh
