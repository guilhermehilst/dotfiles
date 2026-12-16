// Painel do projeto: Git/PRs e serviços locais do terminal em foco.
// props.role = "toggle" desenha o botão da tab bar; sem role, o painel.
import { View, div, svg } from "gpui-kit";
import { h_flex, v_flex } from "gpui-base";
import { exec, spaces, focused, layout, theme, run, window, checking, home, props, nextCommand } from "herdr";
import { GIT_SCRIPT, PR_SCRIPT, SERVICES_SCRIPT, parseGit, parsePrs, parseServices, checks, review, basename, shortPath } from "./data.js";

const NODE = "dotfiles-panel";
const ICON = (name) => `mods/dotfiles-panel/${name}.svg`;
const CHROME = (name) => `mods/workspace-chrome/${name}.svg`;
const CLEAR = "#00000000";
const REFRESH_MS = 15000;
const PRS_MS = 60000;

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const clock = (ms) => new Date(ms).toTimeString().slice(0, 8);

function findNode(node, id) {
  if (!node || typeof node !== "object") return null;
  if (node.id === id) return node;
  for (const child of node.children ?? []) {
    const found = findNode(child, id);
    if (found) return found;
  }
  return null;
}

const panelShown = () => {
  const node = findNode(layout(), NODE);
  return Boolean(node) && !node.hidden;
};

// O terminal em foco decide a pasta; sem ele, a pasta do space mostrado.
function context() {
  const f = focused();
  const all = spaces();
  const space = all.find((s) => s.id === f?.space) ?? all.find((s) => s.active) ?? null;
  return { folder: f?.cwd || space?.folder || home(), machine: space?.machine ?? null };
}

export default class ProjectPanel extends View {
  init(_props, cx) {
    this.role = props()?.role ?? "panel";
    if (this.role === "toggle") {
      // O botão está sempre visível no layout, então é ele que recebe os comandos globais do keys.json:
      // - "dotfiles-panel.new-space" (cmd-n, ctrl-a n): novo space na home, que o keys.json não sabe expandir;
      // - "dotfiles-panel.fullscreen" (cmd-enter): o app não tem comando de fullscreen, mas o gpui-kit tem.
      //   É o `window` global do gpui-kit, e não o `window()` importado de "herdr".
      if (checking()) return;
      cx.spawn(async () => {
        for (;;) {
          const c = await nextCommand();
          if (c === "new-space") run("space.new", { folder: home(), machine: "" });
          else if (c === "fullscreen") globalThis.window.toggle_fullscreen();
        }
      });
      return;
    }
    this.tab = localStorage.getItem("tab") === "svc" ? "svc" : "git";
    this.key = null;
    this.ctx = null;
    this.git = null;
    this.prs = null;
    this.svc = null;
    this.errors = {};
    this.loading = new Set();
    this.busy = null;
    this.notice = null;
    this.updated = 0;
    this.prsAt = 0;
    this.wasShown = false;
    if (checking()) return;
    cx.timer.every(2000, (cx) => this.tick(cx));
    this.tick(cx);
    // Atalhos do keys.json: "dotfiles-panel.git", ".svc" e ".refresh".
    cx.spawn(async (cx) => {
      for (;;) {
        const c = await nextCommand();
        if (c === "git" || c === "svc") { this.tab = c; localStorage.setItem("tab", c); }
        else if (c === "refresh") this.refresh(cx, context());
        cx.notify();
      }
    });
  }

  // Só trabalha com o painel visível: relê ao mudar de pasta, ao reaparecer e a cada 15 s.
  tick(cx) {
    const shown = panelShown() && window()?.visible !== false;
    if (!shown) { this.wasShown = false; return; }
    const now = Date.now();
    if (this.notice && now > this.notice.until) { this.notice = null; cx.notify(); }
    const ctx = context();
    const changed = JSON.stringify([ctx.folder, ctx.machine]) !== this.key;
    const reappeared = !this.wasShown;
    this.wasShown = true;
    if (!changed && this.loading.size) return;
    if (changed || reappeared || now - this.updated >= REFRESH_MS) {
      this.refresh(cx, ctx, { prs: changed || reappeared || now - this.prsAt >= PRS_MS, reset: changed });
    }
  }

