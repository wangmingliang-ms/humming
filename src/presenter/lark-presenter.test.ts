import { describe, expect, it, vi } from "vitest";
import {
  COMMAND_RESULT_BODY_BYTE_LIMIT,
  LarkCardPresenter,
  NOTICE_BODY_BYTE_LIMIT,
} from "./lark-presenter.js";
import { CARD_MARKDOWN_ROTATION_BYTE_LIMIT, utf8ByteLength } from "./card-text-budget.js";
import type { LarkLogger } from "../logger/logger.js";
import type { LarkHttpClient } from "../lark/lark-http.js";
import type {
  ActionToken,
  ConversationCardView,
  PermissionToken,
  PromptToken,
  SegmentToken,
} from "./conversation-card-view.js";
import type { PermissionCardView } from "./presenter.js";

interface CardElement {
  tag?: string;
  content?: string;
  elements?: CardElement[];
  expanded?: boolean;
  header?: {
    title?: { content?: string };
    icon?: { tag?: string; img_key?: string; token?: string };
    icon_position?: string;
  };
  text?: { content?: string };
  behaviors?: { type?: string; value?: Record<string, unknown> }[];
}

interface CardWithConfig {
  config?: { summary?: { content?: string } };
  header?: { title?: { content?: string }; template?: string };
  body?: { elements?: CardElement[] };
}

interface ReplyCardCall {
  card: CardWithConfig;
  opts?: { replyInThread?: boolean };
}

const logger: LarkLogger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
  child: () => logger,
};

function makePresenter(
  captured: CardWithConfig[],
  calls: ReplyCardCall[] = [],
  overrides: Partial<Pick<LarkHttpClient, "uploadImage">> = {},
): LarkCardPresenter {
  const http = {
    replyCard: async (
      _messageId: string,
      card: object,
      opts?: { replyInThread?: boolean },
    ): Promise<string> => {
      const typed = card as CardWithConfig;
      captured.push(typed);
      calls.push({ card: typed, opts });
      return "card_1";
    },
    patchCard: async (_messageId: string, card: object): Promise<void> => {
      captured.push(card as CardWithConfig);
    },
    uploadImage: async () => "img_loading_spinner",
    ...overrides,
  } as unknown as LarkHttpClient;
  return new LarkCardPresenter({ http, logger });
}

