import { requirePageIdentity } from "@/lib/server/auth";
import { Icon } from "@/components/ui/icon";
export default async function Dashboard() {
  const identity = await requirePageIdentity();
  return <main id="main-content" className="mx-auto max-w-6xl px-4 py-10 sm:px-8"><section className="panel px-6 py-8 sm:p-10"><p className="eyebrow flex items-center gap-2 text-secondary"><Icon name="sun" />A calm place to begin</p><h1 className="mt-4 text-3xl font-bold">Welcome, {identity.displayName}.</h1><p className="mt-3 max-w-xl text-lg text-muted-foreground">Your reading, at a pace that works for you.</p></section><section className="panel mt-8 flex flex-col items-center px-6 py-14 text-center"><Icon name="book" className="mb-4 h-8 w-8 text-primary" /><h2 className="text-xl font-bold">Your reading space is ready</h2><p className="mt-2 text-muted-foreground">Documents you import will appear here.</p></section></main>;
}
