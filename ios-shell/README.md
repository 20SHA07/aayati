# iOS shell (trial)

A Capacitor app that shows the running web app, to compare against the Flutter
app in `apps/mobile` before choosing one. It is not part of the root workspaces.

1. Keep the web app running at an https address the phone can reach, for example
   `npm run dev:lan` behind `tailscale serve`.
2. In GitHub, run **Actions → iOS shell trial** with that address.
3. Download `aayati-shell-unsigned-ipa` and install it with Sideloadly or
   AltStore. With a free Apple ID the install lasts 7 days.

The app needs the web app to be running; it has no offline copy. `cap sync`
cannot finish on Windows (it needs a symlink); the macOS build runs it.
