const net = require('net');
const { spawn } = require('child_process');

const HOST = process.env.HOST || '0.0.0.0';
const START = Number(process.env.PORT) || 30000;

function isFree(port) {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.once('error', () => resolve(false));
    s.listen(port, HOST, () => s.close(() => resolve(true)));
  });
}

// Rahasia panel hanya boleh dibaca pemiliknya
const fs = require('fs');
const path = require('path');
const data = path.resolve(process.env.PANEL_DATA_DIR || 'data');
const secrets = ['.env', ...(fs.existsSync(data) ? fs.readdirSync(data).map((f) => path.join(data, f)) : [])];
for (const f of secrets) if (fs.existsSync(f) && fs.statSync(f).isFile()) fs.chmodSync(f, 0o600);

(async () => {
  let port = START;
  while (port < START + 100 && !(await isFree(port))) port++;
  if (port >= START + 100) {
    console.error(`Tidak ada port kosong di ${START}-${START + 99}`);
    process.exit(1);
  }
  if (port !== START) console.log(`Port ${START} terpakai, pindah ke ${port}`);
  console.log(`Panel: http://IP_VPS:${port}`);

  const child = spawn(
    process.execPath,
    [require.resolve('next/dist/bin/next'), 'start', '-H', HOST, '-p', String(port)],
    { stdio: 'inherit', env: { ...process.env, PORT: String(port) } }
  );
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => child.kill(sig));
  child.on('exit', (code) => process.exit(code ?? 0));
})();