describe("LarkCardPresenter card summary", () => {
  it("accepts Agent-reported reasoning effort and replaces Permission in the footer", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    expect(
      await presenter.sendConversationCard("message", {
        kind: "terminal",
        header: "complete",
        body: "content",
        entries: [{ kind: "text", text: "Done" }],
        route: { c: "chat" },
        profile: {
          agent: "codex",
          mode: "Agent",
          model: "GPT",
          permission: "Auto approve",
          reasoningEffort: "high",
        },
      }),
    ).toBe("card_1");
    expect(cards[0]?.body?.elements?.at(-1)?.content).toContain("Model: GPT [high]");
    expect(JSON.stringify(cards[0])).not.toContain("Permission:");
  });

  it("accepts asynchronous active snapshots and renders Cancel", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const base = {
      profile: null,
      cancelAction: {
        p: "prompt" as PromptToken,
        s: "segment" as SegmentToken,
        a: "action" as ActionToken,
      },
      route: { c: "chat", th: "thread" },
    } as const;

    await expect(
      presenter.sendConversationCard("message", {
        kind: "active",
        header: "processing",
        entries: [{ kind: "text", text: "已有内容" }],
        ...base,
      }),
    ).resolves.toBe("card_1");
    await expect(
      presenter.sendConversationCard("message", {
        kind: "active",
        header: "responding",
        entries: [],
        ...base,
      }),
    ).resolves.toBe("card_1");
    await expect(
      presenter.sendConversationCard("message", {
        kind: "active",
        header: "calling_tool",
        entries: [],
        ...base,
      }),
    ).resolves.toBe("card_1");

    expect(cards).toHaveLength(3);
    for (const card of cards) {
      expect(
        card.body?.elements?.some(
          (element) => element.tag === "button" && element.text?.content === "中断当前任务",
        ),
      ).toBe(true);
    }
  });

  it("surfaces streamed Thought text as the thinking activity summary", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);

    await presenter.sendConversationCard("message", {
      kind: "active",
      header: "thinking",
      entries: [{ kind: "thought", text: "内部推理细节" }],
      profile: null,
      route: { c: "chat", th: "thread" },
    });

    expect(cards[0]?.config?.summary?.content).toBe("⏳ 内部推理细节");
  });

  it("distinguishes waiting-on-user (待确认) from Agent processing (处理中)", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const base = { entries: [], profile: null, route: { c: "chat", th: "thread" } } as const;

    await presenter.sendConversationCard("message", {
      kind: "active",
      header: "waiting_user",
      ...base,
    });
    await presenter.sendConversationCard("message", {
      kind: "active",
      header: "processing",
      ...base,
    });

    expect(cards[0]?.header?.title?.content).toBe("🙋 待确认");
    expect(cards[0]?.config?.summary?.content).toBe("🙋 待确认");
    // The "waiting on user" summary must never claim the Agent is busy.
    expect(cards[0]?.config?.summary?.content).not.toContain("处理");
    expect(cards[1]?.header?.title?.content).toBe("⚙️ 处理中");
  });

  it("surfaces the running tool title in the 处理中 placeholder summary", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);

    await presenter.sendConversationCard("message", {
      kind: "active",
      header: "processing",
      entries: [
        {
          kind: "tool",
          toolCallId: "t1",
          title: "Read config.ts",
          toolKind: "tool",
          status: "in_progress",
        },
      ],
      profile: null,
      route: { c: "chat", th: "thread" },
    });

    expect(cards[0]?.config?.summary?.content).toBe("⏳ Read config.ts");
  });

  it("renders terminal headers with their redesigned icons and colours", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const cases: {
      header: "complete" | "failed" | "cancelled" | "merged" | "superseded" | "abandoned";
      content: string;
      template: string;
    }[] = [
      { header: "complete", content: "🟢 已结束", template: "blue" },
      { header: "failed", content: "❌ 出错", template: "red" },
      { header: "cancelled", content: "🚫 已取消", template: "grey" },
      { header: "merged", content: "🔗 已合并", template: "grey" },
      { header: "superseded", content: "⏭️ 已取代", template: "grey" },
      { header: "abandoned", content: "↩️ 未执行", template: "grey" },
    ];
    for (const { header } of cases) {
      await presenter.sendConversationCard("message", {
        kind: "terminal",
        header,
        entries: [{ kind: "text", text: "done" }],
        profile: null,
        body: "content",
        route: { c: "chat", th: "thread" },
      });
    }
    expect(cards.map((card) => card.header?.title?.content)).toEqual(cases.map((c) => c.content));
    expect(cards.map((card) => card.header?.template)).toEqual(cases.map((c) => c.template));
  });

  it("renders the empty-complete terminal with the 空回复 jar icon", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    await presenter.sendConversationCard("message", {
      kind: "terminal",
      header: "complete",
      entries: [],
      profile: null,
      body: "empty_complete",
      route: { c: "chat", th: "thread" },
    });
    expect(cards[0]?.header?.title?.content).toBe("🫙 空回复");
    expect(cards[0]?.header?.template).toBe("orange");
  });

  it("renders the current Tool Summary without a synthetic tool prefix", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);

    await presenter.sendConversationCard("message", {
      kind: "active",
      header: "calling_tool",
      activityTitle: "Viewing AccountActions.java",
      entries: [
        {
          kind: "tool",
          toolCallId: "tool-1",
          title: "Viewing AccountActions.java",
          toolKind: "tool",
          status: "in_progress",
        },
      ],
      profile: null,
      route: { c: "chat", th: "thread" },
    });

    expect(cards[0]?.config?.summary?.content).toBe("⏳ Viewing AccountActions.java");
    expect(cards[0]?.config?.summary?.content).not.toContain("tool:");
  });

  it("groups consecutive Tool Calls and bordered Thoughts without dividers", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);

    await presenter.sendConversationCard("message", {
      kind: "active",
      header: "calling_tool",
      entries: [
        {
          kind: "tool",
          toolCallId: "tool-1",
          title: "Read first file",
          toolKind: "tool",
          status: "completed",
        },
        {
          kind: "tool",
          toolCallId: "tool-2",
          title: "Read second file",
          toolKind: "tool",
          status: "completed",
        },
        { kind: "thought", text: "Reviewing the results" },
        {
          kind: "tool",
          toolCallId: "tool-3",
          title: "Run tests",
          toolKind: "tool",
          status: "in_progress",
        },
      ],
      profile: null,
      route: { c: "chat", th: "thread" },
    });

    expect(cards[0]?.body?.elements?.map((element) => element.tag)).toEqual([
      "collapsible_panel",
      "collapsible_panel",
      "collapsible_panel",
    ]);
    const panels = cards[0]?.body?.elements;
    expect(panels?.map((panel) => panel.expanded)).toEqual([false, false, false]);
    expect(panels?.[0]?.header?.title?.content).toBe("工具调用（2）");
    expect(panels?.[2]?.header).toMatchObject({
      title: { content: "工具调用中（1）" },
      icon: { tag: "custom_icon", img_key: "img_loading_spinner" },
      icon_position: "left",
    });
    expect(panels?.[0]?.elements?.map((entry) => entry.content)).toEqual([
      "**tool**: Read first file",
      "**tool**: Read second file",
    ]);
  });

  it("keeps all runs collapsed and marks only the current run as calling tools", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const tool = {
      kind: "tool",
      toolCallId: "first",
      title: "Read",
      toolKind: "read",
      status: "in_progress",
    } as const;
    for (const boundary of [
      { kind: "text", text: "Should I continue?" },
      { kind: "image", imageId: "image", status: "ready", imgKey: "img" },
    ] as const) {
      await presenter.sendConversationCard("message", {
        kind: "active",
        header: "calling_tool",
        profile: null,
        route: { c: "chat" },
        entries: [tool, boundary, { ...tool, toolCallId: "second", title: "Run tests" }],
      });
    }
    for (const card of cards) {
      const panels = card.body?.elements?.filter((entry) => entry.tag === "collapsible_panel");
      expect(panels?.map((panel) => panel.expanded)).toEqual([false, false]);
      expect(panels?.map((panel) => panel.header?.title?.content)).toEqual([
        "工具调用（1）",
        "工具调用中（1）",
      ]);
      expect(panels?.map((panel) => panel.elements?.length)).toEqual([1, 1]);
    }
  });

  it("collapses a trailing tool run after user confirmation, completion, cancellation or archival", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const entries = [
      { kind: "tool", toolCallId: "tool", title: "Read", toolKind: "read", status: "completed" },
    ] as const;
    const route = { c: "chat" };
    const views: ConversationCardView[] = [
      { kind: "active", header: "waiting_user", entries, profile: null, route },
      { kind: "active", header: "responding", entries, profile: null, route },
      { kind: "archived", entries, summary: "Read", route },
      { kind: "supplement", entries, route },
      ...(["complete", "cancelled", "failed"] as const).map((header) => ({
        kind: "terminal" as const,
        header,
        entries,
        profile: null,
        body: "content" as const,
        route,
      })),
    ];
    for (const view of views) await presenter.sendConversationCard("message", view);
    for (const card of cards) {
      expect(card.body?.elements?.[0]).toMatchObject({
        tag: "collapsible_panel",
        expanded: false,
        header: {
          title: { content: "工具调用（1）" },
          icon: { tag: "standard_icon", token: "setting_outlined" },
        },
        elements: [{ tag: "markdown", content: "**read**: Read" }],
      });
    }
  });

  it("updates the folded title when non-tool content closes the current run", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    await presenter.sendConversationCard("message", {
      kind: "active",
      header: "processing",
      profile: null,
      route: { c: "chat" },
      entries: [
        { kind: "tool", toolCallId: "tool", title: "Read", toolKind: "read", status: "completed" },
      ],
    });
    expect(cards[0]?.body?.elements?.[0]?.expanded).toBe(false);
    expect(cards[0]?.body?.elements?.[0]?.header?.title?.content).toBe("工具调用中（1）");
    await presenter.updateConversationCard("card_1", {
      kind: "active",
      header: "responding",
      profile: null,
      route: { c: "chat" },
      entries: [
        { kind: "tool", toolCallId: "tool", title: "Read", toolKind: "read", status: "completed" },
        { kind: "text", text: "Done" },
      ],
    });
    expect(cards[1]?.body?.elements?.[0]?.expanded).toBe(false);
    expect(cards[1]?.body?.elements?.[0]?.header?.title?.content).toBe("工具调用（1）");
  });

  it("shares one GIF upload across concurrent sends and subsequent card patches", async () => {
    const cards: CardWithConfig[] = [];
    const uploadImage = vi.fn(async (_bytes: Buffer) => "img_spinner");
    const presenter = makePresenter(cards, [], { uploadImage });
    const view: ConversationCardView = {
      kind: "active",
      header: "calling_tool",
      profile: null,
      route: { c: "chat" },
      entries: [
        {
          kind: "tool",
          toolCallId: "tool",
          title: "Read",
          toolKind: "read",
          status: "in_progress",
        },
      ],
    };
    await Promise.all([
      presenter.sendConversationCard("a", view),
      presenter.sendConversationCard("b", view),
    ]);
    await presenter.updateConversationCard("a", view);
    expect(uploadImage).toHaveBeenCalledTimes(1);
    expect(uploadImage.mock.calls[0]?.[0].subarray(0, 6).toString()).toBe("GIF89a");
    for (const card of cards)
      expect(card.body?.elements?.[0]).toMatchObject({
        expanded: false,
        header: { icon: { tag: "custom_icon", img_key: "img_spinner" } },
      });
  });

  it("keeps tool cards visible and folded when the GIF upload fails", async () => {
    const cards: CardWithConfig[] = [];
    const uploadImage = vi.fn(async () => {
      throw new Error("image upload unavailable");
    });
    const presenter = makePresenter(cards, [], { uploadImage });
    expect(
      await presenter.sendConversationCard("a", {
        kind: "active",
        header: "calling_tool",
        profile: null,
        route: { c: "chat" },
        entries: [
          {
            kind: "tool",
            toolCallId: "tool",
            title: "Read",
            toolKind: "read",
            status: "in_progress",
          },
        ],
      }),
    ).toBe("card_1");
    expect(cards[0]?.body?.elements?.[0]).toMatchObject({
      expanded: false,
      header: {
        title: { content: "工具调用中（1）" },
        icon: { tag: "standard_icon", token: "loading_outlined" },
      },
    });
  });

  it("labels a newly received semantic Response as received, not queued behind prior work", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    await expect(
      presenter.sendConversationCard("message", {
        kind: "queued",
        header: "queued",
        entries: [],
        profile: null,
        route: { c: "chat", th: "thread" },
      }),
    ).resolves.toBe("card_1");
    expect(cards[0]?.header?.title?.content).toBe("📩 已收到");
    expect(cards[0]?.body?.elements?.[0]?.content).toContain("已收到");
    expect(JSON.stringify(cards[0])).not.toContain("前一任务仍在进行");
  });

  it("renders an interrupted Response with the lightning icon", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);

    await presenter.sendConversationCard("message", {
      kind: "terminal",
      header: "interrupted",
      entries: [{ kind: "text", text: "任务被后续消息中断" }],
      profile: null,
      body: "content",
      route: { c: "chat", th: "thread" },
    });

    expect(cards[0]?.header?.title?.content).toBe("⚡ 已中断");
  });

  it("truncates oversized notice card bodies at the compact notice limit", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);

    await presenter.replyNoticeCard("om_1", {
      title: "⚠️ Agent 异常退出",
      body: `Agent crashed\n\nstderr (最后 50 行):\n${"x".repeat(NOTICE_BODY_BYTE_LIMIT + 1_000)}`,
      template: "red",
    });

    const contents = (cards[0]?.body?.elements ?? [])
      .filter((element) => element.tag === "markdown")
      .map((element) => element.content ?? "");
    const content = contents.join("");
    expect(NOTICE_BODY_BYTE_LIMIT).toBe(1_500);
    expect(content.length).toBeLessThanOrEqual(NOTICE_BODY_BYTE_LIMIT);
    expect(contents).toHaveLength(1);
    expect(content).toContain("内容过长，已截断");
    expect(content).toContain("gateway.log");
  });

  it("sends a notice as an in-thread reply when requested", async () => {
    const calls: ReplyCardCall[] = [];
    const presenter = makePresenter([], calls);
    await presenter.replyNoticeCard(
      "om_topic",
      {
        title: "Session 已绑定",
        body: "可以继续对话",
        template: "green",
      },
      { replyInThread: true },
    );
    expect(calls[0]?.opts).toEqual({ replyInThread: true });
  });

  it("renders command result cards with the message-card 4096 character budget", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const body = `Capabilities\n\n${"model description\n".repeat(180)}`;

    await presenter.replyCommandResultCard("om_1", {
      title: "🧩 Agent capabilities",
      body,
      template: "blue",
    });

    const elements = cards[0]?.body?.elements ?? [];
    const rendered = elements
      .filter((element) => element.tag === "markdown")
      .map((element) => element.content ?? "")
      .join("");
    expect(COMMAND_RESULT_BODY_BYTE_LIMIT).toBe(CARD_MARKDOWN_ROTATION_BYTE_LIMIT);
    expect(utf8ByteLength(rendered)).toBeLessThanOrEqual(COMMAND_RESULT_BODY_BYTE_LIMIT);
    expect(rendered).toBe(body);
    expect(rendered).not.toContain("内容过长，已截断");
    expect(elements.filter((element) => element.tag === "markdown").length).toBeGreaterThan(1);
  });

  it("truncates oversized command result card bodies at the message-card budget", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);

    await presenter.replyCommandResultCard("om_1", {
      title: "🧩 Agent capabilities",
      body: `Capabilities\n\n${"x".repeat(COMMAND_RESULT_BODY_BYTE_LIMIT + 1_000)}`,
      template: "blue",
    });

    const contents = (cards[0]?.body?.elements ?? [])
      .filter((element) => element.tag === "markdown")
      .map((element) => element.content ?? "");
    const content = contents.join("");
    expect(utf8ByteLength(content)).toBeLessThanOrEqual(COMMAND_RESULT_BODY_BYTE_LIMIT);
    expect(contents.every((chunk) => utf8ByteLength(chunk) <= 3_000)).toBe(true);
    expect(content).toContain("结果内容超过限制，已截断");
  });

  it("truncates multibyte command results with the shared UTF-8 budget", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const body = "界".repeat(
      Math.floor(COMMAND_RESULT_BODY_BYTE_LIMIT / utf8ByteLength("界")) + 1_000,
    );
    expect(body.length).toBeLessThan(COMMAND_RESULT_BODY_BYTE_LIMIT);
    expect(utf8ByteLength(body)).toBeGreaterThan(COMMAND_RESULT_BODY_BYTE_LIMIT);

    await presenter.replyCommandResultCard("om_1", {
      title: "🧩 Agent capabilities",
      body,
      template: "blue",
    });

    const content = (cards[0]?.body?.elements ?? [])
      .filter((element) => element.tag === "markdown")
      .map((element) => element.content ?? "")
      .join("");
    expect(utf8ByteLength(content)).toBeLessThanOrEqual(COMMAND_RESULT_BODY_BYTE_LIMIT);
    expect(content).toContain("结果内容超过限制，已截断");
  });
});

