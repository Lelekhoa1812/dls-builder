"use client";
import { useState } from "react";
import { cn, photoUrl } from "@/lib/utils";

export function PlayerPhoto({ id, name, className, priority }: { id: number; name: string; className?: string; priority?: boolean }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span aria-hidden className={cn("flex items-end justify-center overflow-hidden bg-raised", className)}>
        <svg viewBox="0 0 40 40" className="h-[85%] w-[85%] text-line-strong" fill="currentColor">
          <circle cx="20" cy="14" r="8" />
          <path d="M4 40c1-9 8-14 16-14s15 5 16 14z" />
        </svg>
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={photoUrl(id)}
      alt={name}
      width={96}
      height={96}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      onError={() => setFailed(true)}
      className={cn("object-cover object-top", className)}
    />
  );
}
