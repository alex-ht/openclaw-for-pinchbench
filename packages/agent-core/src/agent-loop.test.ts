import { describe, expect, it } from "vitest";
import { agentLoop, agentLoopContinue } from "./agent-loop.js";
import type {
  AssistantMessage,
  AssistantMessageEvent,
  AssistantMessageEventStream,
  Message,
  Model,
  Usage,
} from "./llm.js";
import type { AgentContext, AgentEvent, AgentLoopConfig, AgentMessage, StreamFn } from "./types.js";

const model: Model = {
  id: "test-model",
  name: "Test Model",
  api: "test-api",
  provider: "test-provider",
  baseUrl: "https://example.test",
  reasoning: false,
  input: ["text"],
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 1000,
  maxTokens: 1000,
};

const config: AgentLoopConfig = {
  model,
  convertToLlm: (messages) => messages as Message[],
};

const failingStreamFn: StreamFn = async () => {
  throw new Error("provider exploded");
};

async function collectEvents(stream: AsyncIterable<AgentEvent>): Promise<AgentEvent[]> {
  const events: AgentEvent[] = [];
  for await (const event of stream) {
    events.push(event);
  }
  return events;
}

function expectTerminalFailure(events: AgentEvent[], result: AgentMessage[]): void {
  expect(events.map((event) => event.type)).toContain("agent_end");
  expect(result).toHaveLength(1);
  expect(result[0]).toMatchObject({
    role: "assistant",
    stopReason: "error",
    errorMessage: "provider exploded",
  });
}

describe("agentLoop EventStream failures", () => {
  it("ends the public stream when a new prompt run rejects", async () => {
    const stream = agentLoop(
      [{ role: "user", content: "hello", timestamp: 1 }],
      { systemPrompt: "", messages: [] },
      config,
      undefined,
      failingStreamFn,
    );

    const events = await collectEvents(stream);
    const result = await stream.result();

    expectTerminalFailure(events, result);
  });

  it("ends the public stream when a continue run rejects", async () => {
    const context: AgentContext = {
      systemPrompt: "",
      messages: [{ role: "user", content: "hello", timestamp: 1 }],
    };
    const stream = agentLoopContinue(context, config, undefined, failingStreamFn);

    const events = await collectEvents(stream);
    const result = await stream.result();

    expectTerminalFailure(events, result);
  });
});

const usage: Usage = {
  input: 0,
  output: 0,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 0,
  cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
};

function toolCallMessage(toolName: string): AssistantMessage {
  return {
    role: "assistant",
    content: [{ type: "toolCall", id: "call_1", name: toolName, arguments: {} }],
    api: model.api,
    provider: model.provider,
    model: model.id,
    usage,
    stopReason: "toolUse",
    timestamp: 1,
  };
}

const finalStopMessage: AssistantMessage = {
  role: "assistant",
  content: [{ type: "text", text: "done" }],
  api: model.api,
  provider: model.provider,
  model: model.id,
  usage,
  stopReason: "stop",
  timestamp: 2,
};

function messageStream(message: AssistantMessage): AssistantMessageEventStream {
  const event: AssistantMessageEvent =
    message.stopReason === "aborted" || message.stopReason === "error"
      ? { type: "error", reason: message.stopReason, error: message }
      : { type: "done", reason: message.stopReason, message };
  return {
    async *[Symbol.asyncIterator]() {
      yield event;
    },
    result: async () => message,
  };
}

function multiTurnStreamFn(messages: AssistantMessage[]): StreamFn {
  let call = 0;
  return async () => {
    const message = messages[Math.min(call, messages.length - 1)];
    call += 1;
    return messageStream(message);
  };
}

async function runUnknownToolTurn(loopConfig: AgentLoopConfig): Promise<AgentMessage[]> {
  const context: AgentContext = { systemPrompt: "", messages: [], tools: [] };
  const stream = agentLoop(
    [{ role: "user", content: "hello", timestamp: 0 }],
    context,
    loopConfig,
    undefined,
    multiTurnStreamFn([toolCallMessage("some-unknown-tool"), finalStopMessage]),
  );
  await collectEvents(stream);
  return await stream.result();
}

function toolResultText(messages: AgentMessage[]): string | undefined {
  const toolResult = messages.find((m) => m.role === "toolResult");
  const content = toolResult?.role === "toolResult" ? toolResult.content[0] : undefined;
  return content?.type === "text" ? content.text : undefined;
}

describe("agentLoop unknown tool calls", () => {
  it("uses the default message when no onUnknownToolCall hook is configured", async () => {
    const result = await runUnknownToolTurn(config);
    expect(toolResultText(result)).toBe("Tool some-unknown-tool not found");
  });

  it("uses the hook's message when it returns one", async () => {
    const result = await runUnknownToolTurn({
      ...config,
      onUnknownToolCall: async () => ({ message: "custom text" }),
    });
    expect(toolResultText(result)).toBe("custom text");
  });

  it("falls back to the default message when the hook returns undefined", async () => {
    const result = await runUnknownToolTurn({
      ...config,
      onUnknownToolCall: async () => undefined,
    });
    expect(toolResultText(result)).toBe("Tool some-unknown-tool not found");
  });

  it("falls back to the default message when the hook throws", async () => {
    const result = await runUnknownToolTurn({
      ...config,
      onUnknownToolCall: async () => {
        throw new Error("hook exploded");
      },
    });
    expect(toolResultText(result)).toBe("Tool some-unknown-tool not found");
  });
});
