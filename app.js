import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const today = new Date().toLocaleDateString("en-CA");
let parentPin = null;

async function loadAll() {
  const [{ data: members }, { data: balances }, { data: chores }, { data: completions }, { data: rewards }] =
    await Promise.all([
      db.from("public_members").select("*"),
      db.from("member_star_balances").select("*"),
      db.from("chores").select("*").eq("active", true),
      db.from("chore_completions").select("*").eq("completed_on", today),
      db.from("rewards").select("*").eq("active", true)
    ]);

  const kids = (members || []).filter((m) => m.role === "kid");

  document.getElementById("balances").innerHTML = (balances || [])
    .filter((b) => kids.some((k) => k.id === b.member_id))
    .map((b) => `<div class="card"><strong>${b.name}</strong>: ${b.balance} ⭐</div>`)
    .join("");

  document.getElementById("chores").innerHTML = (chores || [])
    .map((c) => {
      const buttons = kids
        .map((k) => {
          const done = (completions || []).find((x) => x.chore_id === c.id && x.member_id === k.id);
          if (done) return `<span class="tag">${k.name}: ${done.status}</span>`;
          return `<button data-chore="${c.id}" data-kid="${k.id}">${k.name} Done</button>`;
        })
        .join(" ");
      return `<div class="card"><div><strong>${c.title}</strong> (${c.stars} ⭐)</div><div>${buttons}</div></div>`;
    })
    .join("");

  document.querySelectorAll("[data-chore]").forEach((btn) => {
    btn.onclick = async () => {
      const { error } = await db.from("chore_completions").insert({
        chore_id: btn.dataset.chore,
        member_id: btn.dataset.kid,
        completed_on: today,
        status: "pending",
        stars_awarded: 0
      });
      if (error) alert(error.message);
      else loadAll();
    };
  });

  const pending = (completions || []).filter((x) => x.status === "pending");
  document.getElementById("approvals").innerHTML = pending.length
    ? pending
        .map((p) => {
          const kid = kids.find((k) => k.id === p.member_id)?.name || "Kid";
          const chore = (chores || []).find((c) => c.id === p.chore_id)?.title || "Chore";
          return `<div class="card">${kid} — ${chore} <button data-approve="${p.id}">Approve</button></div>`;
        })
        .join("")
    : "<p>No pending chores.</p>";

  document.querySelectorAll("[data-approve]").forEach((btn) => {
    btn.onclick = async () => {
      const { error } = await db.rpc("approve_chore", {
        p_completion_id: btn.dataset.approve,
        p_pin: parentPin
      });
      if (error) alert(error.message);
      else loadAll();
    };
  });

  document.getElementById("rewards").innerHTML = (rewards || [])
    .map((r) => `<div class="card"><strong>${r.title}</strong> — ${r.cost_stars} ⭐</div>`)
    .join("");
}

document.getElementById("parentModeBtn").onclick = () => {
  const pin = prompt("Enter Parent PIN:");
  if (!pin) return;
  parentPin = pin;
  document.getElementById("approvalSection").hidden = false;
  loadAll();
};

loadAll();