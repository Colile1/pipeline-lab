// home.js - headline counts on the landing page, read from the record.

document.addEventListener("DOMContentLoaded", async () => {
  const target = document.getElementById("home-totals");
  try {
    const data = await apiCall("/api/analysis/overview");
    document.getElementById("home-runs").textContent = data.total_runs.toLocaleString("en-ZA");
    [
      ["Experiments recorded", data.total_runs.toLocaleString("en-ZA")],
      ["Public datasets", data.datasets],
      ["Hours of computing", Math.round(data.compute_seconds / 3600)],
    ].forEach(([label, value]) => target.appendChild(statTile(label, value)));
  } catch (err) {
    target.hidden = true;
    showBanner(document.getElementById("home-banner"), err.message, "info");
  }
});
