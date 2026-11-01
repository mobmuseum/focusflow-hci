import "server-only";
import { openDatabase, type Database } from "@/lib/server/database-driver";

const globalDb = globalThis as typeof globalThis & {
  focusflowDb?: Database;
};
export function database() {
  if (!globalDb.focusflowDb) {
    globalDb.focusflowDb = openDatabase();
  }
  return globalDb.focusflowDb;
}
