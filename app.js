import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const todayStr = toLocalDateStr(new Date());

const KID_THEMES = [
  { bg: "#fdf3e7", tile: "#f7e4cd", badge: "#d9822b" },
  { bg: "#eef7f6", tile: "#d8ecea", badge: "#3b8ea5" },
  { bg: "#fdf0ef", tile: "#f9dcd9", badge: "#e06d53" }
];

const CHORE_ICONS = [
  { match: /grandparent|talk/i, icon: "📞" },
  { match: /brush|teeth/i, icon: "🪥" },
  { match: /bath/i, icon: "🛁" },
  { match: /toy|put away/i, icon: "🧸" },
  { match: /read|book/i, icon: "📚" },
  { match: /dish|clear/i, icon: "🍽️" }
];

let parentPin = null;
let activeTab = "tasks";
let viewMode = "week";
let anchorDate = new Date();
let cachedMembers = [];
let cachedBalances = [];
let cachedChores = [];
let cachedRewards = [];
let allPendingCompletions = [];

function toLocalDateStr(d) {
  return d.toLocaleDateString("en-CA");
}

function choreIcon(title) {
  return (CHORE_ICONS.find((x) => x.match.test(title)) || { icon: "⭐" }).icon;
}

function startOfWeek(d) {
  const copy = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  copy.setDate(copy.getDate() - copy.getDay());
  return copy;
}

function updateClock() {
  const now = new Date();
  document.getElementById("liveDate").textContent = now.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  });
  document.getElementById("liveTime").textContent = now.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  });
}

async function loadWeather() {
  try {
    const res = await fetch(
      "https://api.open-meteo.com/v1/forecast?latitude=40.373&longitude=-80.049¤t=temperature_2m&temperature_unit=fahrenheit"
    );
    const data = await res.json();
    const temp = Math.round(data.current.temperature_2m);
    document.getElementById("weatherBadge").textContent = `⛅ ${temp}°`;
  } catch {
    document.getElementById("weatherBadge").textContent = "⛅ --°";
  }
}

function switchTab(tab) {
  activeTab = tab;
  document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === tab);
  });
  document.querySelectorAll(".tab-panel").forEach((panel) => {
    panel.hidden = panel.id !== `tab-${tab}`;
  });
  document.getElementById("viewToggleBtn").hidden = tab !== "calendar";
}

