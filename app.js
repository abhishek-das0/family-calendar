import { SUPABASE_URL, SUPABASE_ANON_KEY } from "./config.js";

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
const todayStr = toLocalDateStr(new Date());

const DAY_THEMES = [
  { name: "sun", emoji: "☀️", headerBg: "#f97316", cellBg: "#fff7ed", border: "#fdba74" },
  { name: "mon", emoji: "🚀", headerBg: "#2563eb", cellBg: "#eff6ff", border: "#93c5fd" },
  { name: "tue", emoji: "🌈", headerBg: "#7c3aed", cellBg: "#f5f3ff", border: "#c4b5fd" },
  { name: "wed", emoji: "🦖", headerBg: "#059669", cellBg: "#ecfdf5", border: "#6ee7b7" },
  { name: "thu", emoji: "⚡", headerBg: "#d97706", cellBg: "#fffbeb", border: "#fcd34d" },
  { name: "fri", emoji: "🎉", headerBg: "#db2777", cellBg: "#fdf2f8", border: "#f9a8d4" },
  { name: "sat", emoji: "🧸", headerBg: "#0891b2", cellBg: "#ecfeff", border: "#67e8f9" }
];

const KID_THEMES = [
  { bg: "#fdf3e7", tile: "#f7e4cd", badge: "#d9822b", pillBg: "#fde68a", pillText: "#92400e" },
  { bg: "#eef7f6", tile: "#d8ecea", badge: "#3b8ea5", pillBg: "#ccfbf1", pillText: "#115e59" },
  { bg: "#fdf0ef", tile: "#f9dcd9", badge: "#e06d53", pillBg: "#ffe4e6", pillText: "#9f1239" }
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
let allCompletions = [];
let allAdjustments = [];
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
  const activeDateStr = toLocalDateStr(anchorDate);
  const labelDate = activeDateStr === todayStr ? now : anchorDate;

  document.getElementById("liveDate").textContent = labelDate.toLocaleDateString("en-US", {
    weekday: "short",
    month: "short",
    day: "numeric"
  });
  document.getElementById("liveTime").textContent = now.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit"
  });

  const dateBtn = document.getElementById("todayBtn");
  dateBtn.textContent = anchorDate.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  dateBtn.title = activeDateStr === todayStr ? "Today" : "Jump back to Today";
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