  refresh(cx, ctx = context(), { prs = true, reset = false } = {}) {
    const key = JSON.stringify([ctx.folder, ctx.machine]);
    if (reset) {
      this.git = null; this.prs = null; this.svc = null;
      this.errors = {}; this.loading.clear();
    }
    this.key = key;
    this.ctx = ctx;
    this.updated = Date.now();
    if (prs) this.prsAt = Date.now();
    cx.spawn(async (cx) => {
      await this.load(cx, "git", GIT_SCRIPT, ctx.folder, ctx.machine, key, parseGit, 15000);
      if (this.key !== key) return;
      const repo = this.git?.kind === "repo";
      const root = repo ? this.git.top : ctx.folder;
      const jobs = [this.load(cx, "svc", SERVICES_SCRIPT, root, ctx.machine, key, parseServices, 25000)];
      if (prs && repo) jobs.push(this.load(cx, "prs", PR_SCRIPT, root, ctx.machine, key, parsePrs, 25000));
      await Promise.all(jobs);
    });
  }

  // Lê uma parte (git, svc ou prs). Erros de execução ou de parse aparecem no painel.
  async load(cx, name, script, root, machine, key, parse, timeout) {
    this.loading.add(name);
    cx.notify();
    try {
      const r = await this.sh(script, root, machine, timeout);
      if (this.key !== key) return;
      if (r.error) this.errors[name] = r.error;
      else { this[name] = parse(r.stdout); delete this.errors[name]; }
    } catch (e) {
      if (this.key === key) this.errors[name] = `erro interno: ${e?.message ?? e}`;
    } finally {
      if (this.key === key) this.loading.delete(name);
      cx.notify();
    }
  }

  async sh(script, arg, machine, timeout) {
    try {
      const r = await exec("sh", ["-c", script, "sh", arg], { on: machine, timeout });
      return { stdout: r.stdout };
    } catch (e) {
      return { error: String(e?.message ?? e) };
    }
  }

  // Uma ação por vez; o resultado aparece na linha de aviso e os dados são relidos.
  act(cx, label, cmd, args, { cwd, refresh = true, timeout = 120000 } = {}) {
    if (this.busy) return;
    const machine = this.ctx?.machine ?? null;
    this.busy = { label };
    cx.notify();
    cx.spawn(async (cx) => {
      let r;
      try { r = await exec(cmd, args, { cwd, on: machine, timeout }); }
      catch (e) { r = { code: -1, stdout: "", stderr: String(e?.message ?? e) }; }
      this.busy = null;
      const ok = r.code === 0;
      const why = (r.stderr || r.stdout || "falhou").trim().split("\n").filter(Boolean).pop();
      this.notice = { text: ok ? `${label}: ok` : `${label}: ${why}`, level: ok ? "ok" : "error", until: Date.now() + (ok ? 4000 : 8000) };
      cx.notify();
      if (refresh) this.refresh(cx, this.ctx ?? context(), { prs: false });
    });
  }

  open(url) {
    exec("open", [url]).catch(() => {});
  }

  root() {
    return this.git?.kind === "repo" ? this.git.top : this.ctx?.folder ?? "";
  }

  running() {
    const s = this.svc;
    if (!s) return 0;
    const compose = s.compose?.services.filter((x) => x.state === "running").length ?? 0;
    const overmind = s.overmind?.running ? s.overmind.processes.filter((p) => p.status === "running").length : 0;
    return compose + overmind;
  }

  // ---------- Peças ----------

  iconButton(t, id, icon, label, onClick, { spinning = false, disabled = false } = {}) {
    const glyph = svg(icon).size(14);
    return div().id(id).size(26).flex_none().flex().items_center().justify_center().rounded(6)
      .text_color(t.muted).tooltip(label)
      .when(disabled, (el) => el.opacity(0.4))
      .when(!disabled, (el) => el.hover((s) => s.bg(t.hover).text_color(t.foreground)).on_click((_e, cx) => onClick(cx)))
      .child(spinning ? glyph.spin(900) : glyph);
  }

