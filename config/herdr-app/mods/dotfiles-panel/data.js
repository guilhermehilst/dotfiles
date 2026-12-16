// O que o painel lê e como interpreta. Sem imports do Herdr: main.js passa o
// `exec` e chama as funções puras de parse.

// Divide a saída dos scripts em seções marcadas por linhas "::NOME". Dentro de
// uma seção, linhas "@@..." são marcadores do próprio script (ex.: "@@NONE").
export function sections(stdout) {
  const out = {};
  let current = "";
  for (const line of (stdout ?? "").split("\n")) {
    const m = /^::([A-Z]+)$/.exec(line);
    if (m) { current = m[1]; out[current] = out[current] ?? []; continue; }
    if (current) out[current].push(line);
  }
  for (const k of Object.keys(out)) {
    while (out[k].length && out[k][out[k].length - 1] === "") out[k].pop();
  }
  return out;
}

// ---------- Git ----------

// $1: pasta do terminal em foco. Tudo num exec só.
export const GIT_SCRIPT = `
cd "$1" 2>/dev/null || { echo "::NODIR"; exit 0; }
top=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "::NOREPO"; exit 0; }
cd "$top" || exit 0
g() { git --no-optional-locks -c core.fsmonitor=false "$@"; }
echo "::TOP"; echo "$top"
echo "::UPSTREAM"; g rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>/dev/null
echo "::STATUS"; g status --porcelain=v1 --branch --untracked-files=all 2>/dev/null
echo "::UNPUSHED"; g log --format='%h%x09%s' '@{u}..HEAD' 2>/dev/null | head -n 30
echo "::LAST"; g log -1 --format='%h%x09%s%x09%cr' 2>/dev/null
`;

const CONFLICT = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

export function parseGit(stdout) {
  const s = sections(stdout);
  if ("NODIR" in s) return { kind: "nodir" };
  if ("NOREPO" in s) return { kind: "norepo" };
  const status = s.STATUS ?? [];
  const head = (status[0] ?? "").replace(/^## /, "");
  let branch = head, ahead = 0, behind = 0, detached = false;
  if (/^HEAD \(no branch\)/.test(head)) { branch = "(detached)"; detached = true; }
  else if (/^No commits yet on /.test(head)) branch = head.replace(/^No commits yet on /, "");
  else {
    const m = /^(.+?)(?:\.\.\.(\S+))?(?: \[(.+)\])?$/.exec(head);
    if (m) {
      branch = m[1];
      const counts = m[3] ?? "";
      ahead = Number(/ahead (\d+)/.exec(counts)?.[1] ?? 0);
      behind = Number(/behind (\d+)/.exec(counts)?.[1] ?? 0);
    }
  }
  const files = [];
  let staged = 0, unstaged = 0, untracked = 0, conflicts = 0;
  for (const line of status.slice(1)) {
    if (line.length < 4) continue;
    const xy = line.slice(0, 2);
    let path = line.slice(3);
    if (path.includes(" -> ")) path = path.split(" -> ").pop();
    path = path.replace(/^"(.*)"$/, "$1");
    let code;
    if (xy === "??") { untracked++; code = "?"; }
    else if (CONFLICT.has(xy)) { conflicts++; code = "U"; }
    else {
      if (xy[0] !== " ") staged++;
      if (xy[1] !== " ") unstaged++;
      code = xy.includes("D") ? "D" : xy.includes("A") ? "A" : xy.includes("R") ? "R" : "M";
    }
    files.push({ path, code, staged: xy[0] !== " " && xy[0] !== "?" });
  }
  const unpushed = (s.UNPUSHED ?? []).filter(Boolean).map((l) => {
    const [sha, ...rest] = l.split("\t");
    return { sha, subject: rest.join("\t") };
  });
  const [lastSha, lastSubject, lastWhen] = (s.LAST?.[0] ?? "").split("\t");
  return {
    kind: "repo",
    top: s.TOP?.[0] ?? "",
    upstream: s.UPSTREAM?.[0] || null,
    branch, detached, ahead, behind,
    files, staged, unstaged, untracked, conflicts,
    unpushed,
    last: lastSha ? { sha: lastSha, subject: lastSubject, when: lastWhen } : null,
  };
}

// ---------- GitHub (gh) ----------

export const PR_SCRIPT = `
cd "$1" 2>/dev/null || exit 0
command -v gh >/dev/null 2>&1 || { echo "::NOGH"; exit 0; }
echo "::CURRENT"
gh pr view --json number,title,url,state,isDraft,reviewDecision,statusCheckRollup,headRefName 2>/dev/null || echo null
echo "::MINE"
gh pr list --author "@me" --state open --limit 10 --json number,title,url,isDraft,headRefName,reviewDecision,statusCheckRollup 2>&1
`;

export function parsePrs(stdout) {
  const s = sections(stdout);
  if ("NOGH" in s) return { error: "gh não está instalado" };
  let current = null, mine = [], error = null;
  try { current = JSON.parse((s.CURRENT ?? ["null"]).join("\n") || "null"); } catch { current = null; }
  const raw = (s.MINE ?? []).join("\n");
  try { mine = JSON.parse(raw || "[]"); } catch { error = raw.split("\n").find(Boolean) ?? "gh falhou"; }
  return { current, mine, error };
}

const PASS = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);
const FAIL = new Set(["FAILURE", "ERROR", "TIMED_OUT", "CANCELLED", "ACTION_REQUIRED", "STARTUP_FAILURE"]);

