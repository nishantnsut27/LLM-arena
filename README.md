# LLM Arena

Send one prompt to as many as three language models. Compare live answers, latency, and token usage, then vote for the best response.

[Live Arena](https://llmarena.nishantraj.tech/) · [Rating methodology](docs/arena-ratings.md)

## One-minute demo

1. Open the Arena. Pick two or three models and send a prompt as a guest.
2. Watch each card stream independently. Once the cards settle, pick a winner from the completed answers.
3. Open the leaderboard to see the vote reflected in the standings. Signing in saves the guest battle to your account and lets you continue it.

Visit `/sample` for a read-only walkthrough with two completed answers and one interrupted provider. The answers and timings there are simulated.

## Architecture

```mermaid
flowchart LR
    UI["Next.js Arena"] --> Actions["Server actions"]
    Actions --> DB[("PostgreSQL")]
    UI -->|"One stream per selected model"| Chat["Chat route"]
    Chat -->|"Atomic response claim"| DB
    Chat --> Limits["Arcjet request checks"]
    Chat --> Keys["Five ordered OpenRouter key slots"]
    Keys --> Model["Selected free model"]
    Chat -->|"Save outcome, then finish stream"| DB
    DB --> Board["Elo leaderboard and comparison"]
```

- Clerk accounts own saved battles. A server-issued browser cookie tracks one guest prompt. The original tab holds the guest vote permission, so a full refresh requires sign-in for an unused vote. New threads start private and can be shared by their signed-in owner.
- One atomic claim starts each model response. The server rebuilds that model’s conversation from saved turns and persists the result before the browser receives a successful completion.
- OpenRouter key slots are tried in order when a key is missing or rejected before answer text streams. Shared rate limits use the provider’s retry window. Configure all five keys in the same OpenRouter account. [OpenRouter limits](https://openrouter.ai/docs/api_reference/limits)

## Run locally

Use Node 24, pnpm 10.18.3, PostgreSQL, and credentials for Clerk, OpenRouter, and Arcjet.

```sh
pnpm install --frozen-lockfile
cp .env.example .env
```

Fill the Clerk values, `ARCJET_KEY`, and `OPENROUTER_API_KEY_1` through `OPENROUTER_API_KEY_5`. Set `DATABASE_URL` to a database created for the project.

```sh
pnpm check:keys
pnpm exec prisma migrate deploy
pnpm dev
```

Open [localhost:3000](http://localhost:3000). For an existing deployment, follow the [baseline upgrade steps](docs/database-upgrade.md) on a database copy before applying the migration to the hosted database.

## Verify and measure

```sh
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm benchmark
```

`pnpm test:db` uses `ARENA_TEST_DATABASE_URL` and expects a disposable PostgreSQL database initialized with `pnpm exec prisma migrate deploy`. `pnpm test:upgrade` uses a separate empty database at `ARENA_UPGRADE_TEST_DATABASE_URL` to verify that baselining preserves historical answers, votes, and public links. CI runs both checks.

The benchmark consumes the same three simulated provider streams in serial and in parallel. Across five local runs per mode on Node 24, median time to the last answer was **1,509 ms serial** and **701 ms parallel**. The script uses fixed synthetic delays to measure orchestration independently of live provider latency.

## License

[MIT](LICENSE)
