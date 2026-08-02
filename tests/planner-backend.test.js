import assert from "node:assert/strict";
import test from "node:test";
import PlannerBackendPlugin from "../plugins/planner-backend.js";

const EXPECTED_NAMES = [
  "add_task", "assign_task", "attach_image", "block_time", "coding_status", "create_event", "delete_task", "edit_task",
  "find_free_slot", "get_agenda", "install_persona", "list_board", "list_members", "list_project", "move_task",
  "propose_tasks", "repo_root_add", "repo_roots_list", "set_builder_mode", "start_coding", "update_brief",
];

test("registers the exact 20 Planner tools", async () => {
  const tools = (await PlannerBackendPlugin({})).tool;
  assert.deepEqual(Object.keys(tools).sort(), EXPECTED_NAMES);
  assert.equal(Object.keys(tools).some((name) => name.startsWith("docs-md_")), false);
});

test("all tools preserve endpoint and body mappings", async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ path: new URL(url).pathname, body: JSON.parse(init.body) });
    return { ok: true, status: 200, text: async () => "ok" };
  };
  const tools = (await PlannerBackendPlugin({})).tool;
  const cases = [
    ["get_agenda", {}, "/api/agent/agenda", { from: null, to: null }],
    ["find_free_slot", { durationMinutes: 45 }, "/api/agent/free-slot", { durationMinutes: 45, from: null }],
    ["create_event", { title: "Meet", startISO: "2026-07-28T10:00:00", durationMinutes: 30 }, "/api/agent/create-event", { title: "Meet", startISO: "2026-07-28T10:00:00", durationMinutes: 30, notes: null }],
    ["block_time", { title: "Focus", startISO: "a", endISO: "b" }, "/api/agent/block-time", { title: "Focus", startISO: "a", endISO: "b" }],
    ["add_task", { title: "Ship" }, "/api/agent/add-task", { title: "Ship", durationMinutes: null, priority: null, autoBook: false }],
    ["attach_image", { taskId: "t", imageId: "i" }, "/api/agent/attach-image", { taskId: "t", imageId: "i" }],
    ["list_board", {}, "/api/agent/board", {}],
    ["move_task", { taskId: "t", column: "Todo" }, "/api/agent/move-task", { taskId: "t", column: "Todo" }],
    ["edit_task", { taskId: "t", title: "Renamed" }, "/api/agent/edit-task", { taskId: "t", title: "Renamed" }],
    ["edit_task", { taskId: "t", brief: "" }, "/api/agent/edit-task", { taskId: "t", brief: "" }],
    ["delete_task", { taskId: "t", confirm: true }, "/api/agent/delete-task", { taskId: "t", confirm: true }],
    ["set_builder_mode", { taskId: "t", mode: "full" }, "/api/agent/set-builder-mode", { taskId: "t", mode: "full" }],
    ["start_coding", { taskId: "t" }, "/api/agent/start-coding", { taskId: "t", mode: null, repoPath: null }],
    ["coding_status", {}, "/api/agent/coding-status", { taskId: null, jobId: null }],
    ["repo_roots_list", {}, "/api/agent/list-repo-roots", {}],
    ["repo_root_add", { path: "/repo" }, "/api/agent/add-repo-root", { path: "/repo", label: null }],
    ["list_project", { projectId: "p" }, "/api/agent/list-project", { projectId: "p" }],
    ["propose_tasks", { projectId: "p", tasks: [{ title: "One" }] }, "/api/agent/propose-tasks", { projectId: "p", tasks: [{ title: "One", notes: null, assigneeName: null }] }],
    ["update_brief", { projectId: "p", brief: "# Brief" }, "/api/agent/update-brief", { projectId: "p", brief: "# Brief" }],
    ["list_members", {}, "/api/agent/list-members", { projectId: null }],
    ["assign_task", { taskId: "t" }, "/api/agent/assign-task", { taskId: "t", memberName: null, memberId: null }],
  ];
  try {
    for (const [name, args, path, body] of cases) {
      assert.equal(await tools[name].execute(args), "ok");
      assert.deepEqual(calls.pop(), { path, body }, name);
    }
  } finally { globalThis.fetch = originalFetch; }
});

