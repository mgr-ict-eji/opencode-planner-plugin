import { tool } from "@opencode-ai/plugin";
import { createPersonaInstaller } from "./persona-installer.js";

const DEFAULT_BASE_URL = "http://localhost:5099";
const SYNC_INTERVAL_MS = 60_000;

function runtimeSettings() {
  return {
    baseUrl: (process.env.PLANNER_API_URL || DEFAULT_BASE_URL).replace(/\/+$/, ""),
    apiKey: process.env.PLANNER_API_KEY || "",
  };
}

function createPlannerPost(fetchImpl = (...args) => fetch(...args)) {
  return async function plannerPost(path, body = {}) {
    const { baseUrl, apiKey } = runtimeSettings();
    try {
      const response = await fetchImpl(`${baseUrl}/${String(path).replace(/^\/+/, "")}`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Planner-Key": apiKey,
        },
        body: JSON.stringify(body ?? {}),
      });
      const text = await response.text();
      if (!response.ok) {
        return JSON.stringify({ error: `api ${response.status}`, detail: text.slice(0, 300) });
      }
      return text;
    } catch (error) {
      return JSON.stringify({
        error: "network_error",
        detail: error instanceof Error ? error.message.slice(0, 300) : "Planner API request failed",
      });
    }
  };
}

