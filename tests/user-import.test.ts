import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  MAX_IMPORT_FILE_BYTES,
  MAX_IMPORT_USERS,
  readUserImportFile,
  userImportRows,
  UserImportError,
  validateImportUsers,
} from "@/lib/user-import";

const password = '  private, "passphrase"  ';
const user = {
  row: 2,
  displayName: "Avery",
  email: "avery@example.test",
  password,
};

describe("researcher user spreadsheet import", () => {
  it("reads quoted CSV, BOM, blank rows and CRLF without modifying passwords", async () => {
    const file = new File(
      [
        '\uFEFFEmail,Display Name,Password\r\n AVERY@example.test ,"Avery, Study","  private, ""passphrase""  "\r\n\r\nriley@example.test,Riley,another passphrase\r\n',
      ],
      "users.CSV",
    );
    const result = await readUserImportFile(file);
    expect(result.format).toBe("csv");
    expect(result.users).toEqual([
      { ...user, displayName: "Avery, Study" },
      {
        row: 4,
        displayName: "Riley",
        email: "riley@example.test",
        password: "another passphrase",
      },
    ]);
  });

  it("reads a real Excel workbook with the same validation and password preservation", async () => {
    const bytes = readFileSync(
      new URL("./fixtures/users-import.xlsx", import.meta.url),
    );
    const result = await readUserImportFile(new File([bytes], "users.xlsx"));
    expect(result.format).toBe("xlsx");
    expect(result.users).toEqual([
      {
        row: 2,
        displayName: "Avery Study",
        email: "avery.import@example.test",
        password: "  avery private passphrase  ",
      },
      {
        row: 3,
        displayName: "Riley Study",
        email: "riley.import@example.test",
        password: "riley private passphrase",
      },
    ]);
  });

  it("reports row numbers for invalid values without exposing credential values", () => {
    try {
      userImportRows([
        ["name", "email", "password"],
        ["Avery", "not-an-email", "secret"],
        ["Riley", "riley@example.test", 123456789012],
      ]);
      expect.fail("Expected import validation to fail");
    } catch (error) {
      expect(error).toBeInstanceOf(UserImportError);
      const issues = (error as UserImportError).issues;
      expect(issues.map((issue) => issue.row)).toEqual([2, 2, 3]);
      expect(JSON.stringify(issues)).not.toMatch(
        /not-an-email|secret|123456789012/,
      );
    }
  });

  it("rejects duplicate emails regardless of case or whitespace", () => {
    expect(() =>
      validateImportUsers([
        user,
        { ...user, row: 3, email: " AVERY@EXAMPLE.TEST " },
      ]),
    ).toThrow(UserImportError);
  });

  it("rejects missing, duplicate and privileged columns and extra data", () => {
    for (const header of [
      [],
      ["name", "email"],
      ["email", "email", "password"],
      ["name", "email", "password", "researcher"],
    ])
      expect(() => userImportRows([header])).toThrow(UserImportError);
    expect(() =>
      userImportRows([
        ["name", "email", "password"],
        ["Avery", user.email, password, "admin"],
      ]),
    ).toThrow(UserImportError);
    expect(() =>
      validateImportUsers([{ ...user, condition: "baseline" }]),
    ).toThrow(UserImportError);
  });

  it("enforces nonempty batches and the user limit", () => {
    expect(() => userImportRows([["name", "email", "password"]])).toThrow(
      UserImportError,
    );
    const users = Array.from({ length: MAX_IMPORT_USERS }, (_, index) => ({
      ...user,
      row: index + 2,
      email: `user-${index}@example.test`,
    }));
    expect(validateImportUsers(users)).toHaveLength(MAX_IMPORT_USERS);
    expect(() =>
      validateImportUsers([...users, { ...user, row: 102 }]),
    ).toThrow(UserImportError);
  });

  it("rejects oversized, unsupported and malformed files with safe errors", async () => {
    for (const file of [
      new File([new Uint8Array(MAX_IMPORT_FILE_BYTES + 1)], "users.csv"),
      new File(["anything"], "users.xls"),
      new File(['name,email,password\n"unclosed'], "users.csv"),
      new File(["not an Excel workbook"], "users.xlsx"),
    ])
      await expect(readUserImportFile(file)).rejects.toBeInstanceOf(
        UserImportError,
      );
  });
});
