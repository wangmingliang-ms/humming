import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

function appDatabasePath(env?: Readonly<Record<string, string>>): string {
  return join(
    env?.COPILOT_HOME || process.env.COPILOT_HOME || join(homedir(), ".copilot"),
    "data.db",
  );
}

/** Read the title shown by the desktop app for this exact Copilot session. */
export async function readCopilotAppTitle(
  sessionId: string,
  env?: Readonly<Record<string, string>>,
): Promise<string | undefined> {
  const file = appDatabasePath(env);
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

/** Update only an existing desktop session. CLI-only sessions have no App row. */
export async function renameCopilotAppSession(
  sessionId: string,
  title: string,
  env?: Readonly<Record<string, string>>,
): Promise<string | undefined> {
  const file = appDatabasePath(env);
  if (!existsSync(file)) return undefined;
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(file, { timeout: 0 });
  try {
    const row = db
      .prepare("UPDATE sessions SET title = ? WHERE id = ? RETURNING title")
      .get(title, sessionId);
    return typeof row?.title === "string" ? row.title : undefined;
  } finally {
    db.close();
  }
}