function createPlannerTools(post, installPersona) {
  return {
    get_agenda: tool({
      description: "Get the owner's calendar agenda between two local datetimes. Use to answer 'what's on my schedule' questions. Both args optional; defaults to the next 7 days from today.",
      args: {
        from: tool.schema.string().optional().describe("Local ISO start, e.g. 2026-07-21T00:00:00. Omit for today."),
        to: tool.schema.string().optional().describe("Local ISO end, e.g. 2026-07-28T00:00:00. Omit for +7 days."),
      },
      execute: (args) => post("/api/agent/agenda", { from: args.from ?? null, to: args.to ?? null }),
    }),
    find_free_slot: tool({
      description: "Find the next free time slot of a given duration in the owner's calendar (within working hours). Use before scheduling when the owner didn't give an exact time.",
      args: {
        durationMinutes: tool.schema.number().describe("Length of the slot in minutes."),
        from: tool.schema.string().optional().describe("Local ISO datetime to start searching from. Omit for now."),
      },
      execute: (args) => post("/api/agent/free-slot", { durationMinutes: args.durationMinutes, from: args.from ?? null }),
    }),
    create_event: tool({
      description: "Create a calendar event at a specific time and write it to Google Calendar. Returns the created event id and times.",
      args: {
        title: tool.schema.string().describe("Event title."),
        startISO: tool.schema.string().describe("Local ISO start datetime, e.g. 2026-07-21T15:00:00 (no timezone offset)."),
        durationMinutes: tool.schema.number().describe("Duration in minutes (default 30)."),
        notes: tool.schema.string().optional().describe("Optional description/notes."),
      },
      execute: (args) => post("/api/agent/create-event", { title: args.title, startISO: args.startISO, durationMinutes: args.durationMinutes ?? 30, notes: args.notes ?? null }),
    }),
    block_time: tool({
      description: "Block a range of time on the calendar as busy (e.g. focus time, unavailability). Writes a busy event to Google Calendar.",
      args: {
        title: tool.schema.string().describe("Label for the block, e.g. 'Deep work'."),
        startISO: tool.schema.string().describe("Local ISO start datetime, e.g. 2026-07-25T14:00:00."),
        endISO: tool.schema.string().describe("Local ISO end datetime, e.g. 2026-07-25T16:00:00."),
      },
      execute: (args) => post("/api/agent/block-time", args),
    }),
    add_task: tool({
      description: "Add a to-do task. Optionally auto-book it into the next free calendar slot. Use for items without a fixed time.",
      args: {
        title: tool.schema.string().describe("Task title."),
        durationMinutes: tool.schema.number().optional().describe("Estimated duration (default 30)."),
        priority: tool.schema.number().optional().describe("0 low, 1 normal, 2 high (default 1)."),
        autoBook: tool.schema.boolean().optional().describe("If true, immediately schedule into the next free slot."),
      },
      execute: (args) => post("/api/agent/add-task", { title: args.title, durationMinutes: args.durationMinutes ?? null, priority: args.priority ?? null, autoBook: args.autoBook ?? false }),
    }),
    attach_image: tool({
      description: "Link a previously uploaded image (by imageId) to a task or event (by taskId). Use after creating a task/event from a photo the owner sent.",
      args: {
        taskId: tool.schema.string().describe("The task/event id returned by add_task or create_event."),
        imageId: tool.schema.string().describe("The imageId provided in the user's message."),
      },
      execute: (args) => post("/api/agent/attach-image", args),
    }),
    list_board: tool({
      description: "List the Kanban board: all tasks with their column, whether they are coding tasks, builder mode, and latest job status.",
      args: {},
      execute: () => post("/api/agent/board", {}),
    }),
    move_task: tool({
      description: "Move a task to a Kanban column: Backlog, Todo, InProgress, Review, or Done.",
      args: {
        taskId: tool.schema.string().describe("The task id (GUID)."),
        column: tool.schema.string().describe("Target column: Backlog | Todo | InProgress | Review | Done."),
      },
      execute: (args) => post("/api/agent/move-task", args),
    }),
    edit_task: tool({
      description: "Edit an existing task's name and/or brief. Omitted fields are preserved; an empty brief clears it.",
      args: {
        taskId: tool.schema.string().describe("The task id (GUID)."),
        title: tool.schema.string().optional().describe("New non-empty task name. Omit to preserve it."),
        brief: tool.schema.string().optional().describe("New task brief/notes. Pass an empty string to clear it; omit to preserve it."),
      },
      execute: (args) => {
        const body = { taskId: args.taskId };
        if (args.title !== undefined) body.title = args.title;
        if (args.brief !== undefined) body.brief = args.brief;
        return post("/api/agent/edit-task", body);
      },
    }),
    delete_task: tool({
      description: "Permanently delete a task. Destructive: only call after the owner explicitly confirms deletion. Refuses tasks with a live coding job.",
      args: {
        taskId: tool.schema.string().describe("The task id (GUID)."),
        confirm: tool.schema.boolean().describe("Must be true after explicit owner confirmation."),
      },
      execute: (args) => post("/api/agent/delete-task", { taskId: args.taskId, confirm: args.confirm }),
    }),
    set_builder_mode: tool({
      description: "Set how autonomous the builder is for a coding task: 'plan' (read-only, produces a plan + diff) or 'full' (edits files and commits to a branch).",
      args: {
        taskId: tool.schema.string().describe("The task id (GUID)."),
        mode: tool.schema.string().describe("'plan' or 'full'."),
      },
      execute: (args) => post("/api/agent/set-builder-mode", args),
    }),
    start_coding: tool({
      description: "Delegate a coding task to the builder. Moves the task to InProgress and queues a build job. In 'plan' mode the builder only analyzes and proposes a diff; in 'full' mode it edits files and commits to a branch (never pushes). The task must have a repoPath inside an allowed repo root.",
      args: {
        taskId: tool.schema.string().describe("The task id (GUID) to work on."),
        mode: tool.schema.string().optional().describe("'plan' (default, read-only) or 'full' (edit + commit)."),
        repoPath: tool.schema.string().optional().describe("Absolute repo path (must be inside an allowed repo root). Optional if the task already has one."),
      },
      execute: (args) => post("/api/agent/start-coding", { taskId: args.taskId, mode: args.mode ?? null, repoPath: args.repoPath ?? null }),
    }),
    coding_status: tool({
      description: "Check the status of a coding job: queued/running/succeeded/failed/cancelled, plus a summary and the tail of the build log. Pass a taskId (latest job) or a specific jobId.",
      args: {
        taskId: tool.schema.string().optional().describe("Task id (GUID) — checks its latest job."),
        jobId: tool.schema.string().optional().describe("Specific coding job id (GUID)."),
      },
      execute: (args) => post("/api/agent/coding-status", { taskId: args.taskId ?? null, jobId: args.jobId ?? null }),
    }),
    repo_roots_list: tool({
      description: "List the directories the builder is allowed to work in (allowed repo roots), with their id, path, label, and source.",
      args: {},
      execute: () => post("/api/agent/list-repo-roots", {}),
    }),
    repo_root_add: tool({
      description: "Add a directory to the list of repos the builder is allowed to work in. SENSITIVE: only call this after the owner has explicitly confirmed the exact path in chat. The path must be absolute, exist, be a directory, and (normally) contain a .git folder.",
      args: {
        path: tool.schema.string().describe("Absolute path of the git repo directory to allow."),
        label: tool.schema.string().optional().describe("Optional friendly name."),
      },
      execute: (args) => post("/api/agent/add-repo-root", { path: args.path, label: args.label ?? null }),
    }),
    list_project: tool({
      description: "List a project's brief, members, and tasks (with column + assignee). Use when the owner asks about a project's current state or before proposing tasks.",
      args: { projectId: tool.schema.string().describe("The project id (GUID).") },
      execute: (args) => post("/api/agent/list-project", { projectId: args.projectId }),
    }),
    propose_tasks: tool({
      description: "Propose one or more tasks for a project based on its brief. Each task lands in the 'Proposed' column as a draft awaiting the owner's approval (the owner will approve/reject on the board). Match assignee by member name when the brief implies an owner.",
      args: {
        projectId: tool.schema.string().describe("The project id (GUID)."),
        tasks: tool.schema.array(tool.schema.object({
          title: tool.schema.string().describe("Short task title."),
          notes: tool.schema.string().optional().describe("Details / acceptance criteria."),
          assigneeName: tool.schema.string().optional().describe("Name of a project member to assign (matched case-insensitively)."),
        })).describe("Tasks to propose."),
      },
      execute: (args) => post("/api/agent/propose-tasks", { projectId: args.projectId, tasks: args.tasks.map((item) => ({ title: item.title, notes: item.notes ?? null, assigneeName: item.assigneeName ?? null })) }),
    }),
    update_brief: tool({
      description: "Replace a project's brief markdown. Use when the owner refines the brief during the planning conversation and asks you to save it.",
      args: {
        projectId: tool.schema.string().describe("The project id (GUID)."),
        brief: tool.schema.string().describe("New brief content (markdown)."),
      },
      execute: (args) => post("/api/agent/update-brief", args),
    }),
    list_members: tool({
      description: "List team members. With projectId, returns only that project's team; otherwise returns all known members. Use to match an assignee by name before proposing tasks.",
      args: { projectId: tool.schema.string().optional().describe("Optional project id to scope to that project's team.") },
      execute: (args) => post("/api/agent/list-members", { projectId: args.projectId ?? null }),
    }),
    assign_task: tool({
      description: "Assign an existing task to a team member by name or id. Pass either memberName (case-insensitive) or memberId.",
      args: {
        taskId: tool.schema.string().describe("The task id (GUID)."),
        memberName: tool.schema.string().optional().describe("Member name (case-insensitive match)."),
        memberId: tool.schema.string().optional().describe("Member id (GUID)."),
      },
      execute: (args) => post("/api/agent/assign-task", { taskId: args.taskId, memberName: args.memberName ?? null, memberId: args.memberId ?? null }),
    }),
    install_persona: tool({
      description: "Install the newest builder persona release from the configured GitHub repository into this project's .opencode/agent directory.",
      args: {},
      execute: (_args, context) => installPersona(context?.directory || process.cwd()),
    }),
  };
}

