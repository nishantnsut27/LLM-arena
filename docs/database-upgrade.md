# Database baseline and upgrade

The active Prisma migration chain starts with `00000000000000_baseline`. Earlier migration SQL is archived in [migration-history](../prisma/migration-history). The previous chain created the same tables and index more than once.

## Empty database

Point `DATABASE_URL` at the new database and run `pnpm exec prisma migrate deploy`.

## Existing database

Historical answers, measurements, and votes live in PostgreSQL. If a preview uses an empty database, point it at a migrated copy of the existing database to show those results. The schema in Git describes the tables.

1. Back up the deployed database and restore a copy for rehearsal. Point `DATABASE_URL` at the copy. If you use a pooled connection, set `DIRECT_DATABASE_URL` for the Prisma CLI to a direct connection to that same copy.
2. Compare the restored schema with the schema immediately before the baseline. Continue if the diff is empty or only reports removal of the unused `model_response_status` enum. If the enum appears, leave it in the database. Investigate any other differences before continuing.

```sh
git show 7090f04^:prisma/schema.prisma > schema-before-upgrade.prisma
pnpm exec prisma migrate diff --from-config-datasource --to-schema schema-before-upgrade.prisma --exit-code
```

3. Record the existing battle, completed answer, and vote counts. Run the two commands below. The first records the baseline in migration history. The second applies the reliability migration, which creates `GuestTrial` and `ProviderCooldown` and backfills the participant lists on existing votes.

```sh
pnpm exec prisma migrate resolve --applied 00000000000000_baseline
pnpm exec prisma migrate deploy
```

4. Verify that the counts match, historical results appear under **Everyone**, and existing public thread URLs still open. **Just me** includes the votes cast by that account, including on other users’ shared threads. The upgrade converts abandoned legacy streams to failed responses.
5. Run `pnpm check:keys` with the deployment configuration. During the production cutover, pause writes from the pre-upgrade app, check the hosted schema, and run both migration commands against that database before starting the upgraded app. Verify that the homepage returns HTTP 200, then repeat the checks above.

`pnpm test:upgrade` exercises these steps on a populated legacy fixture. Set `ARENA_UPGRADE_TEST_DATABASE_URL` to a separate, empty PostgreSQL database.
