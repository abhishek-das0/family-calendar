import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const todayStr = toLocalDateStr(new Date());

let parentPin = null;
let viewMode = "week"; // "week" | "month"
let anchorDate = new Date();
let cachedMembers = [];
let cachedBalances = [];
let cachedRewards = [];

function toLocalDateStr(d) {
  return d.toLocaleDateString("en-CA");
}

function startOfWeek(d) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() - copy.getDay()); // Sunday
  return copy;
}

function showError(msg) {
  const el = document.getElementById("balances");
  el.innerHTML = `<div class="card error"><strong>Error:</strong> ${msg}</div>`;
}

function renderCalendar(events) {
  const grid = document.getElementById("calendarGrid");
  const titleEl = document.getElementById("calendarTitle");
  const toggleBtn = document.getElementById("viewToggleBtn");

  const byMember = Object.fromEntries(cachedMembers.map((m) => [m.id, m.name]));
  const eventsByDay = {};
  for (const ev of events || []) {
    const key = toLocalDateStr(new Date(ev.starts_at));
    (eventsByDay[key] ||= []).push(ev);
  }

  let days = [];
  if (viewMode === "week") {
    const start = startOfWeek(anchorDate);
    days = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(start);
      d.setDate(start.getDate() + i);
      return d;
    });
    titleEl.textContent = `Week of ${toLocalDateStr(days[0])}`;
    toggleBtn.textContent = "Month View";
    grid.className = "calendar-grid week";
  } else {
    const y = anchorDate.getFullYear();
    const m = anchorDate.getMonth();
    const first = new Date(y, m, 1);
    const last = new Date(y, m + 1, 0);
    const padStart = first.getDay();
    titleEl.textContent = anchorDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    toggleBtn.textContent = "Week View";
    grid.className = "calendar-grid month";

    for (let i = 0; i < padStart; i++) days.push(null);
    for (let day = 1; day <= last.getDate(); day++) days.push(new Date(y, m, day));
  }

  grid.innerHTML = days
    .map((d) => {
      if (!d) return `<div class="day-cell empty"></div>`;
      const key = toLocalDateStr(d);
      const isToday = key === todayStr ? " today" : "";
      const label = d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
      const items = (eventsByDay[key] || [])
        .map((ev) => {
          const time = new Date(ev.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
          const who = ev.member_id && byMember[ev.member_id] ? ` (${byMember[ev.member_id]})` : "";
          return `<div class="event-pill">${time} ${ev.title}${who}</div>`;
        })
        .join("");
      return `<div class="day-cell${isToday}"><div class="day-label">${label}</div>${items}</div>`;
    })
    .join("");
}

function renderRewards() {
  const kids = cachedMembers.filter((m) => m.role === "kid");
  const kidOptions = kids.map((k) => `<option value="${k.id}">${k.name}</option>`).join("");

  document.getElementById("rewards").innerHTML = (cachedRewards || [])
    .map((r) => {
      const claimUi = parentPin && kids.length
        ? `<select id="claimKid-${r.id}">${kidOptions}</select><button data-redeem="${r.id}">Claim</button>`
        : "";
      return `<div class="card"><div><strong>${r.title}</strong> — ${r.cost_stars} ⭐</div><div class="actions">${claimUi}</div></div>`;
    })
    .join("");

  document.querySelectorAll("[data-redeem]").forEach((btn) => {
    btn.onclick = async () => {
      const rewardId = btn.dataset.redeem;
      const memberId = document.getElementById(`claimKid-${rewardId}`).value;
      const { error } = await db.rpc("redeem_reward", {
        p_reward_id: rewardId,
        p_member_id: memberId,
        p_pin: parentPin
      });
      if (error) alert(error.message);
      else loadAll();
    };
  });
}

