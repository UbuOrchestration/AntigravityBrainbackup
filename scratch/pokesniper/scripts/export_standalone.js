/**
 * Compiles a self-contained snipedex_dashboard.html (inline CSS + JS + embedded live snapshot)
 * that works both offline AND live-connected to http://localhost:8767 when the local server is running.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const htmlRaw = fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8');
const cssRaw = fs.readFileSync(path.join(ROOT, 'public', 'css', 'style.css'), 'utf8');
const jsRaw = fs.readFileSync(path.join(ROOT, 'public', 'js', 'app.js'), 'utf8');

async function buildStandalone() {
  const tiersRes = await fetch('http://localhost:8767/api/tiers');
  const radarRes = await fetch('http://localhost:8767/api/radar?includeWatch=true');
  const soldRes = await fetch('http://localhost:8767/api/sold-comps');
  const marginsRes = await fetch('http://localhost:8767/api/margins?maxSoldPct=6');
  const bulkRes = await fetch('http://localhost:8767/api/bulk-orlando');
  const fbRes = await fetch('http://localhost:8767/api/facebook-orlando');
  const tiersData = await tiersRes.json();
  const radarData = await radarRes.json();
  const soldData = await soldRes.json();
  const marginsData = await marginsRes.json();
  const bulkData = await bulkRes.json();
  const fbOrlandoData = await fbRes.json();

  const snapshotJson = JSON.stringify({ tiersData, radarData, soldData, marginsData, bulkData, fbOrlandoData }).replace(/<\/script>/gi, '<\\/script>');

  let out = htmlRaw
    .replace('<link rel="stylesheet" href="css/style.css" />', `<style>\n${cssRaw}\n</style>`)
    .replace('<script id="embedded-snapshot" type="application/json">null</script>', `<script id="embedded-snapshot" type="application/json">${snapshotJson}</script>`)
    .replace('<script src="js/app.js"></script>', `<script>\n${jsRaw}\n</script>`);

  const outPublic = path.join(ROOT, 'public', 'snipedex_dashboard.html');
  fs.writeFileSync(outPublic, out, 'utf8');

  const outRoot = path.join(ROOT, 'snipedex_dashboard.html');
  fs.writeFileSync(outRoot, out, 'utf8');

  console.log('[EXPORT] Wrote standalone snipedex_dashboard.html:', outRoot);
}

buildStandalone().catch(err => {
  console.error('[EXPORT ERROR]', err.message);
  process.exit(1);
});
