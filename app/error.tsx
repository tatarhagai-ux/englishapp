"use client";

import { useEffect } from "react";

/** A screen crashed. His data is in storage, so trying again or going Home is safe. */
export default function ErrorPage({ error, reset }: { error: Error; reset: () => void }) {
  useEffect(() => console.error(error), [error]);
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-black">Something broke on this screen</h1>
      <p className="text-dim">Your conversations and progress are saved.</p>
      <button type="button" onClick={reset} className="btn-3d btn-go py-3.5">
        Try again
      </button>
      {/* A full load on purpose: it clears whatever state caused the crash. */}
      <button type="button" onClick={() => window.location.assign("/")} className="btn-3d btn-ghost py-3.5">
        Go to Home
      </button>
    </main>
  );
}
