# iPhone app (the web app, packed)

The web app, as it is, inside an iPhone app. It needs no computer or host: the
built web app and the voice model are packed in, and the app serves them to its
own web view (`ios/App/App/CapacitorView.swift`). It is not part of the root
workspaces.

## Build

Push to the `ios-standalone` branch, or run **Actions → iOS standalone**. It
builds the web app, packs it (`scripts/bundle-web.mjs`) and uploads
`aayati-unsigned-ipa`. Install with Sideloadly or AltStore; with a free Apple ID
the install lasts 7 days.

## Check the pack on a computer

```sh
npm run build
node ios-shell/scripts/bundle-web.mjs
node ios-shell/scripts/serve-bundle.mjs   # http://127.0.0.1:3112/
```

## Differences from the web app on a computer

- Only the translations and commentaries listed in `scripts/bundle-web.mjs` are
  packed (all of them come to about 460 MB).
- The closer vowel check models are not packed.
- Verse audio still streams from the internet.