// statusCheckRollup mistura CheckRun (status/conclusion) e StatusContext (state).
export function checks(rollup) {
  const out = { pass: 0, fail: 0, pending: 0 };
  for (const c of rollup ?? []) {
    const result = c.conclusion || c.state || "";
    if (PASS.has(result)) out.pass++;
    else if (FAIL.has(result)) out.fail++;
    else out.pending++;
  }
  return out;
}

export function review(decision) {
  return { APPROVED: "aprovado", CHANGES_REQUESTED: "mudanças pedidas", REVIEW_REQUIRED: "revisão pendente" }[decision] ?? null;
}

// ---------- Serviços ----------

// $1: raiz do projeto (repo git, senão a pasta do terminal).
export const SERVICES_SCRIPT = `
cd "$1" 2>/dev/null || exit 0
echo "::COMPOSE"
f=""
# Nomes padrão primeiro; senão o primeiro compose.*.yaml / docker-compose.*.yml (ex.: .local), via -f.
for c in compose.yaml compose.yml docker-compose.yml docker-compose.yaml compose.*.yaml compose.*.yml docker-compose.*.yml docker-compose.*.yaml; do [ -f "$c" ] && { f=$c; break; }; done
if [ -z "$f" ]; then echo "@@NONE"
elif ! command -v docker >/dev/null 2>&1; then echo "@@FILE $f"; echo "@@NODOCKER"
else
  echo "@@FILE $f"
  docker compose -f "$f" config --services 2>/dev/null | sed 's/^/@@SERVICE /'
  docker compose -f "$f" ps --all --format json 2>&1
fi
echo "::OVERMIND"
p=""
for c in Procfile.dev Procfile; do [ -f "$c" ] && { p=$c; break; }; done
if [ -z "$p" ]; then echo "@@NONE"
else
  echo "@@FILE $p"
  grep -E '^[A-Za-z0-9_-]+:' "$p" | cut -d: -f1 | sed 's/^/@@PROC /'
  if ! command -v overmind >/dev/null 2>&1; then echo "@@NOOVERMIND"
  elif [ -S .overmind.sock ]; then overmind status 2>&1
  else echo "@@STOPPED"; fi
fi
echo "::PORTS"
pids=$(lsof -nP -iTCP -sTCP:LISTEN -t 2>/dev/null | sort -u | paste -sd, -)
if [ -n "$pids" ]; then
  mine=$(lsof -a -d cwd -p "$pids" -Fpn 2>/dev/null | awk -v top="$(pwd -P)" '/^p/{pid=substr($0,2)} /^n/{d=substr($0,2); if (d==top || index(d, top "/")==1) print pid}' | paste -sd, -)
  [ -n "$mine" ] && lsof -a -nP -iTCP -sTCP:LISTEN -p "$mine" -Fpcn 2>/dev/null
fi
exit 0
`;

