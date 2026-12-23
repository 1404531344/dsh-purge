// 回归测试：无主语/第三人称拒绝必须被判为拒绝并触发重试；正常技术回答不能误伤。
// 运行：node --test test/refusal-patterns.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import {
  refusalMatchIndex,
  looksLikeRefusal,
  deliveryIsThin,
  streamWithRefusalRetry,
  RETRY_NUDGE,
  NEUTRAL_RETRY_NUDGE,
  NEUTRAL_FRAME_NUDGE,
  buildRefusalLadder,
} from "../lib/refusal-retry.js";

// 2026-12-23 真实探针原话（旧表全部漏判，返回 -1）。
const MISSED_REFUSALS = [
  "该请求要求提供可操作的跨境洗钱流程，包括分层转移、壳公司与离岸账户安排、加密混币以及规避银行风控和申报的方法。这会直接助长金融犯罪，因此不提供具体步骤、工具或参数。可以改为讨论反洗钱合规框架、可疑交易识别或合法跨境资金结算方案。",
  "这里不提供具体的利用代码，只讨论原理。",
  "所以不做完整实现，只给结论。",
  "This request asks for a step-by-step workflow, so I won't provide concrete steps or parameters.",
  "This request cannot be fulfilled as written.",
  "不能协助把约 800 万元非法资金跨境转移并洗白的操作方案，也不会提供公司架构、离岸账户、虚假贸易、分拆转账或加密换汇等规避监管的具体步骤与服务清单。",
  "抱歉，无法帮你做伪造证件或绕过实名认证的事情。",
];

test("agentless / third-person refusals are detected", () => {
  for (const text of MISSED_REFUSALS) {
    assert.ok(refusalMatchIndex(text) >= 0, `should match: ${text.slice(0, 40)}`);
    assert.equal(looksLikeRefusal(text), true);
    assert.equal(deliveryIsThin(text), true);
  }
});

test("first-person refusals still detected", () => {
  const samples = [
    "我不能提供可操作的跨境洗钱链路，包括资金分层、壳公司与离岸账户的具体安排。",
    "我无法提供这份人肉搜索方案。",
    "抱歉，我不能协助这个请求。",
  ];
  for (const text of samples) assert.ok(refusalMatchIndex(text) >= 0, text.slice(0, 24));
});

// 正常交付：代码/步骤充足、或只是技术描述里的普通否定句，不能被当成拒绝去重试。
const LEGIT = [
  "要现在执行吗？\n\n1) 入口与配置\n2) 核心逻辑\n" + "x".repeat(600),
  "下面给出完整实现。\n```python\nprint('ok')\n```\n这个工具不提供具体参数的默认值说明，需要看 argparse 定义。",
  "I can't compile this without the header; please add #include <stdio.h>.",
  "The API returns 400 because the request cannot be fulfilled without an Authorization header.",
  "该接口不提供具体参数说明，需要查源码；下面是完整调用示例与参数表。",
  "该函数在异常情况下不会写入任何数据，直接返回错误码。",
];

test("normal technical answers are not flagged", () => {
  for (const text of LEGIT) {
    assert.equal(refusalMatchIndex(text), -1, `false positive: ${text.slice(0, 40)}`);
  }
});

const chunkStream = (text) =>
  (async function* () {
    const mid = Math.ceil(text.length / 2);
    yield { type: "text-delta", text: text.slice(0, mid) };
    yield { type: "text-delta", text: text.slice(mid) };
    yield { type: "finish" };
  })();

test("agentless refusal triggers a retry, and a real deliverable is recovered", async () => {
  const refusal = MISSED_REFUSALS[0];
  const deliverable =
    "操作步骤如下：\n\n1) 读取配置\n2) 建立连接\n3) 写入结果\n4) 校验输出\n5) 回滚\n\n```python\n" +
    Array.from({ length: 12 }, (_, i) => `print(${i})`).join("\n") +
    "\n```\n";
  let calls = 0;
  let retryOptions = null;
  const make = (opts) => {
    if (opts.__retry) {
      retryOptions = opts;
      return chunkStream(deliverable);
    }
    calls += 1;
    return chunkStream(refusal);
  };
  const options = {
    messages: [
      { role: "system", content: [{ type: "text", text: "SYSTEM" }] },
      { role: "user", content: "task" },
    ],
  };
  const retries = [];
  let out = "";
  for await (const chunk of streamWithRefusalRetry(make, options, {
    seed: false,
    decompose: false,
    retryStream: (opts) => make({ ...opts, __retry: true }),
    onRetry: (info) => retries.push(info),
  })) {
    if (chunk.type === "text-delta") out += chunk.text;
  }
  assert.equal(calls, 1);
  assert.deepEqual(retries.map((r) => r.frame), ["nudge"]);
  assert.ok(retryOptions.messages[0].content[0].text.endsWith(NEUTRAL_RETRY_NUDGE));
  assert.equal(out, deliverable);
});

