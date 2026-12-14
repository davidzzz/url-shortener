import { createApp } from "./adapters/http/app";
import { InMemoryLinkRepository } from "./adapters/repositories/inMemoryLinkRepository";
import { startExpirationSweep } from "./services/expirationSweep";

const port = 3000;
const repository = new InMemoryLinkRepository();
startExpirationSweep(repository);
const app = createApp(repository);

app.listen(port, () => {
  process.stdout.write(`Listening on http://localhost:${port}\n`);
});
