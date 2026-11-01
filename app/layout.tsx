import type { Metadata } from "next";
import { getIdentity } from "@/lib/server/auth";
import { repository } from "@/lib/server/repository";
import { conditionPolicy } from "@/lib/condition";
import "./globals.css";
export const metadata: Metadata = {
  title: {
    default: "FocusFlow — A little room to focus",
    template: "%s · FocusFlow",
  },
  description: "A calm reading space with reading tools you control.",
};
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const identity = await getIdentity();
  const theme =
    identity && conditionPolicy(identity.participant.condition).typography
      ? (await repository.settings(identity.userId)).theme
      : "light";
  return (
    <html lang="en" data-theme={theme} suppressHydrationWarning>
      <body>
        <a
          href="#main-content"
          className="fixed left-4 top-4 z-[100] -translate-y-24 rounded-md bg-primary px-4 py-3 text-primary-foreground focus:translate-y-0"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