  textButton(t, id, label, onClick, primary = false) {
    const disabled = Boolean(this.busy);
    return div().id(id).h(24).px(9).flex_none().flex().items_center().rounded(6).text_size(11.5).font_medium()
      .when(primary, (el) => el.bg(t.solid).text_color(t.solid_foreground))
      .when(!primary, (el) => el.border(1).border_color(t.border).text_color(t.foreground))
      .when(disabled, (el) => el.opacity(0.5))
      .when(!disabled, (el) => el.hover((s) => s.bg(primary ? t.solid : t.hover)).on_click((_e, cx) => onClick(cx)))
      .child(label);
  }

  section(t, title, count, rows, { color, right } = {}) {
    return v_flex().gap(2)
      .child(h_flex().h(24).gap(6).items_center()
        .child(div().text_size(11).font_semibold().text_color(color ?? t.dim).child(count != null ? `${title} · ${count}` : title))
        .child(div().flex_1())
        .when(Boolean(right), (el) => el.child(right)))
      .children(rows);
  }

  placeholder(t, text) {
    return div().text_color(t.dim).loop("opacity", { from: 0.4, to: 1, period: 1200 }).child(text);
  }

  message(t, title, body, error = false) {
    return v_flex().gap(4).p(12).rounded(9).border(1).border_color(t.border).bg(t.surface)
      .child(div().font_medium().text_color(error ? t.ansi1 : t.foreground).child(title))
      .when(Boolean(body), (el) => el.child(div().text_size(11.5).text_color(t.dim).child(body)));
  }

