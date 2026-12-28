export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { autoClean } = await import('./lib/domains');
    const { startGuard } = await import('./lib/abuse-guard');
    startGuard();
    setInterval(() => void autoClean().catch(console.error), 24 * 3600_000).unref();
  }
}