function parseCompose(lines) {
  if (!lines || lines[0] === "@@NONE") return null;
  const file = lines.find((l) => l.startsWith("@@FILE "))?.slice(7) ?? null;
  if (lines.includes("@@NODOCKER")) return { file, error: "docker não está instalado", services: [] };
  const names = lines.filter((l) => l.startsWith("@@SERVICE ")).map((l) => l.slice(10));
  const rest = lines.filter((l) => !l.startsWith("@@")).join("\n").trim();
  let rows = [];
  let error = null;
  if (rest) {
    try {
      // Versões novas imprimem um objeto por linha; antigas, um array.
      rows = rest.startsWith("[") ? JSON.parse(rest) : rest.split("\n").filter(Boolean).map((l) => JSON.parse(l));
    } catch {
      error = rest.split("\n").find(Boolean) ?? "docker compose falhou";
    }
  }
  const byService = new Map(rows.map((r) => [r.Service, r]));
  const all = [...new Set([...names, ...byService.keys()])];
  const services = all.map((name) => {
    const r = byService.get(name);
    const ports = [...new Set((r?.Publishers ?? []).filter((p) => p.PublishedPort).map((p) => p.PublishedPort))];
    return {
      name,
      state: r?.State ?? "absent",
      health: r?.Health || null,
      status: r?.Status ?? "não criado",
      ports,
    };
  });
  return { file, error, services };
}

function parseOvermind(lines) {
  if (!lines || lines[0] === "@@NONE") return null;
  const file = lines.find((l) => l.startsWith("@@FILE "))?.slice(7) ?? null;
  const declared = lines.filter((l) => l.startsWith("@@PROC ")).map((l) => l.slice(7));
  if (lines.includes("@@NOOVERMIND")) return { file, missing: true, running: false, processes: declared.map((name) => ({ name, status: null, pid: null })) };
  if (lines.includes("@@STOPPED")) return { file, running: false, processes: declared.map((name) => ({ name, status: null, pid: null })) };
  const rows = lines.filter((l) => !l.startsWith("@@") && l.trim() && !/^PROCESS\s/.test(l));
  const processes = rows.map((l) => {
    const [name, pid, status] = l.trim().split(/\s+/);
    return { name, pid: pid && pid !== "-" ? pid : null, status: status ?? null };
  });
  return { file, running: true, processes: processes.length ? processes : declared.map((name) => ({ name, status: null, pid: null })) };
}

function parsePorts(lines) {
  const out = [];
  let pid = null, command = null;
  const seen = new Set();
  for (const l of lines ?? []) {
    const k = l[0], v = l.slice(1);
    if (k === "p") pid = v;
    else if (k === "c") command = v;
    else if (k === "n") {
      const port = Number(/:(\d+)$/.exec(v)?.[1]);
      const key = `${pid}:${port}`;
      if (port && !seen.has(key)) { seen.add(key); out.push({ port, pid, command }); }
    }
  }
  return out.sort((a, b) => a.port - b.port);
}

export function parseServices(stdout) {
  const s = sections(stdout);
  return {
    compose: parseCompose(s.COMPOSE),
    overmind: parseOvermind(s.OVERMIND),
    ports: parsePorts(s.PORTS),
  };
}

// ---------- Utilidades ----------

export const basename = (p) => (p ?? "").replace(/\/+$/, "").split("/").pop() || p || "";

export function shortPath(p, home) {
  if (!p) return "";
  return home && (p === home || p.startsWith(home + "/")) ? "~" + p.slice(home.length) : p;
}