function responseRoots(text) {
  try {
    const data = JSON.parse(text);
    const roots = Array.isArray(data) ? data : data?.roots;
    if (!Array.isArray(roots)) return null;
    return roots.map((root) => root?.path).filter((value) => typeof value === "string" && value.trim());
  } catch {
    return null;
  }
}

export default async function PlannerBackendPlugin() {
  const post = createPlannerPost();
  const installPersona = createPersonaInstaller();
  let configRef;
  let managedPatterns = new Set();
  let lastSyncMs = 0;
  let syncPromise;

  function applyRoots(roots) {
    if (!configRef) return;
    if (!configRef.permission || typeof configRef.permission === "string") configRef.permission = {};
    const current = configRef.permission.external_directory;
    const rules = current && typeof current === "object" ? { ...current } : {};
    for (const pattern of managedPatterns) delete rules[pattern];
    managedPatterns = new Set(roots.map((root) => `${root.replace(/\/+$/, "")}/**`));
    for (const pattern of managedPatterns) rules[pattern] = "allow";
    configRef.permission.external_directory = rules;
  }

  async function syncRoots() {
    if (syncPromise) return syncPromise;
    syncPromise = (async () => {
      const text = await post("/api/agent/list-repo-roots", {});
      const roots = responseRoots(text);
      if (roots !== null) applyRoots(roots);
      lastSyncMs = Date.now();
    })().finally(() => { syncPromise = undefined; });
    return syncPromise;
  }

  async function bestEffort(path, body) {
    try { await post(path, body); } catch { /* Planner signaling must never break a tool. */ }
  }

  return {
    tool: createPlannerTools(post, installPersona),
    config: async (config) => {
      configRef = config;
      await syncRoots();
      const commands = config.command && typeof config.command === "object" ? { ...config.command } : {};
      if (!commands["install-persona"]) {
        commands["install-persona"] = {
          description: "Install the newest builder persona release from GitHub",
          template: "Call the install_persona tool, then report the installed release and files.",
        };
      }
      config.command = commands;
    },
    "tool.execute.before": async (input) => {
      if (configRef && Date.now() - lastSyncMs > SYNC_INTERVAL_MS) {
        lastSyncMs = Date.now();
        void syncRoots();
      }
      if (input?.tool === "question") {
        const sessionId = input.sessionID || process.env.OPENCODE_SESSION;
        if (sessionId) await bestEffort("/api/agent/needs-action", { sessionId, type: "question", detail: "Agent is asking a question — check the session" });
      }
    },
    "tool.execute.after": async (input) => {
      if (input?.tool === "question") {
        const sessionId = input.sessionID || process.env.OPENCODE_SESSION;
        if (sessionId) await bestEffort("/api/agent/clear-action", { sessionId });
      }
    },
  };
}
