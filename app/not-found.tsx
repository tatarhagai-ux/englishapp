import Link from "next/link";

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center gap-4 px-6">
      <h1 className="text-3xl font-black">This page isn&apos;t here</h1>
      <p className="text-dim">The link may be old. Everything you&apos;ve done is still saved.</p>
      <Link href="/" className="btn-3d btn-go py-3.5 text-center">
        Go to Home
      </Link>
    </main>
  );
}
