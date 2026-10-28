# Desktop voice engine on Windows

Browser recognition remains the recommended default from the current recording tests.
The optional desktop mode is experimental and has not yet demonstrated an accuracy
or speed advantage on this laptop.

The desktop option runs recognition on this computer, outside the browser.
Audio is sent only to `127.0.0.1`, processed in memory and never saved by the
server. It uses the existing Arabic model: this is a CPU responsiveness option,
not a new model or evidence of better Tajweed recognition.

For the tested i7-1355U / 16 GB / Intel UHD laptop, start with two CPU threads.
No NVIDIA GPU or CUDA installation is needed. Browser recognition remains
available when the desktop process is stopped. The desktop option is currently
for the web app opened on the same computer, not a phone over the LAN.

## Setup once

Use Python 3.12 and Node.js 22.13 or newer. In PowerShell at the repository root:

```powershell
git lfs pull
npm ci
py -3.12 -m venv packages/voice-pack/build/desktop-venv
.\packages\voice-pack\build\desktop-venv\Scripts\python.exe -m pip install -r packages/voice-pack/scripts/desktop-recitation-requirements.txt
```

If `npm ci` reports EBUSY, stop this project's development server and close any
terminal or Explorer window using the named `node_modules` directory, then retry.
The missing `vinext` error follows an incomplete dependency installation.

## Each time you want to recite

In the first PowerShell window, from the repository root:

```powershell
.\packages\voice-pack\build\desktop-venv\Scripts\python.exe packages/voice-pack/scripts/desktop_recitation_server.py
```

Wait for **Desktop voice engine ready at http://127.0.0.1:8765**. Leave this window
open. In a second PowerShell window:

```powershell
npm run dev
```

Open <http://localhost:3000/?voice=desktop>. In voice setup choose **Connect desktop
engine**, then **Try a sample** or **Start reciting**. Alternatively, open voice
setup normally and choose **Use desktop engine** before connecting.

On the development machine an existing environment can also run the server:

```powershell
.\packages\voice-pack\build\venv\Scripts\python.exe packages/voice-pack/scripts/desktop_recitation_server.py
```

Choose **Use browser engine** to return to browser recognition. Its saved pack
is preserved. Remove `?voice=desktop` from the address if you want reloads to
default to browser recognition. Stop the desktop process with Ctrl+C when done.

## Troubleshooting

- **Cannot connect:** check the ready message and open
  <http://127.0.0.1:8765/health>; it should show `ready: true`.
- **Invalid model:** run `git lfs pull`; the server checks hashes before loading.
- **A different web port:** add `--origin http://localhost:3001` to the server
  command. The app currently connects to the server's default port, 8765.
- **Still too slow:** try `--threads 4` and compare the same recording. More
  threads are not guaranteed to help. Avoid running build jobs during recitation.

## Accuracy expectations

Word following is not a pronunciation or Tajweed assessment. Improvements must
be measured with real recitations, omissions, repeated phrases and unrelated
speech. The reference text must not be used to fabricate recognized words.
The current work does not establish superiority over Tarteel. A larger model
on a separate GPU server is a later benchmark candidate, not required for this
setup and not integrated into this mode.
