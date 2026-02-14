const APP_ORIGIN = "http://localhost:3000";

function ensureAppOrigin() {
  const isFile = window.location.protocol === "file:";
  const isLocalhost =
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const wrongLocalPort = isLocalhost && window.location.port && window.location.port !== "3000";

  if (isFile || wrongLocalPort) {
    window.location.replace(`${APP_ORIGIN}/admin.html`);
  }
}

ensureAppOrigin();

const loginCard = document.querySelector("#admin-login-card");
const panel = document.querySelector("#admin-panel");
const keyInput = document.querySelector("#admin-key");
const loginBtn = document.querySelector("#login-btn");
const logoutBtn = document.querySelector("#logout-btn");
const loadBtn = document.querySelector("#load-btn");
const downloadBtn = document.querySelector("#download-btn");
const statusEl = document.querySelector("#admin-status");
const countEl = document.querySelector("#admin-count");
const bodyEl = document.querySelector("#registrations-body");

const statusFilter = document.querySelector("#status-filter");
const categoryFilter = document.querySelector("#category-filter");
const fromFilter = document.querySelector("#from-filter");
const toFilter = document.querySelector("#to-filter");

function setStatus(message, type = "") {
  statusEl.textContent = message;
  statusEl.classList.remove("success", "error");
  if (type) {
    statusEl.classList.add(type);
  }
}

function buildQueryParams() {
  const params = new URLSearchParams();

  if (statusFilter.value) {
    params.set("status", statusFilter.value);
  }
  if (categoryFilter.value.trim()) {
    params.set("category", categoryFilter.value.trim());
  }
  if (fromFilter.value) {
    params.set("from", fromFilter.value);
  }
  if (toFilter.value) {
    params.set("to", toFilter.value);
  }

  return params;
}

function statusBadgeClass(status) {
  if (status === "approved") {
    return "status-badge approved";
  }
  if (status === "rejected") {
    return "status-badge rejected";
  }
  return "status-badge pending";
}

function createCell(value) {
  const cell = document.createElement("td");
  cell.textContent = value;
  return cell;
}

async function updateStatus(id, status) {
  try {
    const response = await fetch(`/api/registrations/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status })
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Failed to update status.");
    }

    setStatus("Registration status updated.", "success");
    await loadRegistrations();
  } catch (error) {
    setStatus(error.message || "Unable to update status.", "error");
  }
}

function renderRows(registrations) {
  bodyEl.innerHTML = "";

  if (!registrations.length) {
    const row = document.createElement("tr");
    const cell = document.createElement("td");
    cell.colSpan = 12;
    cell.textContent = "No registrations found for current filters.";
    row.appendChild(cell);
    bodyEl.appendChild(row);
    return;
  }

  registrations.forEach((item) => {
    const row = document.createElement("tr");
    const submitted = item.submittedAt ? new Date(item.submittedAt).toLocaleString() : "-";
    const status = (item.status || "pending").toLowerCase();

    row.appendChild(createCell(item.fullName || "-"));
    row.appendChild(createCell(item.email || "-"));
    row.appendChild(createCell(item.category || "-"));
    row.appendChild(createCell(item.attendanceType || "-"));
    row.appendChild(createCell(item.presentationType || "-"));
    row.appendChild(createCell(item.paymentMode || "-"));
    row.appendChild(createCell(item.paymentReference || "-"));

    const statusCell = document.createElement("td");
    const badge = document.createElement("span");
    badge.className = statusBadgeClass(status);
    badge.textContent = status;
    statusCell.appendChild(badge);
    row.appendChild(statusCell);

    row.appendChild(createCell(item.institution || "-"));
    row.appendChild(createCell(item.country || "-"));
    row.appendChild(createCell(submitted));

    const actionCell = document.createElement("td");
    const wrap = document.createElement("div");
    wrap.className = "row-actions";

    const select = document.createElement("select");
    select.className = "status-select";
    ["pending", "approved", "rejected"].forEach((value) => {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = value;
      if (value === status) {
        option.selected = true;
      }
      select.appendChild(option);
    });

    const button = document.createElement("button");
    button.className = "btn btn-secondary mini-btn";
    button.type = "button";
    button.textContent = "Save";
    button.addEventListener("click", () => updateStatus(item.id, select.value));

    wrap.appendChild(select);
    wrap.appendChild(button);
    actionCell.appendChild(wrap);
    row.appendChild(actionCell);

    bodyEl.appendChild(row);
  });
}

async function loadRegistrations() {
  setStatus("Loading registrations...");
  const query = buildQueryParams();

  try {
    const response = await fetch(`/api/registrations?${query.toString()}`);
    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Failed to load registrations.");
    }

    renderRows(result.registrations || []);
    countEl.textContent = `Total registrations: ${(result.registrations || []).length}`;
    setStatus("Registrations loaded.", "success");
  } catch (error) {
    renderRows([]);
    countEl.textContent = "";
    setStatus(error.message || "Unable to load registrations.", "error");

    if ((error.message || "").toLowerCase().includes("unauthorized")) {
      panel.classList.add("hidden");
      loginCard.classList.remove("hidden");
    }
  }
}

async function login() {
  const key = keyInput.value.trim();
  if (!key) {
    setStatus("Admin key is required.", "error");
    return;
  }

  setStatus("Signing in...");

  try {
    const response = await fetch("/api/admin/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ key })
    });

    const result = await response.json();
    if (!response.ok) {
      throw new Error(result.error || "Login failed.");
    }

    keyInput.value = "";
    loginCard.classList.add("hidden");
    panel.classList.remove("hidden");
    setStatus("Logged in.", "success");
    await loadRegistrations();
  } catch (error) {
    setStatus(error.message || "Unable to login.", "error");
  }
}

async function logout() {
  try {
    await fetch("/api/admin/logout", { method: "POST" });
  } finally {
    panel.classList.add("hidden");
    loginCard.classList.remove("hidden");
    renderRows([]);
    countEl.textContent = "";
    setStatus("Logged out.");
  }
}

function downloadCsv() {
  const query = buildQueryParams();
  const suffix = query.toString();
  const url = suffix ? `/api/registrations.csv?${suffix}` : "/api/registrations.csv";
  window.location.href = url;
}

async function checkSession() {
  try {
    const response = await fetch("/api/admin/session");
    const result = await response.json();
    if (response.ok && result.authenticated) {
      loginCard.classList.add("hidden");
      panel.classList.remove("hidden");
      await loadRegistrations();
      return;
    }
  } catch {
  }

  panel.classList.add("hidden");
  loginCard.classList.remove("hidden");
}

loginBtn?.addEventListener("click", login);
keyInput?.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    login();
  }
});
logoutBtn?.addEventListener("click", logout);
loadBtn?.addEventListener("click", loadRegistrations);
downloadBtn?.addEventListener("click", downloadCsv);

checkSession();
