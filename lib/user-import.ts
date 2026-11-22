import { z } from "zod";

export const MAX_IMPORT_USERS = 100;
export const MAX_IMPORT_FILE_BYTES = 1024 * 1024;

export const importUserSchema = z
  .object({
    row: z.number().int().min(2).max(1_000_000),
    displayName: z.string().trim().min(1).max(60),
    email: z.string().trim().email().max(254).toLowerCase(),
    password: z.string().min(10).max(128),
  })
  .strict();
export const importUsersSchema = z
  .array(importUserSchema)
  .min(1)
  .max(MAX_IMPORT_USERS)
  .superRefine((users, context) => {
    const seen = new Set<string>();
    for (const [index, user] of users.entries()) {
      if (seen.has(user.email))
        context.addIssue({
          code: "custom",
          path: [index, "email"],
          message: "This email appears more than once in the file.",
        });
      seen.add(user.email);
    }
  });

export type ImportUser = z.infer<typeof importUserSchema>;
export type UserImportIssue = { row?: number; message: string };
export class UserImportError extends Error {
  constructor(public issues: UserImportIssue[]) {
    super("Fix the import errors and preview the file again.");
  }
}

/** Fixed messages only: never include passwords or raw parser/Zod errors. */
export function validateImportUsers(input: unknown): ImportUser[] {
  if (
    !Array.isArray(input) ||
    input.length < 1 ||
    input.length > MAX_IMPORT_USERS
  )
    throw new UserImportError([
      { message: `Include between 1 and ${MAX_IMPORT_USERS} users.` },
    ]);
  const result = importUsersSchema.safeParse(input);
  if (result.success) return result.data;
  const issues = result.error.issues.map((issue): UserImportIssue => {
    const index = issue.path[0];
    const row =
      typeof index === "number" && Array.isArray(input)
        ? (input[index] as { row?: unknown } | undefined)?.row
        : undefined;
    const field = issue.path[1];
    const message =
      issue.code === "custom"
        ? "This email appears more than once in the file."
        : field === "displayName"
          ? "Name must be text between 1 and 60 characters."
          : field === "email"
            ? "Enter a valid email address (up to 254 characters)."
            : field === "password"
              ? "Password must be text between 10 and 128 characters."
              : typeof index === "number"
                ? "Use only row, displayName, email and password for each user."
                : `Include between 1 and ${MAX_IMPORT_USERS} users.`;
    return {
      ...(typeof row === "number" && Number.isInteger(row) && row >= 2
        ? { row }
        : {}),
      message,
    };
  });
  throw new UserImportError(issues);
}

export function userImportRows(rows: unknown[][]): ImportUser[] {
  const header = rows[0];
  const columns = header?.map((cell) =>
    typeof cell === "string"
      ? cell
          .replace(/^\uFEFF/, "")
          .trim()
          .toLowerCase()
          .replace(/[ _]/g, "")
      : "",
  );
  if (
    !columns ||
    columns.length !== 3 ||
    columns.filter((column) => column === "name" || column === "displayname")
      .length !== 1 ||
    !columns.includes("email") ||
    !columns.includes("password")
  )
    throw new UserImportError([
      {
        message:
          "The first row must contain exactly name, email and password columns (in any order).",
      },
    ]);
  const users: unknown[] = [];
  const issues: UserImportIssue[] = [];
  for (const [index, cells] of rows.slice(1).entries()) {
    if (cells.every((cell) => cell == null || cell === "")) continue;
    const row = index + 2;
    if (cells.length > 3) {
      issues.push({ row, message: "This row has more than three columns." });
      continue;
    }
    const value = (column: string) => cells[columns.indexOf(column)] ?? "";
    users.push({
      row,
      displayName: value(columns.includes("name") ? "name" : "displayname"),
      email: value("email"),
      password: value("password"),
    });
  }
  if (issues.length) throw new UserImportError(issues);
  return validateImportUsers(users);
}

/** Parse locally; credentials stay in memory and are sent only to the researcher API. */
export async function readUserImportFile(file: File): Promise<{
  users: ImportUser[];
  format: "csv" | "xlsx";
}> {
  if (file.size > MAX_IMPORT_FILE_BYTES)
    throw new UserImportError([
      { message: "Choose a file no larger than 1 MB." },
    ]);
  const extension = file.name.split(".").pop()?.toLowerCase();
  if (extension !== "csv" && extension !== "xlsx")
    throw new UserImportError([
      {
        message:
          "Choose a CSV (.csv) or Excel (.xlsx) file. Save older .xls files as .xlsx first.",
      },
    ]);
  let rows: unknown[][];
  try {
    if (extension === "csv") {
      const { parse } = await import("csv-parse/browser/esm/sync");
      rows = parse(await file.text(), {
        bom: true,
        relax_column_count: true,
        max_record_size: 10_000,
      }) as unknown[][];
    } else {
      const { readSheet } = await import("read-excel-file/universal");
      rows = await readSheet(file, { trim: false });
    }
  } catch {
    throw new UserImportError([
      {
        message:
          "The file could not be read. Check its format and save it again.",
      },
    ]);
  }
  return { users: userImportRows(rows), format: extension };
}
