// Home route (/). Renders the single-page research workspace; the ?view= query selects the section.
import { Suspense } from "react";
import { connection } from "next/server";
import ResearchApp from "./_components/research-app";

export default async function Home() {
  await connection();
  return <Suspense fallback={<main className="boot">Opening research workspace…</main>}><ResearchApp readOnly={Boolean(process.env.VERCEL)} /></Suspense>;
}
