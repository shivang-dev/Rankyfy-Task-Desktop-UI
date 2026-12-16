import { request } from "./api";

/** Whom to ask when a plan or a permission stops someone, the nearest first. */

export interface HelpLevel {
  key: "team_leader" | "management" | "owner";
  name: string;
  people: Array<{ name: string; role: string; email: string }>;
}

/** Levels without anyone are left out. The Account Owner gets none. */
export const whoCanHelp = async () => (await request<{ levels: HelpLevel[] }>("GET", "/agency/who-can-help")).levels;
