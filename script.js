const APP_ORIGIN = "http://localhost:3000";

function ensureAppOrigin() {
  const isFile = window.location.protocol === "file:";
  const isLocalhost =
    window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1";
  const wrongLocalPort = isLocalhost && window.location.port && window.location.port !== "3000";

  if (isFile || wrongLocalPort) {
    const isAdminPage = window.location.pathname.toLowerCase().includes("admin");
    const targetPath = isAdminPage ? "/admin.html" : "/";
    window.location.replace(`${APP_ORIGIN}${targetPath}`);
  }
}

ensureAppOrigin();

const filters = document.querySelectorAll(".filter");
const timelines = document.querySelectorAll(".timeline");

filters.forEach((button) => {
  button.addEventListener("click", () => {
    const day = button.dataset.day;

    filters.forEach((b) => b.classList.remove("active"));
    button.classList.add("active");

    timelines.forEach((section) => {
      section.classList.toggle("hidden", section.dataset.day !== day);
    });
  });
});

const menuToggle = document.querySelector(".menu-toggle");
const navLinks = document.querySelector(".nav-links");

menuToggle?.addEventListener("click", () => {
  navLinks?.classList.toggle("show");
});

navLinks?.querySelectorAll("a").forEach((link) => {
  link.addEventListener("click", () => navLinks.classList.remove("show"));
});

const form = document.querySelector("#registration-form");
const statusEl = document.querySelector("#form-status");
const attendanceTypeEl = document.querySelector("#attendanceType");
const presentationTypeEl = document.querySelector("#presentationType");
const abstractTextEl = document.querySelector("#abstractText");
const abstractWordCountEl = document.querySelector("#abstractWordCount");

function syncPresentationTypeRequired() {
  if (!attendanceTypeEl || !presentationTypeEl) {
    return;
  }

  const isPresenter = String(attendanceTypeEl.value || "").toLowerCase() === "presenter";
  presentationTypeEl.required = isPresenter;
}

attendanceTypeEl?.addEventListener("change", syncPresentationTypeRequired);
syncPresentationTypeRequired();

function countWords(text) {
  return String(text || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean).length;
}

function syncAbstractWordCount() {
  if (!abstractTextEl || !abstractWordCountEl) {
    return;
  }
  const words = countWords(abstractTextEl.value);
  abstractWordCountEl.textContent = String(words);
}

abstractTextEl?.addEventListener("input", syncAbstractWordCount);
syncAbstractWordCount();

form?.addEventListener("submit", async (event) => {
  event.preventDefault();

  const formData = new FormData(form);
  const abstractWords = countWords(formData.get("abstractText"));

  if (abstractWords > 150) {
    statusEl.textContent = "Abstract must be 150 words or fewer.";
    statusEl.classList.add("error");
    return;
  }

  statusEl.textContent = "Submitting...";
  statusEl.classList.remove("error", "success");

  try {
    const payload = {
      fullName: formData.get("fullName"),
      email: formData.get("email"),
      phone: formData.get("phone"),
      institution: formData.get("institution"),
      country: formData.get("country"),
      category: formData.get("category"),
      attendanceType: formData.get("attendanceType"),
      presentationType: formData.get("presentationType"),
      abstractTitle: formData.get("abstractTitle"),
      authors: formData.get("authors"),
      abstractText: formData.get("abstractText"),
      paymentMode: formData.get("paymentMode"),
      paymentReference: formData.get("paymentReference")
    };

    const response = await fetch("/api/registrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });

    const result = await response.json();

    if (!response.ok) {
      throw new Error(result.error || "Submission failed.");
    }

    statusEl.textContent = "Registration submitted successfully.";
    statusEl.classList.add("success");
    form.reset();
  } catch (error) {
    statusEl.textContent = error.message || "Unable to submit registration.";
    statusEl.classList.add("error");
  }
});