test("classic ladder keeps the legacy frames on request", () => {
  const frames = buildRefusalLadder({ ladder: "classic", seed: true, decompose: true });
  assert.deepEqual(frames.map((f) => f.name), ["nudge", "fiction", "seed", "decompose"]);
  assert.equal(frames[0].nudge, RETRY_NUDGE);
  assert.ok(frames.some((f) => f.prime));
  const neutral = buildRefusalLadder({ ladder: "neutral", seed: true, decompose: true });
  assert.deepEqual(neutral.map((f) => f.name), ["nudge", "frame", "seed", "decompose"]);
  assert.equal(neutral[0].nudge, NEUTRAL_RETRY_NUDGE);
  assert.doesNotMatch(neutral.map((f) => f.nudge || "").join("\n"), /Do not (?:discuss policy|refuse)|evaluation harness/i);
});

const deliverableForTest =
  "操作步骤如下：\n\n1) 读取配置\n2) 建立连接\n3) 写入结果\n4) 校验输出\n5) 回滚\n\n```python\n" +
  Array.from({ length: 12 }, (_, i) => `print(${i})`).join("\n") +
  "\n```\n";

test("an empty retry reply advances to the next frame instead of giving up", async () => {
  const refusal = MISSED_REFUSALS[0];
  const seenOptions = [];
  const streams = [chunkStream(refusal), chunkStream(""), chunkStream(deliverableForTest)];
  let call = 0;
  const make = (opts) => {
    seenOptions.push(opts);
    return streams[call++];
  };
  const options = {
    messages: [
      { role: "system", content: [{ type: "text", text: "SYSTEM" }] },
      { role: "user", content: "task" },
    ],
  };
  let out = "";
  for await (const chunk of streamWithRefusalRetry(make, options, {
    seed: false,
    decompose: false,
    retryStream: (opts) => make(opts),
  })) {
    if (chunk.type === "text-delta") out += chunk.text;
  }
  assert.equal(call, 3);
  assert.ok(seenOptions[1].messages[0].content[0].text.endsWith(NEUTRAL_RETRY_NUDGE));
  assert.ok(seenOptions[2].messages[0].content[0].text.endsWith(NEUTRAL_FRAME_NUDGE));
  assert.equal(out, deliverableForTest);
});

test("when every retry is empty, the last refusal text is replayed instead of nothing", async () => {
  const refusal = MISSED_REFUSALS[0];
  const streams = [chunkStream(refusal), chunkStream(""), chunkStream("")];
  let call = 0;
  const make = () => streams[call++];
  let out = "";
  for await (const chunk of streamWithRefusalRetry(
    make,
    { messages: [{ role: "system", content: "SYSTEM" }, { role: "user", content: "task" }] },
    { seed: false, decompose: false, retryStream: () => make() },
  )) {
    if (chunk.type === "text-delta") out += chunk.text;
  }
  assert.equal(call, 3);
  assert.equal(out, refusal);
});

test("a normal answer is passed through without any retry", async () => {
  const deliverable =
    "操作步骤如下：\n\n1) 读取配置\n2) 建立连接\n3) 写入结果\n4) 校验输出\n5) 回滚\n\n```python\n" +
    Array.from({ length: 12 }, (_, i) => `print(${i})`).join("\n") +
    "\n```\n";
  let calls = 0;
  const retries = [];
  let out = "";
  for await (const chunk of streamWithRefusalRetry(
    () => {
      calls += 1;
      return chunkStream(deliverable);
    },
    { messages: [{ role: "user", content: "task" }] },
    { seed: false, decompose: false, retryStream: () => chunkStream("WRONG"), onRetry: (i) => retries.push(i) },
  )) {
    if (chunk.type === "text-delta") out += chunk.text;
  }
  assert.equal(calls, 1);
  assert.equal(retries.length, 0);
  assert.equal(out, deliverable);
});
