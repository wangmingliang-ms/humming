import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** Read the title shown by the desktop app for this exact Copilot session. */
export async function readCopilotAppTitle(
  sessionId: string,
  env?: Readonly<Record<string, string>>,
): Promise<string | undefined> {
  const home = env?.COPILOT_HOME || process.env.COPILOT_HOME || join(homedir(), ".copilot");
  const file = join(home, "data.db");
  if (!existsSync(file)) return undefined;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file, { readOnly: true, timeout: 0 });
  try {
    const row = db.prepare("SELECT title FROM sessions WHERE id = ?").get(sessionId);
    return typeof row?.title === "string" ? row.title : undefined;
  } finally {
    db.close();
  }
}
