import './env.js';
import { buildApp } from './app.js';

async function main(): Promise<void> {
  const port = Number(process.env.PORT ?? 8080);
  const host = process.env.HOST ?? '0.0.0.0';

  const built = await buildApp({ logger: true });

  const shutdown = async (signal: string): Promise<void> => {
    console.log(`[gateway-server] Received ${signal}, shutting down gracefully...`);
    await built.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));

  await built.app.listen({ port, host });
  console.log(`[gateway-server] AI Gateway TS listening on http://${host}:${port}`);
  console.log(`[gateway-server] Swagger UI available at http://127.0.0.1:${port}/swagger-ui/`);
}

main().catch((err: unknown) => {
  console.error('[gateway-server] Fatal startup error:', err);
  process.exit(1);
});
