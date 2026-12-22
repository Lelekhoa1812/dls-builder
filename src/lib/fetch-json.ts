/** Browser fetch with a deadline and a readable error. Throws an Error whose message can be shown to the user. */
export async function fetchJson<T>(url: string, init: RequestInit & { timeoutMs?: number } = {}): Promise<T> {
  const { timeoutMs = 15_000, signal, ...rest } = init;
  const deadline = AbortSignal.timeout(timeoutMs);
  let res: Response;
  try {
    res = await fetch(url, { ...rest, signal: signal ? AbortSignal.any([signal, deadline]) : deadline });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new Error(deadline.aborted ? "The server took too long to answer. Try again." : "Couldn't reach the server. Check your connection and try again.");
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok) throw new Error(data?.error ?? "Something went wrong. Try again in a moment.");
  if (data === null) throw new Error("The server sent an answer this page couldn't read. Try again.");
  return data;
}
export const sendJson = <T>(url: string, method: "POST" | "PATCH" | "DELETE", body?: unknown) =>
  fetchJson<T>(url, { method, ...(body === undefined ? {} : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }) });
export const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong. Try again in a moment.");