function renderKidColumns(todayCompletions) {
  const kids = cachedMembers.filter((m) => m.role === "kid");
  const balanceById = Object.fromEntries(cachedBalances.map((b) => [b.member_id, b.balance]));
  const pendingCountByKid = {};
  for (const p of allPendingCompletions) {
    pendingCountByKid[p.member_id] = (pendingCountByKid[p.member_id] || 0) + 1;
  }

  document.getElementById("kidColumns").innerHTML = kids
    .map((kid, idx) => {
      const theme = KID_THEMES[idx % KID_THEMES.length];
      const bal = balanceById[kid.id] ?? 0;
      const doneToday = todayCompletions.filter((c) => c.member_id === kid.id && c.status === "approved").length;
      const pendingBadge = pendingCountByKid[kid.id]
        ? `<span class="pending-chip">${pendingCountByKid[kid.id]} pending</span>`
        : "";

      const tiles = cachedChores
        .map((chore) => {
          const entry = todayCompletions.find((c) => c.chore_id === chore.id && c.member_id === kid.id);
          const status = entry ? entry.status : null;
          const stateClass = status ? ` is-${status}` : "";
          const actionLabel =
            status === "approved" ? "✓" : status === "pending" ? "⏳" : "○";
          const disabled = status ? "disabled" : "";

          return `
            <button
              type="button"
              class="chore-tile${stateClass}"
              style="background:${theme.tile}"
              data-chore="${chore.id}"
              data-kid="${kid.id}"
              ${disabled}
            >
              <div class="tile-icon">${choreIcon(chore.title)}</div>
              <div class="tile-title">${chore.title}</div>
              <div class="tile-meta">
                <span class="star-chip">⭐ ${chore.stars}</span>
                <span class="check-circle">${actionLabel}</span>
              </div>
            </button>
          `;
        })
        .join("");

      return `
        <article class="kid-col" style="background:${theme.bg}">
          <div class="kid-header">
            <div class="avatar" style="background:${theme.badge}">${kid.name[0]}</div>
            <div>
              <h3>${kid.name}</h3>
              <div class="kid-stats">
                <span class="stat-pill">✓ ${doneToday}/${cachedChores.length}</span>
                <span class="stat-pill">⭐ ${bal}</span>
                ${pendingBadge}
              </div>
            </div>
          </div>
          <div class="tile-list">${tiles}</div>
        </article>
      `;
    })
    .join("");

  document.querySelectorAll(".chore-tile:not([disabled])").forEach((btn) => {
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
}

function renderApprovals() {
  const kidsById = Object.fromEntries(cachedMembers.map((m) => [m.id, m.name]));
  const choresById = Object.fromEntries(cachedChores.map((c) => [c.id, c]));
  const approveAllBtn = document.getElementById("approveAllBtn");

  approveAllBtn.disabled = allPendingCompletions.length === 0;
  approveAllBtn.textContent = allPendingCompletions.length
    ? `Approve All (${allPendingCompletions.length})`
    : "Approve All";

  document.getElementById("approvals").innerHTML = allPendingCompletions.length
    ? allPendingCompletions
        .map((p) => {
          const kid = kidsById[p.member_id] || "Kid";
          const chore = choresById[p.chore_id];
          return `
            <div class="card">
              <div><strong>${kid}</strong> — ${chore?.title || "Chore"} <span class="muted">(${p.completed_on}, +${chore?.stars ?? 0} ⭐)</span></div>
              <button data-approve="${p.id}" class="btn-primary">Approve</button>
            </div>
          `;
        })
        .join("")
    : "<p class='muted'>No pending chores across any date.</p>";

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
    titleEl.textContent = anchorDate.toLocaleDateString("en-US", { month: "long", year: "numeric" });
    toggleBtn.textContent = "Week View";
    grid.className = "calendar-grid month";
    for (let i = 0; i < first.getDay(); i++) days.push(null);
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

  document.getElementById("rewards").innerHTML = cachedRewards
    .map((r) => {
      const claimUi =
        parentPin && kids.length
          ? `<select id="claimKid-${r.id}">${kidOptions}</select><button data-redeem="${r.id}" class="btn-primary">Claim</button>`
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
    { data: allCompletions, error: e4 },
    { data: rewards, error: e5 },
    { data: events, error: e6 }
  ] = await Promise.all([
    db.from("public_members").select("*"),
    db.from("member_star_balances").select("*"),
    db.from("chores").select("*").eq("active", true),
    db.from("chore_completions").select("*").order("completed_on", { ascending: true }),
    db.from("rewards").select("*").eq("active", true),
    db.from("calendar_events").select("*").order("starts_at", { ascending: true })
  ]);

  const err = e1 || e2 || e3 || e4 || e5 || e6;
  if (err) {
    document.getElementById("kidColumns").innerHTML = `<div class="card error"><strong>Error:</strong> ${err.message}</div>`;
    return;
  }

  cachedMembers = members || [];
  cachedBalances = balances || [];
  cachedChores = chores || [];
  cachedRewards = rewards || [];
  allPendingCompletions = (allCompletions || []).filter((c) => c.status === "pending");

  const kids = cachedMembers.filter((m) => m.role === "kid");

  const eventMemberSelect = document.getElementById("eventMember");
  const prevEventMember = eventMemberSelect.value;
  eventMemberSelect.innerHTML =
    `<option value="">Whole family</option>` +
    cachedMembers.map((m) => `<option value="${m.id}">${m.name}</option>`).join("");
  eventMemberSelect.value = prevEventMember;

  const adjustMemberSelect = document.getElementById("adjustMember");
  const prevAdjustMember = adjustMemberSelect.value;
  adjustMemberSelect.innerHTML = kids.map((k) => `<option value="${k.id}">${k.name}</option>`).join("");
  if (prevAdjustMember && kids.some((k) => k.id === prevAdjustMember)) {
    adjustMemberSelect.value = prevAdjustMember;
  }

  const todayCompletions = (allCompletions || []).filter((c) => c.completed_on === todayStr);
  renderKidColumns(todayCompletions);
  renderApprovals();
  renderCalendar(events);
  renderRewards();
}

document.getElementById("approveAllBtn").onclick = async () => {
  if (!parentPin) return alert("Enter Parent PIN first.");
  const { data: count, error } = await db.rpc("approve_all_pending_chores", { p_pin: parentPin });
  if (error) alert(error.message);
  else {
    alert(`Approved ${count ?? 0} pending chore(s).`);
    loadAll();
  }
};

document.querySelectorAll(".nav-item[data-tab]").forEach((btn) => {
  btn.onclick = () => switchTab(btn.dataset.tab);
});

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
  const { error } = await db.from("calendar_events").insert({
    title,
    starts_at: new Date(`${date}T${time}:00`).toISOString(),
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
  const { error } = await db.rpc("adjust_stars", {
    p_member_id: document.getElementById("adjustMember").value,
    p_delta: parseInt(document.getElementById("adjustDelta").value, 10),
    p_reason: document.getElementById("adjustReason").value.trim(),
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

updateClock();
setInterval(updateClock, 30000);
loadWeather();
switchTab("tasks");
loadAll();
