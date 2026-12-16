// Go to a tab, or search the markdown vault. Tab switches modes.
// Tabs: spaces with something that needs you first, quiet ones folded into "earlier",
// tabs by the label the tab strip shows (an agent's live title), then new tab / new space.
// Vault: notes by name, then lines by content; Enter opens it in the tab's nvim (herdr-nvim).
// ↑/↓ or Ctrl+N/P move, Enter goes, Ctrl+D closes a tab, Esc clears the search, then leaves.

import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, InputState, Input } from "gpui-base";
import { agents, spaces, terminals, panes, focused, run, hc, exec, notify, appHome, readTextFile, theme, props, closeOverlay } from "herdr";
import { loadConfig, VAULT, listNotes, matchNotes, searchLines } from "./vault.js";

// A tab's label as the tab strip has it: a tab Herdr named (unnamed, or after its
// program) follows its agent's live title; a name the person gave stays.
const clean = (s) => (s ?? "").replace(/^[^\p{L}\p{N}\p{Ps}\p{Pi}]+/u, "").replace(/^\[ [!.] \] /, "").trim();
function tabLabel(tab, lead) {
  const prog = lead?.program?.name;
  const base = tab.named ? tab.name : prog ?? "Terminal";
  if (!lead?.program?.agent) return base;
  const live = clean(lead.title);
  const path = /^[~/]|^[A-Za-z]:\\/.test((lead.title ?? "").replace(/^[^\p{L}\p{N}~/]+/u, ""));
  const telling = live && live !== lead.terminal && live !== prog && !path && !live.includes("@") && live.toLowerCase() !== lead.program.key;
  return (tab.name === prog || !tab.named) && telling ? live : base;
}

// A long line, cut so the match shows.
function snippet(text, query) {
  const i = text.toLowerCase().indexOf(query.toLowerCase());
  return i > 40 ? `…${text.slice(i - 30)}` : text;
}

const H = { head: 27, earlier: 34, new: 34, ctx: 34, space: 34, vhead: 27, note: 34, hit: 34, vmsg: 34 };
const LIST_HEIGHT = 408;
const PICKABLE = new Set(["earlier", "new", "ctx", "space", "note", "hit"]);

export default class Picker extends View {
  init(_props, cx) {
    this.filter = "";
    this.mode = "tabs";
    this.input = InputState.new({ placeholder: "Search…" });
    this.input.on("change", (_e, cx) => {
      this.filter = this.input.value();
      this.at = 0;
      if (this.mode === "vault") this.queueSearch(cx);
      else if (this.filter) this.at = Math.max(0, this.pickable().findIndex((r) => r.kind === "ctx"));
      cx.notify();
    });
    this.input.on("submit", (_e, cx) => this.go(this.pickable()[this.at], cx));
    this.input.focus();
    cx.timer.after(600, () => this.input.focus());
    this.at = null;
    this.scroll = 0;
    this.showEarlier = false;
    this.machines = [];
    this.handle = cx.focus_handle();
    // Where nvim opens: the tab under the picker, taken now.
    const f = focused();
    this.place = f?.tab ? { tab: f.tab, space: f.space } : null;
    // The vault: its notes listed once per open, its lines searched per query.
    this.notes = null;
    this.hits = [];
    this.searching = false;
    this.seq = 0;
    this.vaultError = null;
    // Listed up front: the header shows the count, and Tab finds the names ready.
    this.loadNotes(cx);
    cx.spawn(async (cx) => {
      try {
        const r = await hc(["machine", "ls", "--json"]);
        if (r.code === 0) this.machines = (JSON.parse(r.stdout).machines ?? []).filter((m) => m.state === "connected" && !m.temporary).map((m) => m.name);
      } catch {}
      cx.notify();
    });
  }

  close() {
    closeOverlay(props().overlay);
  }

  setMode(mode, cx) {
    this.mode = mode;
    this.at = mode === "tabs" ? null : 0;
    this.scroll = 0;
    if (mode === "vault") {
      if (this.notes === null) this.loadNotes(cx);
      this.queueSearch(cx);
    }
    this.input.focus();
    cx.notify();
  }

  loadNotes(cx) {
    this.notes = [];
    cx.spawn(async (cx) => {
      try {
        await loadConfig();
        this.notes = await listNotes();
        this.vaultError = null;
      } catch (e) {
        this.vaultError = String(e.message ?? e);
      }
      cx.notify();
    });
  }

