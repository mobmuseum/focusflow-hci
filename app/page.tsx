import { redirect } from "next/navigation";
import { getIdentity } from "@/lib/server/auth";
export default async function Home() {
  redirect((await getIdentity()) ? "/dashboard" : "/login");
}
