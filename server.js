const http = require("http");
const { spawn } = require("child_process");
const crypto = require("crypto");

const PORT = 8080;
const jobs = new Map();

const server = http.createServer(async (req, res) => {
  if (req.method === "GET" && req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok", runtime: "unikraft", jobs: jobs.size }));
    return;
  }

  if (req.method === "POST" && req.url === "/prompt") {
    let body = "";
    for await (const chunk of req) body += chunk;

    let parsed;
    try { parsed = JSON.parse(body); } catch {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Invalid JSON" }));
      return;
    }

    const { prompt, max_turns } = parsed;
    if (!prompt) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Missing 'prompt' field" }));
      return;
    }

    const jobId = crypto.randomUUID();
    const job = { id: jobId, status: "running", prompt: prompt.slice(0, 100), started: Date.now(), output: "", stderr: "", exit_code: null };
    jobs.set(jobId, job);

    console.log(`[${new Date().toISOString()}] Job ${jobId}: ${prompt.slice(0, 100)}...`);

    const args = ["-p", "--output-format", "json", "--dangerously-skip-permissions"];
    if (max_turns) args.push("--max-turns", String(max_turns));
    args.push(prompt);

    // IS_SANDBOX=1 bypasses Claude Code's root check for --dangerously-skip-permissions
    const child = spawn("claude", args, {
      stdio: ["ignore", "pipe", "pipe"],  // /dev/null stdin — prevents hanging
      env: { ...process.env, HOME: "/root", IS_SANDBOX: "1" },
      timeout: 300000
    });

    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (code) => {
      job.output = stdout;
      job.stderr = stderr;
      job.exit_code = code || 0;
      job.status = "completed";
      job.duration_ms = Date.now() - job.started;
      console.log(`[${new Date().toISOString()}] Job ${jobId} completed (exit=${job.exit_code}, ${job.duration_ms}ms, output=${job.output.length}b)`);
    });
    child.on("error", (err) => {
      job.stderr = err.message;
      job.exit_code = 1;
      job.status = "completed";
      job.duration_ms = Date.now() - job.started;
      console.log(`[${new Date().toISOString()}] Job ${jobId} error: ${err.message}`);
    });

    // Return immediately
    res.writeHead(202, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ job_id: jobId, status: "running" }));
    return;
  }

  if (req.method === "GET" && req.url.startsWith("/job/")) {
    const jobId = req.url.slice(5);
    const job = jobs.get(jobId);
    if (!job) {
      res.writeHead(404, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "Job not found" }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(job));
    return;
  }

  if (req.method === "GET" && req.url === "/jobs") {
    const summary = [...jobs.values()].map(j => ({
      id: j.id, status: j.status, prompt: j.prompt,
      duration_ms: j.status === "completed" ? j.duration_ms : Date.now() - j.started
    }));
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(summary));
    return;
  }

  res.writeHead(404, { "Content-Type": "application/json" });
  res.end(JSON.stringify({ error: "POST /prompt, GET /job/:id, GET /jobs, GET /health" }));
});

server.listen(PORT, () => {
  console.log(`Claude Code sandbox server listening on :${PORT}`);
});