async function loadAll() {
  const [
    { data: members, error: e1 },
    { data: balances, error: e2 },
    { data: chores, error: e3 },
    { data: completions, error: e4 },
    { data: rewards, error: e5 },
    { data: events, error: e6 }
  ] = await Promise.all([
    db.from("public_members").select("*"),
    db.from("member_star_balances").select("*"),
    db.from("chores").select("*").eq("active", true),
    db.from("chore_completions").select("*").eq("completed_on", todayStr),
    db.from("rewards").select("*").eq("active", true),
    db.from("calendar_events").select("*").order("starts_at", { ascending: true })
  ]);

  const firstErr = e1 || e2 || e3 || e4 || e5 || e6;
  if (firstErr) {
    showError(firstErr.message);
    return;
  }

  cachedMembers = members || [];
  cachedBalances = balances || [];
  cachedRewards = rewards || [];

  const eventMemberSelect = document.getElementById("eventMember");
  const prevEventMember = eventMemberSelect.value;
  eventMemberSelect.innerHTML =
    `<option value="">Whole family</option>` +
    cachedMembers.map((m) => `<option value="${m.id}">${m.name}</option>`).join("");
  eventMemberSelect.value = prevEventMember;

  const kids = cachedMembers.filter((m) => m.role === "kid");

  const adjustMemberSelect = document.getElementById("adjustMember");
  const prevAdjustMember = adjustMemberSelect.value;
  adjustMemberSelect.innerHTML = kids.map((k) => `<option value="${k.id}">${k.name}</option>`).join("");
  if (prevAdjustMember && kids.some((k) => k.id === prevAdjustMember)) {
    adjustMemberSelect.value = prevAdjustMember;
  }

  renderCalendar(events);

  document.getElementById("balances").innerHTML = cachedBalances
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
        completed_on: todayStr,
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

  renderRewards();
}

document.getElementById("viewToggleBtn").onclick = () => {
  viewMode = viewMode === "week" ? "month" : "week";
  loadAll();
};

document.getElementById("prevPeriodBtn").onclick = () => {
  if (viewMode === "week") anchorDate.setDate(anchorDate.getDate() - 7);
  else anchorDate.setMonth(anchorDate.getMonth() - 1);
  loadAll();
};

document.getElementById("nextPeriodBtn").onclick = () => {
  if (viewMode === "week") anchorDate.setDate(anchorDate.getDate() + 7);
  else anchorDate.setMonth(anchorDate.getMonth() + 1);
  loadAll();
};

document.getElementById("todayBtn").onclick = () => {
  anchorDate = new Date();
  loadAll();
};

document.getElementById("eventForm").onsubmit = async (e) => {
  e.preventDefault();
  const title = document.getElementById("eventTitle").value.trim();
  const date = document.getElementById("eventDate").value;
  const time = document.getElementById("eventTime").value || "09:00";
  const memberId = document.getElementById("eventMember").value || null;
  const startsAt = new Date(`${date}T${time}:00`).toISOString();

  const { error } = await db.from("calendar_events").insert({
    title,
    starts_at: startsAt,
    member_id: memberId
  });
  if (error) alert(error.message);
  else {
    e.target.reset();
    document.getElementById("eventDate").value = todayStr;
    loadAll();
  }
};

document.getElementById("adjustForm").onsubmit = async (e) => {
  e.preventDefault();
  const memberId = document.getElementById("adjustMember").value;
  const delta = parseInt(document.getElementById("adjustDelta").value, 10);
  const reason = document.getElementById("adjustReason").value.trim();

  const { error } = await db.rpc("adjust_stars", {
    p_member_id: memberId,
    p_delta: delta,
    p_reason: reason,
    p_pin: parentPin
  });
  if (error) alert(error.message);
  else {
    document.getElementById("adjustReason").value = "";
    loadAll();
  }
};

document.getElementById("parentModeBtn").onclick = () => {
  const pin = prompt("Enter Parent PIN:");
  if (!pin) return;
  parentPin = pin;
  document.getElementById("adjustSection").hidden = false;
  document.getElementById("approvalSection").hidden = false;
  document.getElementById("eventForm").hidden = false;
  document.getElementById("eventDate").value = todayStr;
  loadAll();
};

loadAll();
