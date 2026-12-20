# NeedleDrop Fire TV beta

Work only inside android/. The parent folder has a preserved baseline/index.html for reference. No game HTML edits. Don't touch GitHub, Firebase rules or billing. No paid services. Report in this chat.

Build and verify a debug APK for an Android-based Fire TV Stick 4K, using the installed local Android SDK and Gradle cache where possible. Start with a landscape TV launcher activity, D-pad focus, editable saved game URL defaulting to http://192.168.2.30:8787/tv on Ryan's trusted home Wi-Fi. This address is the laptop, not the Stick. Allow local HTTP for this debug build and HTTPS for production. Load the URL in a full-screen WebView with JavaScript, DOM storage, media playback, no native JS bridge, no file access, standard TLS validation and no arbitrary external navigation. Same page with ?mode=join&room=CODE is for guests in their own browsers. No need for Google Play services. Never load the game from file://. Do not embed the Firebase console or any credentials.

Remote Select activates focused controls. Make scrolling and focus visible. Keep screen awake during play. Back opens a native menu for Resume, Reload with confirmation, Change address and Exit. Stop sound when backgrounded. Distinguish main page load failures from subresource errors. Provide retry. Avoid auto-refresh during a game. Do not depend on microphone or touch. 

First milestone within 30 minutes is a launchable APK. Give exact path and build result. Check adb devices with a timeout, do not assume a device is connected. If blocked longer than 10 minutes, report the specific blocker and keep the browser backup viable. Do not install or replace an existing app without Ryan's go-ahead. Do not change network/firewall settings. No store release or signing secrets.
