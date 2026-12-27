export async function register() {
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    const { ensureBootstrappedOnce } = await import('./lib/utils/bootstrap.js');
    try {
      const result = await ensureBootstrappedOnce();
      if (result?.dailyBackup?.created) {
        console.log(
          `[startup] Daily backup created: ${result.dailyBackup.backup.backupId}`
        );
      }
    } catch (error) {
      console.error('[startup] System bootstrap failed:', error.message);
      if (error && error.code === 'INSTANCE_ALREADY_RUNNING') {
        throw error;
      }
    }
  }
}
