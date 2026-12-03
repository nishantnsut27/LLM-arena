# Database baseline and upgrade

The active Prisma migration chain starts with `00000000000000_baseline`. Earlier migration SQL is archived in [migration-history](../prisma/migration-history). The previous chain created the same tables and index more than once.

## Empty database

Point `DATABASE_URL` at the new database and run `pnpm exec prisma migrate deploy`.

## Existing deployment

1. Back up the deployed database and restore a copy for rehearsal. Point `DATABASE_URL` at the copy.
2. Save `prisma/schema.prisma` from the pre-upgrade release as `schema-before-upgrade.prisma`. Run `pnpm exec prisma migrate diff --from-config-datasource --to-schema schema-before-upgrade.prisma --exit-code`. Resolve any differences on the copy before baselining.
3. Run the two commands below on the copy. Verify that thread and vote counts match, existing public thread URLs still open, and the new schema supports guest and signed-in battles.
4. Set the five OpenRouter variables and run `pnpm check:keys` against the deployment configuration. Repeat the schema check and apply the commands to the hosted database during the release, then deploy the new app.

```sh
pnpm exec prisma migrate resolve --applied 00000000000000_baseline
pnpm exec prisma migrate deploy
```

The upgrade preserves existing thread visibility, converts abandoned legacy streams to failed responses, and records each legacy vote’s participant list from the completed responses stored at migration time. Copies created after this upgrade are marked as imported.
