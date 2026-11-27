/** QR codes for guests (as SVG) and this computer's Wi-Fi addresses. */
const os = require('os');
const QRCode = require('../vendor/qrcode');
const QRErrorCorrectLevel = require('../vendor/qrcode/QRErrorCorrectLevel');

/**
 * Build an SVG QR code. Uses high error correction and leaves a white square
 * in the middle (about 7% of the code) so a logo can sit on top without breaking scans.
 */
function qrSvg(text, { color = '#1b2a6b', logoHole = true } = {}) {
  const qr = new QRCode(-1, QRErrorCorrectLevel.H);
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount();
  const quiet = 4;
  const size = n + quiet * 2;
  let d = '';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + quiet} ${r + quiet}h1v1h-1z`;
  }
  const hole = Math.round(n * 0.22) | 1;
  const h0 = quiet + (n - hole) / 2;
  const holeRect = logoHole ? `<rect x="${h0 - 0.5}" y="${h0 - 0.5}" width="${hole + 1}" height="${hole + 1}" fill="#fff"/>` : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges">`
    + `<rect width="${size}" height="${size}" fill="#fff"/><path d="${d}" fill="${color}"/>${holeRect}</svg>`;
  return { svg, size, logo: logoHole ? (hole + 1) / size : 0 };
}

/** IPv4 addresses phones on the same Wi-Fi can reach (home-network ranges first). */
function lanAddresses() {
  const out = [];
  for (const [name, list] of Object.entries(os.networkInterfaces())) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || a.address.startsWith('169.254.')) continue;
      // Skip Docker / VirtualBox / WSL virtual adapters: phones can't reach them
      if (/vEthernet|VirtualBox|VMware|docker|WSL|Hyper-V/i.test(name)) continue;
      // VirtualBox host-only adapters are often just called "Ethernet"; their MAC gives them away
      if (/^(0a|08):00:27:/i.test(a.mac || '')) continue;
      out.push({ address: a.address, name });
    }
  }
  // Wi-Fi first (guests scan on Wi-Fi), then home-network ranges
  const rank = ({ address, name }) => (/wi-?fi|wlan|wireless/i.test(name) ? 0 : 10)
    + (address.startsWith('192.168.') ? 0 : address.startsWith('10.') ? 1 : 2);
  return out.sort((x, y) => rank(x) - rank(y));
}

module.exports = { qrSvg, lanAddresses };
