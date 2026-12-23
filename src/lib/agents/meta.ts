/** What the browser needs to know about each page agent. No server code here: the dock imports it. */
export type AgentId = "scout" | "compare" | "versions" | "rewards";

export type AgentMeta = { id: AgentId; title: string; intro: string; match: (path: string) => boolean; suggestions: (path: string, search: URLSearchParams) => string[] };

export const AGENTS: AgentMeta[] = [
  {
    id: "scout",
    title: "Scout",
    intro: "Tell me the kind of player you need and I'll find them.",
    match: (p) => p === "/players" || /^\/(clubs|nations)(\/|$)/.test(p),
    suggestions: (p) =>
      /^\/(clubs|nations)\//.test(p)
        ? ["Who are the best players here?", "Where is this squad weakest?", "Best young players here"]
        : ["Fast wingers under 80 overall", "Young centre backs with room to grow", "A tall striker who can finish", "Help me decide what I need"],
  },
  {
    id: "compare",
    title: "Compare analyst",
    intro: "I'll tell you who is better, at what, and why.",
    match: (p) => p === "/compare",
    suggestions: (_, s) => (s.get("ids") ? ["Who should I pick?", "Who is better going forward?", "Find a cheaper alternative"] : ["Compare Nico Williams and Rodrigo de Paul", "Help me pick two players to compare"]),
  },
  {
    id: "versions",
    title: "Update analyst",
    intro: "Ask me what a game update changed.",
    match: (p) => /^\/versions(\/|$)/.test(p),
    suggestions: () => ["What changed in the latest update?", "Who rose the most?", "Who got worse?"],
  },
  {
    id: "rewards",
    title: "Rewards guide",
    intro: "Ask me what is running now and what is worth playing for.",
    match: (p) => /^\/seasons(\/|$)/.test(p),
    suggestions: () => ["What is live right now?", "What is worth playing for?", "What do I get from the season pass?"],
  },
];

export const agentFor = (path: string) => AGENTS.find((a) => a.match(path)) ?? null;
