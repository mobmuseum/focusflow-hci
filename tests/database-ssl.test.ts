import { X509Certificate } from "node:crypto";
import { expect, it } from "vitest";
import { databaseSsl } from "@/lib/server/database-ssl";
import { supabaseRootCa } from "@/lib/server/supabase-ca";
import { databaseDiagnostic } from "@/lib/server/database-diagnostic";

it("uses the verified public Supabase CA for hosted database and pooler connections", () => {
  const certificate = new X509Certificate(supabaseRootCa);
  expect(certificate.ca).toBe(true);
  expect(certificate.verify(certificate.publicKey)).toBe(true);
  expect(certificate.fingerprint256).toBe(
    "80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA",
  );
  expect(Date.parse(certificate.validTo)).toBeGreaterThan(Date.now());
  for (const host of [
    "aws-0-eu-west-1.pooler.supabase.com",
    "db.exampleproject.supabase.co",
  ]) {
    const options = databaseSsl(`postgresql://test:test@${host}:6543/postgres`);
    expect(options).toEqual({ rejectUnauthorized: true, ca: supabaseRootCa });
    // Node retains its default hostname verification.
    expect(options.checkServerIdentity).toBeUndefined();
  }
});

it("keeps other database hosts on system trust and permits an explicit CA override", () => {
  for (const host of [
    "database.example.com",
    "pooler.supabase.com.attacker.example",
    "db.project.supabase.co.attacker.example",
  ]) {
    expect(databaseSsl(`postgresql://test:test@${host}/postgres`)).toEqual({
      rejectUnauthorized: true,
    });
  }
  expect(
    databaseSsl(
      "postgresql://test:test@aws-0-eu-west-1.pooler.supabase.com/postgres",
      "custom\\nCA",
    ),
  ).toEqual({ rejectUnauthorized: true, ca: "custom\nCA" });
});

it("reports actionable database error codes without disclosing error contents", () => {
  for (const code of [
    "SELF_SIGNED_CERT_IN_CHAIN",
    "28P01",
    "42P01",
    "42703",
    "EACCES",
  ]) {
    const diagnostic = databaseDiagnostic({
      code,
      message: "private-password and private-document",
      query: "private-document",
      parameters: ["private-password"],
    });
    expect(diagnostic.code).toBe(code);
    expect(diagnostic.message.length).toBeGreaterThan(20);
    expect(JSON.stringify(diagnostic)).not.toMatch(
      /private-password|private-document/,
    );
  }
  expect(
    databaseDiagnostic({
      code: "private-password",
      message: "private-document",
    }).code,
  ).toBe("UNKNOWN");
  expect(databaseDiagnostic(null).code).toBe("UNKNOWN");
});
