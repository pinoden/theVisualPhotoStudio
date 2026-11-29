/**
 * Put the old website's seasonal setups into Admin → Seasonal setups (src/server/old-setups.ts; question 101), with
 * the pictures it showed for each, which scripts/import-old-site-photos.ts brought into the media library. A database
 * that has a setup already is left as it is.
 *
 *   npx tsx scripts/import-old-setups.ts [--as owner@address]
 *
 * Which database: DATABASE_URL when it is set (staging, production), otherwise the local one in
 * web/.data/<PGLITE_DATA_NAME or pglite>, which no running server may have open. Who adds them: --as, which must be
 * one of OWNER_EMAILS when that is set.
 */
import { randomUUID } from "node:crypto";
import { getDb } from "../src/db/client";
import { importOldSetups } from "../src/server/old-setups";

async function main() {
  const args = process.argv.slice(2);
  const owners = (process.env.OWNER_EMAILS ?? "").split(",").map((email) => email.trim().toLowerCase()).filter(Boolean);
  const as = (args.includes("--as") ? args[args.indexOf("--as") + 1] : owners[0])?.trim().toLowerCase();
  if (!as || !as.includes("@")) {
    console.error("Say who adds the setups: --as owner@address (or set OWNER_EMAILS).");
    process.exit(1);
  }
  if (owners.length > 0 && !owners.includes(as)) {
    console.error(`${as} is not one of OWNER_EMAILS: only an owner changes the seasonal setups.`);
    process.exit(1);
  }
  const where = process.env.DATABASE_URL ? "the database in DATABASE_URL" : `the local database web/.data/${process.env.PGLITE_DATA_NAME || "pglite"}`;
  console.log(`Adding the old website's seasonal setups to ${where}, as ${as}.`);
  const db = await getDb();
  for (const line of await importOldSetups(db, { id: randomUUID(), email: as, name: as, role: "owner" })) console.log(`  ${line}`);
  process.exit(0);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
