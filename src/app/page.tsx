import { connection } from "next/server";
import ClientDynamicTTS from "@/components/ClientDynamicTTS";

export default async function Page() {
  // Check configuration at request time, including for prebuilt deployments.
  await connection();
  return (
    <ClientDynamicTTS shortLinksEnabled={Boolean(process.env.POSTGRES_URL)} />
  );
}
