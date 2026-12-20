# NeedleDrop Fire TV (debug beta 0.1.0)

APK: NeedleDrop-TV-debug.apk  (package com.wambam.needledrop.tv, minSdk 23, target 34, debug-signed)

## Install (only when Ryan says go)
1. Laptop: start the game server (Start-NeedleDrop.cmd / node serve.cjs). It must show http://192.168.2.30:8787/tv
2. Fire TV: Settings > My Fire TV > Developer options > ADB debugging ON. Note the Stick IP (Settings > My Fire TV > About > Network).
3. Laptop terminal, in this android folder:
   adb connect <STICK-IP>:5555      (accept the prompt on the TV)
   adb devices
   adb install NeedleDrop-TV-debug.apk
4. Open NeedleDrop from Apps on the TV. First run asks for the address (default prefilled). Press Start.

## Remote
- Arrows: move between buttons/fields (yellow focus ring). Nothing to the side: page scrolls.
- Select: press the focused button. On a text field it opens the TV keyboard. On a dropdown it cycles options (Left/Right also cycle).
- Back: menu with Resume, Reload game (asks first), Change address, Exit.

## Behaviour
- Full-screen WebView, screen kept awake, landscape.
- JS + DOM storage + media on. No JS bridge, no file/content access, never file://, mixed content blocked, TLS errors never bypassed.
- Navigation limited to the game's own origin. Other links are blocked with a message.
- http:// allowed only for home-network hosts (192.168.x, 10.x, 172.16-31.x, .local). Anything else must be https.
- Main page failure: full-screen panel with Retry / Change address / Exit. Sub-resource failures: small corner notice only, game keeps running.
- Backgrounding (Home button): pauses audio/video, suspends Web Audio, pauses timers. Never auto-reloads.
- Mic/camera permission requests are denied.

## Rebuild
Needs Android SDK build-tools 35.0.0 + platform android-34. ./build.sh (Linux/WSL/Git Bash). No Gradle.
debug.keystore is the standard public Android debug key (password "android"), kept so rebuilds can upgrade in place. Not a secret, not for store release.

## Production notes (not done)
Set cleartextTrafficPermitted="false" in res/xml/network_security_config.xml, remove usesCleartextTraffic and debuggable, sign with a real release key.
