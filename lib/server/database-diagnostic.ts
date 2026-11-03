const messages = {
  DATABASE_UNAVAILABLE:
    "The database connection or query timed out. Check the pooler connection, network and project status, then retry.",
  SELF_SIGNED_CERT_IN_CHAIN:
    "The database certificate is not trusted. Check DATABASE_SSL_CA and the current Supabase root CA certificate.",
  DEPTH_ZERO_SELF_SIGNED_CERT:
    "The database certificate is not trusted. Configure the database root CA in DATABASE_SSL_CA.",
  UNABLE_TO_VERIFY_LEAF_SIGNATURE:
    "The database certificate chain could not be verified. Check DATABASE_SSL_CA.",
  UNABLE_TO_GET_ISSUER_CERT_LOCALLY:
    "The database root CA is missing. Check DATABASE_SSL_CA.",
  ERR_TLS_CERT_ALTNAME_INVALID:
    "The database certificate does not match the host. Copy the exact host from Supabase Connect.",
  CERT_HAS_EXPIRED:
    "A database certificate has expired. Check the current Supabase certificate and DATABASE_SSL_CA.",
  ERR_INVALID_URL:
    "DATABASE_URL is invalid. Copy the pooler URI and percent-encode only the password.",
  "28P01":
    "Database authentication failed. Verify the database password, pooler username and password encoding.",
  "42P01":
    "A required table is missing. Run all pending files in supabase/migrations in the Supabase SQL Editor, in filename order.",
  "42703":
    "A required column is missing. Check the FocusFlow schema migration in the configured database.",
  "42501":
    "The database account cannot access the app tables. Check the database role and migration permissions.",
  ENOTFOUND:
    "The database host could not be resolved. Verify the pooler host and DNS connection.",
  EAI_AGAIN:
    "Database DNS lookup temporarily failed. Check the network and retry.",
  ECONNREFUSED:
    "The database refused the connection. Check the pooler host, port and project status.",
  ETIMEDOUT:
    "The database connection timed out. Check network restrictions and project status.",
  CONNECT_TIMEOUT:
    "The database connection timed out. Check network restrictions and project status.",
  EACCES:
    "The local environment blocked access. Check network and filesystem permissions.",
  EPERM:
    "The local environment blocked access. Check network and filesystem permissions.",
} as const;

/** Never return provider messages, query text, connection URLs or parameters. */
export function databaseDiagnostic(error: unknown) {
  const code =
    error && typeof error === "object" && "code" in error
      ? error.code
      : undefined;
  if (typeof code === "string" && Object.hasOwn(messages, code))
    return { code, message: messages[code as keyof typeof messages] };
  return {
    code: "UNKNOWN",
    message:
      "Check DATABASE_URL, TLS, network access and the FocusFlow migration.",
  };
}
