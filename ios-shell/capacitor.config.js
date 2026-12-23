// The iPhone app is the web app packed into it: scripts/bundle-web.mjs builds
// `www-app`, `cap sync` copies it into the Xcode project, and the app serves it
// to itself (App/CapacitorView.swift). No computer or host is needed.
module.exports = {
  appId: 'app.aayati.shelltrial',
  appName: 'Aayati',
  webDir: 'www-app',
};
