export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { autoClean } = await import('./lib/domains');
    setInterval(() => void autoClean().catch(console.error), 24 * 3600_000).unref();
  }
}
