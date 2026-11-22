"use client";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { track } from "@/lib/telemetry";
import {
  MAX_IMPORT_USERS,
  readUserImportFile,
  UserImportError,
  type ImportUser,
  type UserImportIssue,
} from "@/lib/user-import";

async function importRequest(
  action: "preview" | "create",
  users: ImportUser[],
) {
  const response = await fetch("/api/study/researcher/users/import", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify({ action, users }),
    signal: AbortSignal.timeout(60_000),
  });
  const result = (await response.json()) as {
    error?: string;
    issues?: UserImportIssue[];
    created?: number;
  };
  if (!response.ok) {
    if (result.issues?.length) throw new UserImportError(result.issues);
    throw new Error(
      result.error ?? "The import could not be completed. Try again.",
    );
  }
  return result;
}

export function UserImport() {
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<{
    users: ImportUser[];
    format: "csv" | "xlsx";
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [issues, setIssues] = useState<UserImportIssue[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const errorSummary = useRef<HTMLDivElement>(null);

  function reportError(error: unknown) {
    setStatus("");
    setIssues(
      error instanceof UserImportError
        ? error.issues
        : [
            {
              message:
                error instanceof Error && error.name !== "TimeoutError"
                  ? error.message
                  : "The import could not be confirmed. Preview the file again to check which accounts already exist.",
            },
          ],
    );
    requestAnimationFrame(() => errorSummary.current?.focus());
  }

  async function previewFile() {
    if (!file || busy) return;
    setBusy(true);
    setPreview(null);
    setIssues([]);
    setStatus("Checking file and existing accounts…");
    try {
      const parsed = await readUserImportFile(file);
      await importRequest("preview", parsed.users);
      setPreview(parsed);
      setStatus(
        `${parsed.users.length} users ready to create. Review the names and emails below.`,
      );
      track("study_users_import", {
        action: "preview",
        format: parsed.format,
        count: parsed.users.length,
      });
      requestAnimationFrame(() => previewHeading.current?.focus());
    } catch (error) {
      reportError(error);
    } finally {
      setBusy(false);
    }
  }

  async function createUsers() {
    if (!preview || busy) return;
    setBusy(true);
    setIssues([]);
    setStatus("Creating user accounts…");
    try {
      const result = await importRequest("create", preview.users);
      setStatus(
        `${result.created} user accounts created. Share each person's email and password privately so they can sign in.`,
      );
      track("study_users_import", {
        action: "create",
        format: preview.format,
        count: preview.users.length,
      });
      setPreview(null);
      setFile(null);
      if (fileInput.current) {
        fileInput.current.value = "";
        requestAnimationFrame(() => fileInput.current?.focus());
      }
    } catch (error) {
      setPreview(null);
      reportError(error);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section
      className="panel p-6"
      aria-labelledby="user-import-heading"
      aria-busy={busy}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="user-import-heading" className="text-xl font-bold">
          Bulk import users
        </h2>
        <Button asChild variant="outline">
          <a
            href="/templates/users-import.csv"
            download
            onClick={() =>
              track("study_researcher_action", {
                action: "download_users_template",
              })
            }
          >
            Download CSV template
          </a>
        </Button>
      </div>
      <p id="user-import-help" className="mt-3 text-sm text-muted-foreground">
        Upload a CSV (.csv) or Excel (.xlsx) file with name, email and password
        columns. Include up to {MAX_IMPORT_USERS} users in a file no larger than
        1 MB. For Excel, use the first worksheet and format password cells as
        Text. Passwords must contain 10–128 characters and are hidden in the
        preview.
      </p>
      <p className="mt-3 text-sm text-muted-foreground">
        This creates sign-in accounts. Participants join the study through their
        own consent screen before you assign a condition. All rows must pass
        validation; existing accounts are never changed.
      </p>
      <div className="mt-5 flex flex-wrap items-end gap-3">
        <label className="min-w-0 flex-1 text-sm font-semibold">
          User import file
          <input
            ref={fileInput}
            type="file"
            accept=".csv,.xlsx"
            aria-describedby="user-import-help"
            disabled={busy}
            className="field mt-2 w-full file:mr-3 file:rounded-md file:border-0 file:bg-muted file:px-3 file:py-2 file:text-foreground"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setPreview(null);
              setIssues([]);
              setStatus("");
            }}
          />
        </label>
        <Button
          type="button"
          variant="outline"
          disabled={!file || busy}
          onClick={() => void previewFile()}
        >
          Preview users
        </Button>
      </div>
      <p role="status" className="mt-3 text-sm text-secondary">
        {status}
      </p>
      {issues.length > 0 && (
        <div
          ref={errorSummary}
          role="alert"
          tabIndex={-1}
          className="mt-4 rounded-md border border-destructive p-4 text-sm text-destructive"
        >
          <p className="font-semibold">Import needs attention</p>
          <ul className="mt-2 list-disc space-y-1 pl-5">
            {issues.map((issue, index) => (
              <li key={index}>
                {issue.row ? `Row ${issue.row}: ` : ""}
                {issue.message}
              </li>
            ))}
          </ul>
        </div>
      )}
      {preview && (
        <div className="mt-5">
          <h3
            ref={previewHeading}
            tabIndex={-1}
            className="text-lg font-semibold"
          >
            Review user accounts
          </h3>
          <div
            role="region"
            aria-label="User import preview"
            tabIndex={0}
            className="mt-3 max-h-80 overflow-auto rounded-md border"
          >
            <table className="w-full text-left text-sm">
              <caption className="sr-only">
                Names and emails to create. Passwords are hidden.
              </caption>
              <thead>
                <tr className="border-b bg-muted">
                  <th scope="col" className="p-3">
                    Row
                  </th>
                  <th scope="col" className="p-3">
                    Name
                  </th>
                  <th scope="col" className="p-3">
                    Email
                  </th>
                </tr>
              </thead>
              <tbody>
                {preview.users.map((user) => (
                  <tr key={user.row} className="border-b last:border-0">
                    <td className="p-3">{user.row}</td>
                    <td className="break-words p-3">{user.displayName}</td>
                    <td className="break-all p-3">{user.email}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button
              type="button"
              disabled={busy}
              onClick={() => void createUsers()}
            >
              Create {preview.users.length} users
            </Button>
            <Button
              type="button"
              variant="outline"
              disabled={busy}
              onClick={() => {
                setPreview(null);
                setStatus("");
                fileInput.current?.focus();
              }}
            >
              Cancel import
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
