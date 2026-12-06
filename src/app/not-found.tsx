import Link from "next/link";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-xl flex-col items-center px-4 py-24 text-center">
      <p className="font-display text-8xl font-bold leading-none text-accent">404</p>
      <h1 className="mt-4 font-display text-3xl font-bold uppercase">Off the pitch</h1>
      <p className="mt-2 text-ink-2">That page, player or squad doesn&apos;t exist. It may have been removed in a game update, or the link is incomplete.</p>
      <div className="mt-6 flex gap-2">
        <Link href="/players" className="flex h-10 items-center rounded-lg bg-accent px-4 font-semibold text-accent-ink">Search players</Link>
        <Link href="/" className="flex h-10 items-center rounded-lg border border-line-strong px-4 font-semibold hover:bg-hover">Home</Link>
      </div>
    </div>
  );
}
