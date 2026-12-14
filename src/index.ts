import { createApp } from "./adapters/http/app";
import { InMemoryLinkRepository } from "./adapters/repositories/inMemoryLinkRepository";

const port = 3000;
const app = createApp(new InMemoryLinkRepository());

app.listen(port, () => {
  process.stdout.write(`Listening on http://localhost:${port}\n`);
});
