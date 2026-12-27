import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';

function getLocalIPv4Addresses() {
  const interfaces = os.networkInterfaces();
  const addresses = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!Array.isArray(list)) continue;
    for (const info of list) {
      if (info.family === 'IPv4' && !info.internal) {
        addresses.push({ interface: name, address: info.address });
      }
    }
  }

  return addresses;
}

const rootDir = process.cwd();
const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8'));
const devScript = pkg.scripts?.dev || '';
const startScript = pkg.scripts?.start || '';
const bindsAllInterfacesDev = devScript.includes('0.0.0.0');
const bindsAllInterfacesStart = startScript.includes('0.0.0.0');
const port = Number(process.env.PORT || 3000);

console.log('=== LAN Startup Configuration Check ===');
console.log(`Dev script binds 0.0.0.0:   ${bindsAllInterfacesDev ? 'OK' : 'MISSING'}`);
console.log(`Start script binds 0.0.0.0: ${bindsAllInterfacesStart ? 'OK' : 'MISSING'}`);
console.log(`Configured port:            ${port}`);
console.log('Detected local IPv4 addresses:');

const addresses = getLocalIPv4Addresses();
if (addresses.length === 0) {
  console.log('  (none detected - check Wi-Fi/Ethernet connection)');
} else {
  for (const item of addresses) {
    console.log(`  - ${item.interface}: http://${item.address}:${port}`);
  }
}

if (!bindsAllInterfacesDev || !bindsAllInterfacesStart) {
  process.exit(1);
}