function renderKidColumns(selectedDateStr) {
  const kids = cachedMembers.filter((m) => m.role === "kid");
  const balanceById = Object.fromEntries(cachedBalances.map((b) => [b.member_id, b.balance]));
  const dayCompletions = allCompletions.filter((c) => c.completed_on === selectedDateStr);
  const pendingCountByKid = {};
  for (const p of allPendingCompletions) {
    pendingCountByKid[p.member_id] = (pendingCountByKid[p.member_id] || 0) + 1;
  }

  document.getElementById("kidColumns").innerHTML = kids
    .map((kid, idx) => {
      const theme = KID_THEMES[idx % KID_THEMES.length];
      const bal = balanceById[kid.id] ?? 0;
      const doneOnDay = dayCompletions.filter((c) => c.member_id === kid.id && c.status === "approved").length;
      const pendingBadge = pendingCountByKid[kid.id]
        ? `<span class="pending-chip">${pendingCountByKid[kid.id]} pending</span>`
        : "";

      const tiles = cachedChores
        .map((chore) => {
          const entry = dayCompletions.find((c) => c.chore_id === chore.id && c.member_id === kid.id);
          const status = entry ? entry.status : null;
          const stateClass = status ? ` is-${status}` : "";
          const actionLabel = status === "approved" ? "✓" : status === "pending" ? "⏳" : "○";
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
                <span class="stat-pill">✓ ${doneOnDay}/${cachedChores.length}</span>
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
        completed_on: selectedDateStr,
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

function buildStarsByDay() {
  const kids = cachedMembers.filter((m) => m.role === "kid");
  const kidsById = Object.fromEntries(kids.map((m) => [m.id, m.name]));
  const themeById = Object.fromEntries(kids.map((m, i) => [m.id, KID_THEMES[i % KID_THEMES.length]]));
  const map = {};

  const add = (day, kidId, delta) => {
    if (!day || !kidsById[kidId] || !delta) return;
    (map[day] ||= {});
    map[day][kidId] = (map[day][kidId] || 0) + delta;
  };

  for (const c of allCompletions) {
    if (c.status === "approved") add(c.completed_on, c.member_id, c.stars_awarded || 0);
  }
  for (const a of allAdjustments) {
    add(toLocalDateStr(new Date(a.created_at)), a.member_id, a.delta || 0);
  }

  return { map, kidsById, themeById };
}

function renderCalendar(events) {
  const grid = document.getElementById("calendarGrid");
  const titleEl = document.getElementById("calendarTitle");
  const toggleBtn = document.getElementById("viewToggleBtn");
  const byMember = Object.fromEntries(cachedMembers.map((m) => [m.id, m.name]));
  const { map: starsByDay, kidsById, themeById } = buildStarsByDay();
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
      const dow = d.getDay();
      const dt = DAY_THEMES[dow];
      const weekdayShort = d.toLocaleDateString("en-US", { weekday: "short" });
      const dayNum = d.getDate();

      const dayStars = starsByDay[key] || {};
      const starSummary = Object.entries(dayStars)
        .filter(([, pts]) => pts !== 0)
        .map(([kidId, pts]) => {
          const sign = pts > 0 ? `+${pts}` : `${pts}`;
          const t = themeById[kidId] || { pillBg: "#fef9c3", pillText: "#854d0e" };
          return `<div class="star-pill" style="background:${t.pillBg};color:${t.pillText}">${kidsById[kidId]}: ${sign} ⭐</div>`;
        })
        .join("");

      const items = (eventsByDay[key] || [])
        .map((ev) => {
          const time = new Date(ev.starts_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
          const who = ev.member_id && byMember[ev.member_id] ? ` (${byMember[ev.member_id]})` : "";
          return `<div class="event-pill">${time} ${ev.title}${who}</div>`;
        })
        .join("");

      const dots = Object.entries(dayStars)
        .filter(([, pts]) => pts !== 0)
        .map(([kidId]) => {
          const t = themeById[kidId] || { badge: "#f59e0b" };
          return `<span class="kid-dot" style="background:${t.badge}" title="${kidsById[kidId]}"></span>`;
        })
        .join("");

      return `
        <div class="day-cell${isToday}" style="background:${dt.cellBg};border-color:${dt.border}">
          <div class="day-ribbon" style="background:${dt.headerBg}">
            <span>${dt.emoji} ${weekdayShort}</span>
            <span class="day-num">${dayNum}</span>
          </div>
          <div class="day-body">
            ${starSummary}
            ${items}
          </div>
          ${dots ? `<div class="day-dots">${dots}</div>` : ""}
        </div>
      `;
    })
    .join("");
}

function renderRewards() {
  const kids = cachedMembers.filter((m) => m.role === "kid");
  const balanceById = Object.fromEntries(cachedBalances.map((b) => [b.member_id, b.balance]));
  const kidOptions = kids
    .map((k) => `<option value="${k.id}">${k.name} (${balanceById[k.id] ?? 0} ⭐)</option>`)
    .join("");

  document.getElementById("rewardLockHint").textContent = parentPin
    ? "Parent Mode active — select kid and claim"
    : "Unlock Parent Mode to claim prizes";

  document.getElementById("rewards").innerHTML = cachedRewards
    .map((r, i) => {
      const theme = KID_THEMES[i % KID_THEMES.length];
      const claimUi = kids.length
        ? `<select id="claimKid-${r.id}">${kidOptions}</select><button data-redeem="${r.id}" class="btn-primary" ${parentPin ? "" : "disabled"}>Claim</button>`
        : "";
      return `
        <div class="card reward-card" style="background:${theme.bg};border-color:${theme.tile}">
          <div><strong>${r.title}</strong> — <span class="star-chip">${r.cost_stars} ⭐</span></div>
          <div class="actions">${claimUi}</div>
        </div>
      `;
    })
    .join("");

  document.querySelectorAll("[data-redeem]").forEach((btn) => {
    btn.onclick = async () => {
      if (!parentPin) return alert("Unlock Parent Mode first.");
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
    { data: events, error: e6 },
    { data: adjustments, error: e7 }
  ] = await Promise.all([
    db.from("public_members").select("*"),
    db.from("member_star_balances").select("*"),
    db.from("chores").select("*").eq("active", true),
    db.from("chore_completions").select("*").order("completed_on", { ascending: true }),
    db.from("rewards").select("*").eq("active", true),
    db.from("calendar_events").select("*").order("starts_at", { ascending: true }),
    db.from("star_adjustments").select("*").order("created_at", { ascending: true })
  ]);

  const err = e1 || e2 || e3 || e4 || e5 || e6 || e7;
  if (err) {
    document.getElementById("kidColumns").innerHTML = `<div class="card error"><strong>Error:</strong> ${err.message}</div>`;
    return;
  }

  cachedMembers = members || [];
  cachedBalances = balances || [];
  cachedChores = chores || [];
  cachedRewards = rewards || [];
  allCompletions = completions || [];
  allAdjustments = adjustments || [];
  allPendingCompletions = allCompletions.filter((c) => c.status === "pending");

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

  const selectedDateStr = toLocalDateStr(anchorDate);
  updateClock();
  renderKidColumns(selectedDateStr);
  renderApprovals();
  renderCalendar(events);
  renderRewards();
}

function stepDate(deltaDays) {
  anchorDate = new Date(anchorDate.getFullYear(), anchorDate.getMonth(), anchorDate.getDate() + deltaDays);
  loadAll();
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
  if (activeTab === "calendar" && viewMode === "month") {
    anchorDate = new Date(anchorDate.getFullYear(), anchorDate.getMonth() - 1, 1);
    loadAll();
  } else {
    stepDate(activeTab === "calendar" ? -7 : -1);
  }
};

document.getElementById("nextPeriodBtn").onclick = () => {
  if (activeTab === "calendar" && viewMode === "month") {
    anchorDate = new Date(anchorDate.getFullYear(), anchorDate.getMonth() + 1, 1);
    loadAll();
  } else {
    stepDate(activeTab === "calendar" ? 7 : 1);
  }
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
  document.getElementById("parentModeBtn").classList.add("active");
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