describe("LarkCardPresenter semantic conversation cards", () => {
  const route = { c: "oc_semantic", th: "omt_semantic" } as const;
  const profile = {
    agent: "Claude",
    mode: "Plan Mode",
    model: "Claude Sonnet 5",
    permission: "Ask",
  } as const;
  const active: ConversationCardView = {
    kind: "active",
    header: "responding",
    entries: [{ kind: "text", text: "answer" }],
    profile,
    cancelAction: {
      p: "prompt_1" as PromptToken,
      s: "segment_1" as SegmentToken,
      a: "action_1" as ActionToken,
    },
    route,
  };

  it("keeps the Agent title across running, waiting, failed and completed summaries", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const titledProfile = { ...profile, sessionTitle: "检查 SDK 配置" };
    await presenter.sendConversationCard("om_1", { ...active, profile: titledProfile });
    await presenter.updateConversationCard("card_1", {
      ...active,
      header: "waiting_user",
      profile: titledProfile,
    });
    await presenter.updateConversationCard("card_1", {
      kind: "terminal",
      header: "failed",
      entries: [{ kind: "text", text: "error" }],
      profile: titledProfile,
      body: "content",
      route,
    });
    await presenter.updateConversationCard("card_1", {
      kind: "terminal",
      header: "complete",
      entries: [{ kind: "text", text: "done" }],
      profile: titledProfile,
      body: "content",
      route,
    });
    expect(cards.map((card) => card.config?.summary?.content)).toEqual([
      "⏳ 检查 SDK 配置",
      "🙋 检查 SDK 配置",
      "❌ 检查 SDK 配置",
      "🟢 检查 SDK 配置",
    ]);
    expect(cards.map((card) => card.header?.title?.content)).toEqual([
      "✍️ 回复中",
      "🙋 待确认",
      "❌ 出错",
      "🟢 已结束",
    ]);
  });

  it("renders an active card with the exact Cancel payload", async () => {
    const cards: CardWithConfig[] = [];
    const calls: ReplyCardCall[] = [];
    const presenter = makePresenter(cards, calls);

    expect(await presenter.sendConversationCard("om_1", active)).toBe("card_1");

    expect(calls[0]?.opts).toEqual({ replyInThread: true });
    expect(cards[0]?.header).toEqual({
      title: { tag: "plain_text", content: "✍️ 回复中" },
      template: "blue",
    });
    expect(cards[0]?.config?.summary?.content).toBe("⏳ answer");
    expect(cards[0]?.body?.elements?.filter((element) => element.tag === "button")).toEqual([
      expect.objectContaining({
        text: { tag: "plain_text", content: "中断当前任务" },
        behaviors: [
          {
            type: "callback",
            value: {
              v: 2,
              c: "oc_semantic",
              th: "omt_semantic",
              cancel: true,
              p: "prompt_1",
              s: "segment_1",
              a: "action_1",
            },
          },
        ],
      }),
    ]);
  });

  it("renders semantic permission actions with prompt and permission authority", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const permission: PermissionCardView = {
      route,
      promptToken: "prompt_1" as PromptToken,
      permissionToken: "permission_1" as PermissionToken,
      requestId: "request_1",
      title: "Permission required",
      toolKind: "edit",
      toolTitle: "Edit file",
      options: [{ id: "allow", label: "允许", kind: "allow_once" }],
    };

    expect(await presenter.sendPermissionRequestCard("om_1", permission)).toBe("card_1");
    expect(cards[0]?.body?.elements?.filter((element) => element.tag === "button")).toEqual([
      expect.objectContaining({
        behaviors: [
          {
            type: "callback",
            value: {
              v: 2,
              c: "oc_semantic",
              th: "omt_semantic",
              p: "prompt_1",
              q: "permission_1",
              r: "request_1",
              o: "allow",
            },
          },
        ],
      }),
    ]);
  });

  it("renders inline image entries interleaved with text in one card", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const view: ConversationCardView = {
      kind: "active",
      header: "responding",
      entries: [
        { kind: "text", text: "before" },
        { kind: "image", imageId: "img-1", status: "ready", imgKey: "img_v3_key", alt: "a cat" },
        { kind: "text", text: "after" },
        { kind: "image", imageId: "img-2", status: "uploading" },
        { kind: "image", imageId: "img-3", status: "failed", fallback: "[图片发送失败]" },
      ],
      profile,
      cancelAction: {
        p: "prompt_1" as PromptToken,
        s: "segment_1" as SegmentToken,
        a: "action_1" as ActionToken,
      },
      route,
    };

    await presenter.sendConversationCard("om_1", view);
    const elements = cards[0]?.body?.elements ?? [];
    // A ready image becomes a native img element carrying its img_key + alt.
    expect(elements).toContainEqual({
      tag: "img",
      img_key: "img_v3_key",
      alt: { tag: "plain_text", content: "a cat" },
    });
    // Uploading and failed images degrade to markdown placeholders.
    const markdowns = elements
      .filter((el) => el.tag === "markdown")
      .map((el) => (el as { content: string }).content);
    expect(markdowns).toContain("before");
    expect(markdowns).toContain("after");
    expect(markdowns).toContain("🖼️ 图片上传中…");
    expect(markdowns).toContain("[图片发送失败]");
    // No dividers around inline images.
    const readyIndex = elements.findIndex((el) => el.tag === "img");
    expect(elements[readyIndex - 1]?.tag).not.toBe("hr");
    expect(elements[readyIndex + 1]?.tag).not.toBe("hr");
  });

  it("renders every semantic view kind through the public send and patch methods", async () => {
    const cards: CardWithConfig[] = [];
    const presenter = makePresenter(cards);
    const views: ConversationCardView[] = [
      { kind: "queued", header: "queued", entries: [], profile, route },
      { kind: "interrupting", header: "interrupting", entries: [], profile, route },
      { kind: "starting", header: "preparing", entries: [], profile, route },
      {
        kind: "orphaned",
        header: "orphaned",
        entries: [{ kind: "text", text: "stale" }],
        reason: "stale_handoff",
        route,
      },
      active,
      {
        kind: "archived",
        entries: [{ kind: "text", text: "**history**" }],
        summary: "**history**",
        route,
      },
      {
        kind: "terminal",
        header: "complete",
        entries: [{ kind: "text", text: "done" }],
        profile,
        body: "content",
        route,
      },
      {
        kind: "supplement",
        entries: [{ kind: "text", text: "extra detail" }],
        route,
      },
    ];

    for (const [index, view] of views.entries()) {
      if (index % 2 === 0) await presenter.sendConversationCard("om_1", view);
      else await presenter.updateConversationCard("card_1", view);
    }

    expect(cards.map((card) => card.header?.title?.content)).toEqual([
      "📩 已收到",
      "⚡ 中断中",
      "🔌 准备中",
      "对话片段",
      "✍️ 回复中",
      undefined,
      "🟢 已结束",
      "补充更新",
    ]);
    expect(cards.map((card) => card.config?.summary?.content)).toEqual([
      "⏳ 已收到",
      "⏳ 中断中",
      "⏳ 准备中",
      "对话片段",
      "⏳ answer",
      "history",
      "🟢 已结束",
      "extra detail",
    ]);
    const serialized = cards.map((card) => JSON.stringify(card));
    expect(serialized[0]).toContain("Agent: Claude");
    expect(serialized[1]).toContain("Agent: Claude");
    expect(serialized[2]).toContain("Agent: Claude");
    expect(serialized[3]).not.toContain("Agent:");
    expect(serialized[3]).not.toContain('"tag":"button"');
    expect(serialized[4]).toContain('"tag":"button"');
    expect(serialized[5]).not.toContain("Agent:");
    expect(serialized[5]).not.toContain('"tag":"button"');
    expect(serialized[6]).toContain("Agent: Claude");
    expect(serialized[6]).not.toContain('"tag":"button"');
    expect(serialized[7]).not.toContain("Agent:");
    expect(serialized[7]).not.toContain('"tag":"button"');
  });

  it("rejects and logs malformed external semantic fixtures without transport calls", async () => {
    const cards: CardWithConfig[] = [];
    const warnings: unknown[][] = [];
    const invalidLogger: LarkLogger = {
      ...logger,
      warn: (...args: unknown[]) => warnings.push(args),
      child: () => invalidLogger,
    } as LarkLogger;
    const http = {
      replyCard: async (_messageId: string, card: object): Promise<string> => {
        cards.push(card as CardWithConfig);
        return "unexpected";
      },
    } as unknown as LarkHttpClient;
    const presenter = new LarkCardPresenter({ http, logger: invalidLogger });
    const malformed = {
      kind: "archived",
      entries: [],
      summary: "",
      route: { c: "oc_semantic" },
      cancelAction: { p: "prompt", s: "segment", a: "action" },
    } as unknown as ConversationCardView;

    expect(await presenter.sendConversationCard("om_1", malformed)).toBeNull();
    expect(cards).toEqual([]);
    expect(warnings).toHaveLength(1);
    expect(JSON.stringify(warnings)).not.toContain("oc_semantic");
    expect(JSON.stringify(warnings)).not.toContain("prompt");
  });

  it("rejects semantic invariant violations at the runtime boundary", async () => {
    const calls: object[] = [];
    const warnings: unknown[][] = [];
    const invalidLogger: LarkLogger = {
      ...logger,
      warn: (...args: unknown[]) => warnings.push(args),
      child: () => invalidLogger,
    } as LarkLogger;
    const http = {
      replyCard: async (_messageId: string, card: object): Promise<string> => {
        calls.push(card);
        return "unexpected";
      },
    } as unknown as LarkHttpClient;
    const presenter = new LarkCardPresenter({ http, logger: invalidLogger });
    const route = { c: "sensitive-chat" };
    const profile = null;
    const running = {
      kind: "tool",
      toolCallId: "tool",
      title: "Run",
      toolKind: "execute",
      status: "in_progress",
    };
    const malformed = [
      { kind: "archived", entries: [running], summary: "x", route },
      {
        kind: "terminal",
        header: "complete",
        entries: [],
        profile,
        body: "content",
        route,
      },
      { kind: "supplement", entries: [], profile, route },
    ] as unknown as ConversationCardView[];

    for (const view of malformed) {
      expect(await presenter.sendConversationCard("om_1", view)).toBeNull();
    }
    expect(calls).toEqual([]);
    expect(warnings).toHaveLength(malformed.length);
    expect(JSON.stringify(warnings)).not.toContain("sensitive-chat");
    expect(JSON.stringify(warnings)).not.toContain("unexpected");
  });
});