  row(t, id, { dot, title, detail, actions = [], link = null, tooltip = null }) {
    return h_flex().id(id).h(40).gap(10).px(8).rounded(7).items_center().hover((s) => s.bg(t.hover))
      .when(Boolean(tooltip), (el) => el.tooltip(tooltip))
      .child(div().size(7).rounded(4).flex_none().bg(dot))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(div().truncate().font_medium().child(title))
        .when(Boolean(detail), (el) => el.child(div().truncate().text_size(11.5).text_color(t.dim).child(detail))))
      .when(Boolean(link) && !this.ctx?.machine, (el) => el.child(this.iconButton(t, `${id}-open`, ICON("external"), "Abrir no navegador", () => this.open(link))))
      .children(actions.map(([label, icon, fn], i) => this.iconButton(t, `${id}-a${i}`, icon, label, fn, { disabled: Boolean(this.busy) })));
  }

  // ---------- Botão da tab bar ----------

  renderToggle() {
    const t = theme();
    const shown = panelShown();
    return h_flex().id("dp-toggle").size_full().items_center().justify_end().pr(10)
      .child(h_flex().id("dp-toggle-button").h(28).px(10).gap(6).rounded(7).items_center().text_size(12.5)
        .text_color(shown ? t.foreground : t.muted)
        .when(shown, (el) => el.bg(t.selected))
        .hover((s) => s.bg(t.hover).text_color(t.foreground))
        .tooltip(shown ? "Esconder o painel do projeto" : "Mostrar o painel do projeto")
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => run("layout.toggle", { id: NODE }))
        .child(svg(ICON("mark")).size(14))
        .child("Projeto"));
  }

  // ---------- Painel ----------

  render() {
    if (this.role === "toggle") return this.renderToggle();
    const t = theme();
    return v_flex().id("dp-root").size_full().bg(t.background).text_size(12.5).text_color(t.foreground)
      .child(this.header(t))
      .child(this.tabs(t))
      .child(v_flex().id("dp-body").flex_1().min_h(0).overflow_y_scrollbar().px(14).py(12).gap(16)
        .children(this.tab === "git" ? this.gitView(t) : this.servicesView(t)))
      .when(Boolean(this.busy || this.notice), (el) => el.child(this.noticeBar(t)))
      .child(this.footer(t));
  }

  header(t) {
    const ctx = this.ctx ?? context();
    const top = this.root() || ctx.folder;
    const where = `${basename(top)} · ${ctx.machine ?? "este computador"}`;
    return h_flex().h(44).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
      .child(svg(ICON("mark")).size(15).flex_none().text_color(t.accent))
      .child(div().flex_none().font_semibold().text_size(13.5).child("Projeto"))
      .child(div().min_w(0).truncate().px(6).py(1).rounded(5).bg(t.raised).text_size(11.5).text_color(t.muted)
        .tooltip(shortPath(top, home())).child(where))
      .child(div().flex_1())
      .child(this.iconButton(t, "dp-refresh", this.loading.size ? CHROME("spinner") : ICON("refresh"), "Atualizar",
        (cx) => this.refresh(cx, context()), { spinning: this.loading.size > 0 }))
      .child(this.iconButton(t, "dp-close", CHROME("x"), "Fechar", () => run("layout.hide", { id: NODE })));
  }

  tabs(t) {
    const tab = (id, label, count) => {
      const active = this.tab === id;
      return h_flex().id(`dp-tab-${id}`).h(36).gap(5).items_center().border_b(2).border_color(active ? t.foreground : CLEAR)
        .text_color(active ? t.foreground : t.muted).when(active, (el) => el.font_medium())
        .hover((s) => s.text_color(t.foreground))
        .on_click((_e, cx) => { this.tab = id; localStorage.setItem("tab", id); cx.notify(); })
        .child(label)
        .when(count > 0, (el) => el.child(div().text_size(11).text_color(t.dim).child(String(count))));
    };
    return h_flex().h(36).flex_none().px(14).gap(18).items_center().border_b(1).border_color(t.border)
      .child(tab("git", "Git", this.git?.kind === "repo" ? this.git.files.length : 0))
      .child(tab("svc", "Serviços", this.running()))
      .child(div().flex_1())
      .when(this.updated > 0, (el) => el.child(div().text_size(11).text_color(t.dim).child(`atualizado ${clock(this.updated)}`)));
  }

  noticeBar(t) {
    const busy = this.busy;
    const n = this.notice;
    const color = busy ? t.muted : n.level === "error" ? t.ansi1 : t.ansi2;
    return h_flex().h(32).flex_none().px(14).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(color)
      .when(Boolean(busy), (el) => el.child(svg(CHROME("spinner")).size(12).flex_none().text_color(t.working).spin(900)))
      .child(div().min_w(0).truncate().child(busy ? `${busy.label}…` : n.text));
  }

  footer(t) {
    const g = this.git;
    const root = this.root();
    const local = !this.ctx?.machine;
    let left = "";
    const right = [];
    if (this.tab === "git" && g?.kind === "repo") {
      left = [plural(g.files.length, "alteração", "alterações"), g.upstream ? `↑${g.ahead} ↓${g.behind}` : "sem upstream"].join(" · ");
      if (g.upstream) right.push(this.textButton(t, "dp-fetch", "Fetch", (cx) => this.act(cx, "git fetch", "git", ["fetch", "--prune"], { cwd: root })));
      if (local) right.push(this.iconButton(t, "dp-browse", ICON("external"), "Abrir no GitHub",
        (cx) => this.act(cx, "abrir no GitHub", "gh", ["browse"], { cwd: root, refresh: false }), { disabled: Boolean(this.busy) }));
    } else if (this.tab === "svc" && this.svc) {
      left = `${plural(this.running(), "serviço rodando", "serviços rodando")}`;
    }
    return h_flex().h(40).flex_none().px(14).gap(8).items_center().border_t(1).border_color(t.border).text_size(11.5).text_color(t.dim)
      .child(div().flex_1().min_w(0).truncate().child(left))
      .children(right);
  }

  // ---------- Git ----------

  gitView(t) {
    const g = this.git;
    const folder = shortPath(this.ctx?.folder, home());
    if (!g) return [this.errors.git ? this.message(t, "Não deu para ler o git", this.errors.git, true) : this.placeholder(t, "Lendo o git…")];
    if (g.kind === "nodir") return [this.message(t, "Pasta não encontrada", folder)];
    if (g.kind === "norepo") return [this.message(t, "Fora de um repositório git", folder)];
    return [this.gitHeadline(t, g), this.gitCounts(t, g), this.filesSection(t, g), this.unpushedSection(t, g), this.prSection(t, g), this.minePrsSection(t)].filter(Boolean);
  }

  gitHeadline(t, g) {
    const root = g.top;
    let title, tone, action = null;
    if (g.conflicts) { title = `${plural(g.conflicts, "conflito", "conflitos")} para resolver`; tone = t.ansi1; }
    else if (g.ahead && g.behind) { title = `Divergiu de ${g.upstream}`; tone = t.ansi3; }
    else if (g.behind) {
      title = `${plural(g.behind, "commit", "commits")} para puxar`; tone = t.ansi3;
      action = this.textButton(t, "dp-pull", "Pull", (cx) => this.act(cx, "git pull", "git", ["pull", "--ff-only"], { cwd: root }), true);
    } else if (g.ahead) {
      title = `${plural(g.ahead, "commit", "commits")} para enviar`; tone = t.accent;
      action = this.textButton(t, "dp-push", "Push", (cx) => this.act(cx, "git push", "git", ["push"], { cwd: root }), true);
    } else if (!g.upstream && !g.detached) { title = "Branch sem upstream"; tone = t.muted; }
    else { title = g.files.length ? "Em dia com o remoto" : "Tudo limpo"; tone = t.ansi2; }
    const last = g.last ? `${g.last.sha} ${g.last.subject} · ${g.last.when}` : "sem commits";
    return h_flex().gap(10).items_center().p(12).rounded(9).border(1).border_color(t.border).bg(t.surface)
      .child(svg(CHROME("git-branch")).size(16).flex_none().text_color(tone))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(h_flex().gap(6).items_center().min_w(0)
          .child(div().min_w(0).truncate().font_semibold().text_size(13.5).child(g.branch))
          .when(Boolean(g.upstream), (el) => el.child(div().flex_none().text_size(11.5).text_color(t.dim).child(`→ ${g.upstream}`))))
        .child(div().text_size(12).text_color(tone).child(title))
        .child(div().truncate().text_size(11.5).text_color(t.dim).tooltip(last).child(last)))
      .when(Boolean(action), (el) => el.child(action));
  }

  gitCounts(t, g) {
    const cell = (n, label, color, last = false) => v_flex().flex_1().py(8).items_center().gap(2)
      .when(!last, (el) => el.border_r(1).border_color(t.border))
      .child(div().text_size(16).font_semibold().text_color(n ? color : t.dim).child(String(n)))
      .child(div().text_size(11).text_color(n ? color : t.dim).child(label));
    return h_flex().rounded(9).border(1).border_color(t.border)
      .child(cell(g.staged, "Staged", t.ansi2))
      .child(cell(g.unstaged, "Alterados", t.ansi3))
      .child(cell(g.untracked, "Novos", t.accent))
      .child(cell(g.unpushed.length, "Não enviados", t.accent, true));
  }

  filesSection(t, g) {
    if (!g.files.length) return null;
    const color = (c) => c === "A" ? t.ansi2 : c === "D" || c === "U" ? t.ansi1 : c === "?" ? t.dim : c === "R" ? t.accent : t.ansi3;
    const max = 12;
    const rows = g.files.slice(0, max).map((f, i) => {
      const slash = f.path.lastIndexOf("/");
      return h_flex().id(`dp-file-${i}`).h(24).gap(8).px(8).items_center().min_w(0).rounded(6).hover((s) => s.bg(t.hover)).tooltip(f.path)
        .child(div().w(12).flex_none().text_size(11.5).font_semibold().text_color(color(f.code)).child(f.code))
        .child(div().flex_none().max_w(200).truncate().child(f.path.slice(slash + 1)))
        .child(div().flex_1().min_w(0).truncate().text_size(11.5).text_color(t.dim).child(slash >= 0 ? f.path.slice(0, slash) : ""));
    });
    if (g.files.length > max) rows.push(div().px(8).text_size(11.5).text_color(t.dim).child(`+ ${plural(g.files.length - max, "arquivo", "arquivos")}`));
    return this.section(t, "ALTERAÇÕES", g.files.length, rows, { color: g.conflicts ? t.ansi1 : t.ansi3 });
  }

  unpushedSection(t, g) {
    if (!g.unpushed.length) return null;
    const rows = g.unpushed.slice(0, 8).map((c, i) => h_flex().id(`dp-commit-${i}`).h(24).gap(8).px(8).items_center().min_w(0).tooltip(c.subject)
      .child(div().flex_none().text_size(11.5).text_color(t.dim).child(c.sha))
      .child(div().flex_1().min_w(0).truncate().child(c.subject)));
    if (g.unpushed.length > 8) rows.push(div().px(8).text_size(11.5).text_color(t.dim).child(`+ ${plural(g.unpushed.length - 8, "commit", "commits")}`));
    return this.section(t, "NÃO ENVIADOS", g.unpushed.length, rows, { color: t.accent });
  }

  prRow(t, pr, id, showBranch) {
    const c = checks(pr.statusCheckRollup);
    const r = review(pr.reviewDecision);
    const state = pr.isDraft ? "rascunho" : ({ MERGED: "mergeado", CLOSED: "fechado" }[pr.state] ?? "aberto");
    const stateColor = pr.state === "MERGED" ? t.ansi5 : pr.state === "CLOSED" ? t.ansi1 : pr.isDraft ? t.dim : t.ansi2;
    const reviewColor = pr.reviewDecision === "APPROVED" ? t.ansi2 : pr.reviewDecision === "CHANGES_REQUESTED" ? t.ansi1 : t.dim;
    return h_flex().id(id).gap(10).items_center().py(6).px(8).rounded(7).hover((s) => s.bg(t.hover))
      .tooltip(pr.url).on_click(() => this.open(pr.url))
      .child(svg(ICON("pull-request")).size(14).flex_none().text_color(stateColor))
      .child(v_flex().flex_1().min_w(0).gap(1)
        .child(h_flex().gap(6).min_w(0)
          .child(div().flex_none().text_color(t.dim).child(`#${pr.number}`))
          .child(div().min_w(0).truncate().font_medium().child(pr.title)))
        .child(h_flex().gap(8).min_w(0).text_size(11.5).text_color(t.dim)
          .child(div().flex_none().text_color(stateColor).child(state))
          .when(c.fail > 0, (el) => el.child(div().flex_none().text_color(t.ansi1).child(`✗ ${c.fail}`)))
          .when(c.pending > 0, (el) => el.child(div().flex_none().text_color(t.ansi3).child(`● ${c.pending}`)))
          .when(c.pass > 0, (el) => el.child(div().flex_none().text_color(t.ansi2).child(`✓ ${c.pass}`)))
          .when(Boolean(r), (el) => el.child(div().flex_none().text_color(reviewColor).child(r)))
          .when(showBranch && Boolean(pr.headRefName), (el) => el.child(div().min_w(0).truncate().child(pr.headRefName)))))
      .child(svg(CHROME("chevron-right")).size(12).flex_none().text_color(t.dim));
  }

  prSection(t, g) {
    const p = this.prs;
    const title = "PULL REQUEST";
    if (!p) return this.section(t, title, null, [this.errors.prs ? div().text_size(11.5).text_color(t.ansi1).child(this.errors.prs) : this.placeholder(t, "Consultando o GitHub…")]);
    if (p.current) return this.section(t, title, null, [this.prRow(t, p.current, "dp-pr-current", false)]);
    const why = p.error ?? `Nenhum PR para ${g.branch}`;
    return this.section(t, title, null, [div().px(8).text_size(11.5).text_color(p.error ? t.ansi1 : t.dim).child(why)]);
  }

  minePrsSection(t) {
    const p = this.prs;
    if (!p || p.error) return null;
    const mine = (p.mine ?? []).filter((pr) => pr.number !== p.current?.number);
    if (!mine.length) return null;
    return this.section(t, "MEUS PRS ABERTOS", mine.length, mine.map((pr) => this.prRow(t, pr, `dp-pr-${pr.number}`, true)), { color: t.accent });
  }

  // ---------- Serviços ----------

  servicesView(t) {
    const s = this.svc;
    if (!s) return [this.errors.svc ? this.message(t, "Não deu para ler os serviços", this.errors.svc, true) : this.placeholder(t, "Lendo os serviços…")];
    if (!s.compose && !s.overmind && !s.ports.length) {
      return [this.message(t, "Nenhum serviço neste projeto", "Sem compose.yaml, Procfile ou portas abertas por processos desta pasta.")];
    }
    return [this.composeSection(t, s.compose), this.overmindSection(t, s.overmind), this.portsSection(t, s.ports)].filter(Boolean);
  }

  composeSection(t, c) {
    if (!c) return null;
    const root = this.root();
    const up = c.services.filter((s) => s.state === "running").length;
    const dc = ["compose", "-f", c.file];
    const right = h_flex().gap(4)
      .child(this.textButton(t, "dp-compose-up", "Subir tudo", (cx) => this.act(cx, "docker compose up", "docker", [...dc, "up", "-d"], { cwd: root })))
      .when(up > 0, (el) => el.child(this.textButton(t, "dp-compose-stop", "Parar tudo", (cx) => this.act(cx, "docker compose stop", "docker", [...dc, "stop"], { cwd: root }))));
    const rows = c.services.map((s) => this.row(t, `dp-compose-${s.name}`, {
      dot: s.state === "running" ? (s.health === "unhealthy" ? t.ansi3 : t.ansi2) : s.state === "restarting" ? t.ansi3 : t.dim,
      title: s.name,
      detail: [s.health && s.health !== "healthy" ? `${s.status} (${s.health})` : s.status, ...s.ports.map((p) => `:${p}`)].join(" · "),
      link: s.ports[0] ? `http://localhost:${s.ports[0]}` : null,
      actions: s.state === "running"
        ? [["Parar", ICON("stop"), (cx) => this.act(cx, `parar ${s.name}`, "docker", [...dc, "stop", s.name], { cwd: root })]]
        : [["Iniciar", ICON("play"), (cx) => this.act(cx, `iniciar ${s.name}`, "docker", [...dc, "up", "-d", s.name], { cwd: root })]],
    }));
    if (c.error) rows.unshift(div().px(8).text_size(11.5).text_color(t.ansi1).child(c.error));
    return this.section(t, `DOCKER COMPOSE (${c.file})`, `${up}/${c.services.length}`, rows, { right });
  }

  overmindSection(t, o) {
    if (!o) return null;
    const root = this.root();
    if (o.missing) return this.section(t, "OVERMIND", null, [div().px(8).text_size(11.5).text_color(t.dim).child(`${o.file} encontrado, mas o overmind não está instalado`)]);
    const startArgs = o.file === "Procfile.dev" ? ["start", "-f", "Procfile.dev"] : ["start"];
    const alive = o.processes.filter((p) => p.status === "running").length;
    const right = o.running
      ? this.textButton(t, "dp-overmind-quit", "Parar tudo", (cx) => this.act(cx, "overmind quit", "overmind", ["quit"], { cwd: root }))
      : this.textButton(t, "dp-overmind-start", "Iniciar", () => run("tab.new", { name: "overmind", folder: root, argv: ["overmind", ...startArgs] }), true);
    const rows = o.processes.map((p) => this.row(t, `dp-overmind-${p.name}`, {
      dot: !o.running ? t.dim : p.status === "running" ? t.ansi2 : t.ansi1,
      title: p.name,
      detail: !o.running ? "parado" : [p.status ?? "?", p.pid ? `pid ${p.pid}` : null].filter(Boolean).join(" · "),
      actions: !o.running ? [] : [
        ["Reiniciar", ICON("restart"), (cx) => this.act(cx, `reiniciar ${p.name}`, "overmind", ["restart", p.name], { cwd: root })],
        ["Parar", ICON("stop"), (cx) => this.act(cx, `parar ${p.name}`, "overmind", ["stop", p.name], { cwd: root })],
      ],
    }));
    return this.section(t, `OVERMIND (${o.file})`, o.running ? `${alive}/${o.processes.length}` : "parado", rows, { right });
  }

  portsSection(t, ports) {
    if (!ports.length) return null;
    const rows = ports.map((p) => this.row(t, `dp-port-${p.pid}-${p.port}`, {
      dot: t.ansi2,
      title: `:${p.port}`,
      detail: `${p.command} · pid ${p.pid}`,
      link: `http://localhost:${p.port}`,
    }));
    return this.section(t, "PORTAS ABERTAS", ports.length, rows);
  }
}
