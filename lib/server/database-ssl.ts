import type { ConnectionOptions } from "node:tls";
import { supabaseRootCa } from "./supabase-ca.ts";

/** Trust Supabase's public CA only for Supabase-managed database hosts. */
export function databaseSsl(
  url: string,
  configuredCa?: string,
): ConnectionOptions {
  const hostname = new URL(url).hostname.toLowerCase();
  const supabase =
    hostname.endsWith(".pooler.supabase.com") ||
    /^db\.[a-z0-9]+\.supabase\.co$/.test(hostname);
  const ca = configuredCa?.trim()
    ? configuredCa.replace(/\\n/g, "\n")
    : supabase
      ? supabaseRootCa
      : undefined;
  return { rejectUnauthorized: true, ...(ca && { ca }) };
}
