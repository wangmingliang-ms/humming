import { expect, it } from "vitest";
import { buildSessionProfileFooter } from "./profile-footer.js";

it("shows reasoning effort instead of approval policy in the Response footer", () => {
  const footer = buildSessionProfileFooter({
    agent: "codex",
    mode: "Full access",
    model: "GPT",
    permission: "Auto approve",
    reasoningEffort: "high",
  });
  expect(footer).toMatchObject({
    content: '<font color="grey">Agent: codex · Mode: Full access · Model: GPT [high]</font>',
  });
  expect(JSON.stringify(footer)).not.toContain("Permission:");
});

it("shows an unavailable value for Agents that do not report reasoning effort", () => {
  expect(
    buildSessionProfileFooter({
      agent: "mock",
      mode: "—",
      model: "—",
      permission: "Ask approvals",
    }),
  ).toMatchObject({ content: '<font color="grey">Agent: mock · Mode: — · Model: —</font>' });
});
