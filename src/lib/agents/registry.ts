import "server-only";
import { agent as compare } from "./compare";
import type { AgentId } from "./meta";
import { agent as rewards } from "./rewards";
import { agent as scout } from "./scout";
import type { AgentDef } from "./types";
import { agent as versions } from "./versions";

export const AGENT_DEFS: Record<AgentId, AgentDef> = { scout, compare, versions, rewards };