  // Content search after a short pause in typing; an older query's answer is dropped.
  queueSearch(cx) {
    const seq = ++this.seq;
    const q = this.filter.trim();
    if (q.length < 2) { this.hits = []; this.searching = false; return; }
    this.searching = true;
    cx.timer.after(150, () => {
      if (seq !== this.seq) return;
      cx.spawn(async (cx) => {
        let hits = [];
        try {
          await loadConfig();
          hits = await searchLines(q);
        } catch (e) {
          if (seq === this.seq) this.vaultError = String(e.message ?? e);
        }
        if (seq !== this.seq) return;
        this.hits = hits;
        this.searching = false;
        cx.notify();
      });
    });
  }

  tabRows() {
    const f = this.filter.toLowerCase();
    const all = agents();
    const ps = panes();
    const live = terminals().filter((x) => x.state === "live");
    const teamOf = (addrs) => {
      let n = 0;
      const walk = (a) => live.filter((x) => x.parent === a).forEach((k) => (n++, walk(k.address)));
      addrs.forEach(walk);
      return n;
    };
    const groups = spaces().map((w) => {
      const ctxs = w.tabs
        .map((ctx) => {
          const mine = all.filter((a) => a.tab === ctx.id);
          const lead = ps.find((p) => p.tab === ctx.id && p.program?.agent) ?? ps.find((p) => p.tab === ctx.id);
          return { w, ctx, mine, name: tabLabel(ctx, lead), team: teamOf(mine.map((a) => a.address)) };
        })
        .filter((c) => !f || [w.name, c.name, c.ctx.name, ...c.mine.map((a) => a.program?.name ?? "")].join(" ").toLowerCase().includes(f));
      return { w, ctxs };
    });
    const busy = groups.filter((p) => p.w.status && p.ctxs.length);
    const quiet = groups.filter((p) => !p.w.status && p.ctxs.length);
    busy.sort((a, b) => (b.w.status === "blocked") - (a.w.status === "blocked"));
    const out = [];
    const add = (p) => {
      out.push({ kind: "head", w: p.w, count: p.ctxs.length });
      for (const c of p.ctxs) out.push({ kind: "ctx", ...c });
    };
    busy.forEach(add);
    if (quiet.length) {
      out.push({ kind: "earlier", count: quiet.length });
      if (this.showEarlier || f) quiet.forEach(add);
    }
    out.push({ kind: "new" });
    out.push({ kind: "space", machine: null });
    for (const m of this.machines) out.push({ kind: "space", machine: m });
    return out;
  }

  vaultRows() {
    const q = this.filter.trim();
    if (this.vaultError) return [{ kind: "vmsg", text: this.vaultError }];
    if (!q) return [{ kind: "vmsg", text: this.notes?.length ? `${this.notes.length} notes · type to search names and contents` : "Loading notes…" }];
    const out = [];
    const notes = matchNotes(this.notes ?? [], q);
    if (notes.length) {
      out.push({ kind: "vhead", text: "Notes", count: notes.length });
      for (const path of notes) out.push({ kind: "note", path });
    }
    if (this.hits.length) {
      out.push({ kind: "vhead", text: "Lines", count: this.hits.length });
      for (const h of this.hits) out.push({ kind: "hit", ...h });
    }
    if (!out.length) out.push({ kind: "vmsg", text: this.searching || q.length < 2 ? "…" : "Nothing found" });
    return out;
  }

  rows() {
    return this.mode === "vault" ? this.vaultRows() : this.tabRows();
  }

  pickable() {
    return this.rows().filter((r) => PICKABLE.has(r.kind));
  }

  go(r, cx) {
    if (!r) return;
    if (r.kind === "earlier") {
      this.at = this.pickable().findIndex((r) => r.kind === "earlier");
      this.showEarlier = !this.showEarlier;
      this.input.focus();
      cx?.notify();
      return;
    }
    if (r.kind === "note") return this.open(r.path, 1, cx);
    if (r.kind === "hit") return this.open(r.file, r.line, cx);
    this.close();
    if (r.kind === "ctx") run("tab.select", { id: r.ctx.id });
    else if (r.kind === "new") run("tab.new");
    else if (r.kind === "space") run("space.new", { machine: r.machine ?? "" });
  }

  // In the tab's nvim through herdr-nvim; without it, nvim in a new tab. The open starts
  // before the picker closes: closing cancels this copy's pending tasks, not a started program.
  open(rel, line, cx) {
    const file = `${VAULT()}/${rel}`;
    const bin = `${appHome()}/mods/herdr-nvim/bin/herdr-nvim`;
    const args = ["open"];
    if (this.place) args.push("--tab", this.place.tab, "--space", this.place.space);
    args.push(`${file}:${line}`);
    cx.spawn(async () => {
      if ((await readTextFile(bin).catch(() => null)) === null) {
        run("tab.new", { name: rel.split("/").pop(), folder: VAULT(), argv: ["nvim", `+${line}`, file] });
        this.close();
        return;
      }
      const opening = exec(bin, args).catch((e) => ({ code: 1, stderr: String(e) }));
      this.close();
      const r = await opening;
      if (r.code !== 0) notify({ title: "Couldn't open in nvim", body: r.stderr?.trim() || `exit ${r.code}`, level: "error" });
    });
  }

