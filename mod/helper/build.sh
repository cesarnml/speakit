#!/bin/zsh
# Builds SpeakIt's helper (the ⌃⌥P key and the Mac-voice fallback) into ./speakit-helper: one file
# for Apple Silicon and Intel Macs.
#
#   ./build.sh                    build only (unsigned: runs on this Mac, not for sharing)
#   SIGN_ID="Developer ID Application: Name (TEAMID)" NOTARY_PROFILE=speakit ./build.sh
#                                 build, sign with the hardened runtime, and notarize
#
# NOTARY_PROFILE names credentials saved once with:
#   xcrun notarytool store-credentials speakit --apple-id <you> --team-id <TEAMID>
set -euo pipefail

here=${0:A:h}
out=$here/speakit-helper
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

for arch in arm64 x86_64; do
  swiftc -O -target "$arch-apple-macos12" -o "$work/$arch" "$here"/*.swift
done
lipo -create -output "$out" "$work/arm64" "$work/x86_64"
echo "built $out ($(lipo -archs "$out"))"

if [[ -n "${SIGN_ID:-}" ]]; then
  codesign --force --options runtime --timestamp --sign "$SIGN_ID" "$out"
  codesign --verify --strict --verbose=2 "$out"
  echo "signed"
  if [[ -n "${NOTARY_PROFILE:-}" ]]; then
    ditto -c -k "$out" "$work/speakit-helper.zip"
    result=$(xcrun notarytool submit "$work/speakit-helper.zip" --keychain-profile "$NOTARY_PROFILE" --wait --output-format json)
    echo "$result"
    # `--wait` ends without an error when Apple rejects the file: only "Accepted" is notarized.
    if ! /usr/bin/plutil -extract status raw -o - - <<<"$result" | grep -qx Accepted; then
      echo "not notarized: see the log with xcrun notarytool log <id> --keychain-profile $NOTARY_PROFILE" >&2
      exit 1
    fi
    echo "notarized (a bare helper cannot be stapled: macOS checks the ticket online on first run)"
  fi
fi
