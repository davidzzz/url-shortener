import { createApp } from "./adapters/http/app";
import { closeServerGracefully } from "./adapters/http/gracefulShutdown";
import { InMemoryLinkRepository } from "./adapters/repositories/inMemoryLinkRepository";
import { startExpirationSweep } from "./services/expirationSweep";

const port = 3000;
const repository = new InMemoryLinkRepository();
startExpirationSweep(repository);
const app = createApp(repository);

const server = app.listen(port);
let shuttingDown = false;

function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  void closeServerGracefully(server).catch(() => {
    process.stderr.write('{"error_code":"INTERNAL_ERROR"}\n');
    process.exitCode = 1;
  });
}

process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);
