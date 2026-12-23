import type { ToolSet } from "ai";

/** The page the user is on when they send a message. `search` is the query string without "?". */
export type AgentContext = { path: string; search: string };

/**
 * What a tool result may carry for the dock to draw. Everything here comes from the database, so the user never depends
 * on the model to copy a name or a number correctly. Extra fields are for the model only.
 */
export type AgentView = {
  /** A page on this site that shows the result. Must start with a single "/". */
  href?: string;
  hrefLabel?: string;
  /** Go to `href` straight away, for results the page itself should show. */
  navigate?: boolean;
  players?: { id: number; name: string; pos: string; ovr: number; note?: string }[];
  /** Label and value rows. */
  facts?: [string, string][];
  /** Tappable things the user might say next, at most four, written as the user would say them. */
  replies?: string[];
  error?: string;
};

export type AgentDef = {
  instructions: string;
  tools: (ctx: AgentContext) => ToolSet;
  /** Real data about the current page, put into the instructions on every request. */
  context: (ctx: AgentContext) => Promise<string>;
};
