// Trial shell: the app shows the running web app, so both always look the same.
// The address is given at sync time and is not stored in the repository:
//   AAYATI_SHELL_URL=https://<host> npm run sync
const url = process.env.AAYATI_SHELL_URL;

module.exports = {
  appId: 'app.aayati.shelltrial',
  appName: 'Aayati Web',
  webDir: 'www',
  ...(url ? { server: { url, errorPath: 'index.html' } } : {}),
};