  glyph(t, st) {
    if (st === "working") return svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.working).spin(900);
    return div().w(12).flex_none().text_color(t[st] ?? t.dim).child(st === "idle" ? "○" : st ? "●" : "·");
  }

  render() {
    const t = theme();
    const rows = this.rows();
    const pickable = rows.filter((r) => PICKABLE.has(r.kind));
    // Tabs open on where you are.
    if (this.at === null) this.at = Math.max(0, pickable.findIndex((r) => r.kind === "ctx" && r.w.active && r.ctx.active));
    this.at = Math.max(0, Math.min(this.at, pickable.length - 1));
    const sel = pickable[this.at];
    // One continuous strip: each row at a fixed y. Scrolling moves the strip only as far
    // as it takes to keep the selected row in view. A dialog sizes to its content, so the
    // list gets a real height.
    const tops = [];
    let y = 0;
    rows.forEach((r) => { tops.push(y); y += H[r.kind] ?? 34; });
    const total = y + 4;
    // A fixed height: the dialog stays put while results come and go.
    const height = LIST_HEIGHT;
    const fixed = total > height;
    const maxScroll = Math.max(0, total - height);
    this.scroll = Math.max(0, Math.min(this.scroll, maxScroll));
    const si = rows.indexOf(sel);
    if (si >= 0) {
      if (tops[si] < this.scroll) this.scroll = tops[si];
      if (tops[si] + (H[sel.kind] ?? 34) > this.scroll + height) this.scroll = tops[si] + (H[sel.kind] ?? 34) - height;
    }
    const place = (el, i) =>
      fixed ? el.absolute().left(0).right(0).top(tops[i] - this.scroll).h(H[rows[i].kind] ?? 34) : el;
    const visible = (i) => !fixed || (tops[i] + (H[rows[i].kind] ?? 34) > this.scroll && tops[i] < this.scroll + height);
    const pickRow = (id, r) => h_flex().id(id).h(34).flex_none().mx(6).px(10).gap(9).items_center().rounded(6).cursor_pointer()
      .when(r === sel, (el) => el.bg(t.selected)).hover((s) => s.bg(t.hover)).on_click((_e, cx) => this.go(r, cx));
    const heading = (text, count, color) => h_flex().h(27).flex_none().px(12).pt(7).gap(6).items_center().text_size(12.5)
      .text_color(color ?? t.dim).child(text).when(count != null, (el) => el.child(div().text_color(t.dim).opacity(0.6).child(String(count))));
    const q = this.filter.trim();

    const row = (r, i) => {
      if (r.kind === "head") return heading(r.w.name, r.count, r.w.status === "blocked" ? t.blocked : null);
      if (r.kind === "vhead") return heading(r.text, r.count);
      if (r.kind === "vmsg") return div().h(34).px(16).flex().items_center().text_color(this.vaultError ? t.blocked : t.dim).child(r.text);
      if (r.kind === "earlier") {
        return pickRow("pk-earlier", r).text_size(13.5).text_color(t.dim)
          .child(`earlier: ${r.count} quiet space${r.count > 1 ? "s" : ""} ${this.showEarlier ? "▴" : "▾"}`);
      }
      if (r.kind === "new" || r.kind === "space") {
        const label = r.kind === "new" ? "new tab" : r.machine ? `new space on ${r.machine}` : "new space";
        return pickRow(r.kind === "new" ? "pk-new" : `pk-space-${r.machine ?? "here"}`, r).text_color(t.muted)
          .child(div().w(16).flex_none().text_color(t.dim).child("+")).child(label);
      }
      if (r.kind === "note") {
        const slash = r.path.lastIndexOf("/");
        return pickRow(`pk-note-${i}`, r)
          .child(div().w(16).flex_none().text_color(t.dim).child("▤"))
          .child(div().flex_none().max_w(420).truncate().child(r.path.slice(slash + 1).replace(/\.md$/, "")))
          .child(div().flex_1().min_w(0).truncate().text_size(13).text_color(t.dim).opacity(0.75).child(slash > 0 ? r.path.slice(0, slash) : ""));
      }
      if (r.kind === "hit") {
        const name = r.file.slice(r.file.lastIndexOf("/") + 1).replace(/\.md$/, "");
        return pickRow(`pk-hit-${i}`, r)
          .child(div().w(16).flex_none().text_color(t.dim).child("›"))
          .child(div().flex_1().min_w(0).truncate().child(snippet(r.text, q)))
          .child(div().flex_none().max_w(220).truncate().text_size(13).text_color(t.dim).opacity(0.75).child(`${name}:${r.line}`));
      }
      const who = r.mine.map((a) => a.program?.name ?? "agent").join(" · ");
      const here = r.w.active && r.ctx.active;
      return pickRow(`pk-${r.ctx.id}`, r)
        .child(h_flex().w(16).flex_none().child(this.glyph(t, r.ctx.status)))
        .child(div().flex_1().min_w(0).truncate().when(here, (d) => d.font_semibold()).child(r.name))
        .when(r.ctx.status === "blocked", (el) => el.child(div().flex_none().text_size(13.5).text_color(t.blocked).child("needs you")))
        .when(r.ctx.status === "done", (el) => el.child(div().flex_none().text_size(13.5).text_color(t.done).child("finished")))
        .child(div().flex_none().max_w(200).truncate().text_size(13).text_color(t.dim).opacity(0.75).child(who + (r.team ? `  +${r.team}` : "")));
    };

    const tabCount = spaces().reduce((n, w) => n + w.tabs.length, 0);
    const modeTab = (mode, label) => div().id(`pk-mode-${mode}`).cursor_pointer()
      .text_color(this.mode === mode ? t.foreground : t.dim).hover((s) => s.text_color(t.foreground))
      .on_click((_e, cx) => this.setMode(mode, cx)).child(label);
    const header = h_flex().h(40).flex_none().px(14).gap(14).items_center().border_b(1).border_color(t.border).text_size(14)
      .child(div().text_size(15).font_semibold().text_color(t.foreground).child("Go to"))
      .child(h_flex().gap(12)
        .child(modeTab("tabs", `tabs ${tabCount}`))
        .child(modeTab("vault", this.notes?.length ? `vault ${this.notes.length}` : "vault")))
      .child(Input.new(this.input).flex_1().h_full().text_size(15.5).text_color(t.foreground))
      .when(this.mode === "vault" && this.searching, (el) => el.child(svg("mods/workspace-chrome/spinner.svg").size(12).flex_none().text_color(t.dim).spin(900)));

    const hint = (k, label) => h_flex().gap(4).child(div().text_color(t.muted).child(k)).child(div().text_color(t.dim).child(label));
    const footer = h_flex().h(36).flex_none().px(14).gap(14).items_center().border_t(1).border_color(t.border).text_size(13.5)
      .child(hint("↑/↓", "move"))
      .child(hint("⏎", this.mode === "vault" ? "open in nvim" : "go"))
      .child(hint("tab", this.mode === "vault" ? "tabs" : "vault"))
      .when(this.mode === "tabs", (el) => el.child(hint("^d", "close tab")))
      .child(div().flex_1())
      .child(hint("esc", this.filter ? "clear" : "close"));

    return v_flex()
      .id("picker")
      .track_focus(this.handle)
      .w_full()
      .bg(t.popover)
      .text_size(15.5)
      .text_color(t.foreground)
      // A window, not a dialog: Herdr closes a dialog on Esc before the mod sees it, and
      // Esc here clears the search first. Presses stay here so they don't drag the window.
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => {
        const k = e.key;
        const ctrl = e.modifiers?.control;
        if (k === "escape") {
          if (this.filter) { this.input.set_value(""); this.filter = ""; this.at = this.mode === "tabs" ? null : 0; this.hits = []; this.seq++; }
          else return this.close();
        } else if (k === "tab") this.setMode(this.mode === "tabs" ? "vault" : "tabs", cx);
        else if (k === "down" || (ctrl && k === "n")) this.at = (this.at + 1) % Math.max(1, pickable.length);
        else if (k === "up" || (ctrl && k === "p")) this.at = (this.at + pickable.length - 1) % Math.max(1, pickable.length);
        else if (k === "d" && ctrl) {
          if (sel?.kind === "ctx") {
            this.close();
            run("tab.close", { id: sel.ctx.id });
          }
        } else return;
        cx.stop_propagation();
        cx.notify();
      })
      .child(header)
      .child(
        v_flex()
          .id("pk-list")
          .relative()
          .h(height)
          .flex_none()
          .py(2)
          .when(fixed, (el) =>
            el.overflow_hidden().on_scroll_wheel((e, cx) => {
              this.scroll = Math.max(0, Math.min(this.scroll - e.delta.y, maxScroll));
              while (this.at < pickable.length - 1 && tops[rows.indexOf(pickable[this.at])] < this.scroll) this.at++;
              while (this.at > 0 && tops[rows.indexOf(pickable[this.at])] + (H[pickable[this.at].kind] ?? 34) > this.scroll + height) this.at--;
              cx.notify();
            }))
          .children(rows.map((r, i) => (visible(i) ? place(row(r, i), i) : null)).filter(Boolean)),
      )
      .child(footer);
  }
}
