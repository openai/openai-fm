import { connection } from "next/server";
import { hostedEnabled } from "@/hosted/policy";
import ClientDynamicTTS from "@/components/ClientDynamicTTS";
import { snippetSources } from "@/lib/snippetSources";

export default async function Page() {
  // Check configuration at request time, including for prebuilt deployments.
  await connection();
  return (
    <ClientDynamicTTS
      hosted={hostedEnabled()}
      shortLinksEnabled={Boolean(process.env.POSTGRES_URL)}
      snippets={snippetSources}
    />
  );
}
