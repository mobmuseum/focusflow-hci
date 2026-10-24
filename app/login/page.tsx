import { redirect } from "next/navigation";
import { getIdentity } from "@/lib/server/auth";
import { LoginForm } from "@/components/login-form";
import { Icon } from "@/components/ui/icon";
export default async function LoginPage() {
  if (await getIdentity()) redirect("/dashboard");
  return (
    <main
      id="main-content"
      tabIndex={-1}
      className="mx-auto grid min-h-screen max-w-6xl items-center gap-12 px-6 py-12 lg:grid-cols-2 lg:px-10"
    >
      <section>
        <div className="mb-14 flex items-center gap-3 text-2xl font-bold text-primary">
          <span className="rounded-xl bg-primary p-2 text-primary-foreground">
            <Icon name="book" />
          </span>
          FocusFlow
        </div>
        <p className="eyebrow text-secondary">A little room to focus</p>
        <h1 className="mt-4 max-w-lg text-4xl font-bold leading-tight sm:text-5xl">
          One passage.
          <br />
          Your own pace.
        </h1>
        <p className="mt-6 max-w-md text-lg leading-relaxed text-muted-foreground">
          Bring your reading here. Adjust the space around it, and take it one
          thought at a time.
        </p>
        <p className="mt-10 flex max-w-md items-start gap-3 text-sm leading-relaxed text-muted-foreground">
          <Icon name="shield" className="mt-1 shrink-0 text-secondary" />
          Documents and preferences stay in this app’s local database. Reading
          text is never included in usage events.
        </p>
      </section>
      <LoginForm />
    </main>
  );
}
