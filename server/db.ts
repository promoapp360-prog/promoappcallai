import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import * as schema from "../shared/schema.js";
import { config } from "./config.js";

// Pool piccolo: l'hosting ha 0,5 GiB di RAM.
export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 5 });
export const db = drizzle(pool, { schema });