test("transport normalizes URL, sends headers, and returns response text", async () => {
  const originalUrl = process.env.PLANNER_API_URL;
  const originalKey = process.env.PLANNER_API_KEY;
  const originalFetch = globalThis.fetch;
  process.env.PLANNER_API_URL = "https://planner.example///";
  process.env.PLANNER_API_KEY = "test-key";
  let request;
  try {
    globalThis.fetch = async (url, init) => {
      request = { url, init };
      return { ok: true, status: 200, text: async () => "{\"ok\":true}" };
    };
    const tools = (await PlannerBackendPlugin({})).tool;
    assert.equal(await tools.list_board.execute({}), "{\"ok\":true}");
    assert.equal(request.url, "https://planner.example/api/agent/board");
    assert.equal(request.init.method, "POST");
    assert.deepEqual(request.init.headers, { "Content-Type": "application/json", "X-Planner-Key": "test-key" });
    assert.equal(request.init.body, "{}");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalUrl === undefined) delete process.env.PLANNER_API_URL; else process.env.PLANNER_API_URL = originalUrl;
    if (originalKey === undefined) delete process.env.PLANNER_API_KEY; else process.env.PLANNER_API_KEY = originalKey;
  }
});

test("transport bounds HTTP details and converts network failures", async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, status: 418, text: async () => "x".repeat(500) });
    let tools = (await PlannerBackendPlugin({})).tool;
    const httpError = JSON.parse(await tools.list_board.execute({}));
    assert.equal(httpError.error, "api 418");
    assert.equal(httpError.detail.length, 300);

    globalThis.fetch = async () => { throw new Error("offline"); };
    tools = (await PlannerBackendPlugin({})).tool;
    assert.deepEqual(JSON.parse(await tools.list_board.execute({})), { error: "network_error", detail: "offline" });
  } finally { globalThis.fetch = originalFetch; }
});

test("config sync preserves user rules, refreshes managed roots, and retains them on failure", async () => {
  const originalFetch = globalThis.fetch;
  const responses = [
    { ok: true, status: 200, body: JSON.stringify({ roots: [{ path: "/repo-a/" }] }) },
    { ok: true, status: 200, body: JSON.stringify({ roots: [{ path: "/repo-b" }] }) },
    { ok: false, status: 500, body: "down" },
  ];
  globalThis.fetch = async () => {
    const response = responses.shift() ?? { ok: false, status: 500, body: "down" };
    return { ok: response.ok, status: response.status, text: async () => response.body };
  };
  try {
    const hooks = await PlannerBackendPlugin({});
    const config = { permission: { external_directory: { "~/manual/**": "ask" } } };
    await hooks.config(config);
    assert.deepEqual(config.permission.external_directory, { "~/manual/**": "ask", "/repo-a/**": "allow" });
    assert.equal(config.command["install-persona"].description, "Install the newest builder persona release from GitHub");

    const realNow = Date.now;
    Date.now = () => realNow() + 120_000;
    try {
      await hooks["tool.execute.before"]({ tool: "read" });
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(config.permission.external_directory, { "~/manual/**": "ask", "/repo-b/**": "allow" });
      Date.now = () => realNow() + 240_000;
      await hooks["tool.execute.before"]({ tool: "read" });
      await new Promise((resolve) => setImmediate(resolve));
      assert.deepEqual(config.permission.external_directory, { "~/manual/**": "ask", "/repo-b/**": "allow" });
    } finally { Date.now = realNow; }
  } finally { globalThis.fetch = originalFetch; }
});

test("question hooks signal and clear using session precedence and tolerate failures", async () => {
  const originalFetch = globalThis.fetch;
  const originalSession = process.env.OPENCODE_SESSION;
  const calls = [];
  process.env.OPENCODE_SESSION = "env-session";
  globalThis.fetch = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    if (calls.length === 3) throw new Error("offline");
    return { ok: true, status: 200, text: async () => "{}" };
  };
  try {
    const hooks = await PlannerBackendPlugin({});
    await hooks["tool.execute.before"]({ tool: "question", sessionID: "input-session" });
    await hooks["tool.execute.after"]({ tool: "question" });
    await hooks["tool.execute.before"]({ tool: "question" });
    assert.match(calls[0].url, /\/api\/agent\/needs-action$/);
    assert.equal(calls[0].body.sessionId, "input-session");
    assert.match(calls[1].url, /\/api\/agent\/clear-action$/);
    assert.equal(calls[1].body.sessionId, "env-session");
  } finally {
    globalThis.fetch = originalFetch;
    if (originalSession === undefined) delete process.env.OPENCODE_SESSION; else process.env.OPENCODE_SESSION = originalSession;
  }
});
