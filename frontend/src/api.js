const KEY = "crbms_token";
export const getToken = () => localStorage.getItem(KEY);
export const setToken = (t) => (t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY));

export async function api(path, { method = "GET", body } = {}) {
  const res = await fetch("/api" + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(getToken() ? { Authorization: "Bearer " + getToken() } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const d = data?.detail;
    const msg = typeof d === "string" ? d
      : Array.isArray(d) ? d.map((x) => String(x.msg).replace(/^Value error, /, "")).join(" ")
      : d?.message || "Request failed";
    const err = new Error(msg);
    err.suggestions = d?.suggestions;
    err.status = res.status;
    throw err;
  }
  return data;
}

const TZ = "Asia/Kathmandu";
export const fmt = (iso) =>
  new Date(iso).toLocaleString("en-GB", { timeZone: TZ, dateStyle: "medium", timeStyle: "short" });
export const fmtDate = (iso) =>
  new Date(iso).toLocaleDateString("en-GB", { timeZone: TZ, weekday: "short", day: "numeric", month: "short", year: "numeric" });
export const fmtTime = (iso) =>
  new Date(iso).toLocaleTimeString("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit" });

// ISO -> value for <input type="datetime-local"> in college time ("YYYY-MM-DDTHH:MM")
export const toInput = (iso) =>
  new Date(iso).toLocaleString("sv-SE", { timeZone: TZ }).slice(0, 16).replace(" ", "T");

export const STATUS = {
  pending: "Awaiting approval", approved: "Confirmed", checked_in: "In use", completed: "Completed",
  rejected: "Rejected", cancelled: "Cancelled", no_show: "No-show", expired: "Expired",
  conflict_review: "Priority review", bumped: "Moved for faculty",
};