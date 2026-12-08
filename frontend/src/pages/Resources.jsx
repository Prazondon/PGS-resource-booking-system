import { useEffect, useState } from "react";
import { api } from "../api";
import { Empty, Modal, useToast } from "../components.jsx";

const today = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kathmandu" });
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const toHHMM = (m) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const addDays = (value, count) => {
  const date = new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
};
const calendarDate = (value, options) =>
  new Date(`${value}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", ...options });
const displayTime = (day, time) =>
  new Date(`${day}T${time}:00+05:45`).toLocaleTimeString("en-US", {
    timeZone: "Asia/Kathmandu", hour: "numeric", minute: "2-digit",
  });

export default function Resources({ user }) {
  const [cats, setCats] = useState([]);
  const [list, setList] = useState([]);
  const [cat, setCat] = useState("");
  const [q, setQ] = useState("");
  const [booking, setBooking] = useState(null);

  const load = () => api(`/resources?category=${cat}&q=${encodeURIComponent(q)}`).then(setList);
  const loadCats = () => api("/categories").then(setCats);
  useEffect(() => { loadCats(); }, []);
  useEffect(() => { const t = setTimeout(load, 200); return () => clearTimeout(t); }, [cat, q]);

  const total = cats.reduce((s, c) => s + c.count, 0);

  return (
    <>
      <div className="page-head">
        <div><h2>Resources</h2><p className="muted">Pick something to see when it is free.</p></div>
        <input className="search" placeholder="Search by name or location…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      <div className="cat-tabs">
        <button className={cat === "" ? "on" : ""} onClick={() => setCat("")}>All <span>{total}</span></button>
        {cats.map((c) => (
          <button key={c.key} className={cat === c.key ? "on" : ""} onClick={() => setCat(c.key)}>
            {c.icon} {c.label} <span>{c.count}</span>
          </button>
        ))}
      </div>

      {list.length === 0 ? <Empty icon="🔎">No resources match.</Empty> : (
        <div className="cards">
          {list.map((r) => (
            <div key={r.id} className={"res-card" + (r.is_active ? "" : " off")}>
              <div className="res-top">
                <span className="res-icon">{r.icon}</span>
                <span className={"pill " + (r.busy_now ? "busy" : "free")}>{r.busy_now ? "In use" : "Free now"}</span>
              </div>
              <h3>{r.name}</h3>
              <p className="muted">{r.category_label}{r.location && ` · ${r.location}`}</p>
              {r.description && <p className="desc">{r.description}</p>}
              <div className="facts">
                <span>👥 {r.capacity}</span>
                <span>🕗 {r.open_hour}:00–{r.close_hour}:00</span>
                <span>⏱ max {r.max_duration_minutes} min</span>
              </div>
              <div className="res-foot">
                <span className={"pill " + (r.approval_required ? "warn" : "ok")}>
                  {r.approval_required ? "Admin approval" : "Instant confirm"}
                </span>
                {r.is_active
                  ? <button className="primary" onClick={() => setBooking(r)}>Book</button>
                  : <span className="muted">Inactive</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {booking && (
        <BookModal res={booking} user={user} onClose={() => setBooking(null)}
          onDone={() => { setBooking(null); load(); }} />
      )}
    </>
  );
}

function BookModal({ res, user, onClose, onDone }) {
  const toast = useToast();
  const [day, setDay] = useState(today());
  const [avail, setAvail] = useState({ free: [], booked: [] });
  const [start, setStart] = useState("");
  const [duration, setDuration] = useState(Math.min(60, res.max_duration_minutes));
  const [purpose, setPurpose] = useState("");
  const [academic, setAcademic] = useState(false);
  const [err, setErr] = useState("");
  const [suggestions, setSuggestions] = useState([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [availabilityError, setAvailabilityError] = useState("");
  const [availabilityVersion, setAvailabilityVersion] = useState(0);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setAvailabilityError("");
    api(`/resources/${res.id}/availability?day=${day}`)
      .then((result) => { if (active) setAvail(result); })
      .catch((error) => { if (active) setAvailabilityError(error.message); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [availabilityVersion, day, res.id]);

  const advanceDays = user.role === "faculty" ? res.faculty_advance_days
    : user.role === "student" ? res.student_advance_days : null;
  const maxDay = advanceDays === null ? undefined : addDays(today(), advanceDays);
  const dateChoices = Array.from({ length: 7 }, (_, index) => addDays(today(), index))
    .filter((date) => !maxDay || date <= maxDay);
  const durationChoices = [15, 30, 45, 60, 90, 120, 180, 240]
    .filter((minutes) => minutes <= res.max_duration_minutes);
  if (!durationChoices.includes(res.max_duration_minutes)) durationChoices.push(res.max_duration_minutes);
  durationChoices.sort((a, b) => a - b);
  const slots = [...new Set(avail.free.flatMap((gap) => {
    const gapStart = toMin(gap.start_local.slice(11, 16));
    const gapEnd = toMin(gap.end_local.slice(11, 16));
    const first = Math.ceil(gapStart / 30) * 30;
    const found = [];
    for (let minute = first; minute + duration <= gapEnd; minute += 30) found.push(toHHMM(minute));
    return found;
  }))];
  const end = start ? toHHMM(toMin(start) + duration) : "";

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setSuggestions([]); setBusy(true);
    try {
      const b = await api("/bookings", { method: "POST", body: {
        resource_id: res.id, start_time: `${day}T${start}`, end_time: `${day}T${end}`,
        purpose, is_academic: academic } });
      if (b.status === "approved")
        toast(`Booking confirmed. A confirmation email is on its way to ${user.email}.`);
      else if (b.status === "pending") toast("Request sent. You will be notified once an administrator decides.");
      else toast("Faculty priority request sent. An administrator will decide.");
      onDone();
    } catch (error) {
      setErr(error.message);
      setSuggestions(error.suggestions || []);
      setAvailabilityVersion((version) => version + 1);
    } finally { setBusy(false); }
  };

  const chooseDay = (nextDay) => {
    setDay(nextDay);
    setStart("");
    setErr("");
    setSuggestions([]);
  };

  return (
    <Modal title={`Book ${res.name}`} onClose={onClose} wide>
      <form onSubmit={submit} className="booking-form">
        <div className="booking-resource-summary">
          <span className="res-icon">{res.icon}</span>
          <div className="booking-resource-copy">
            <span className="eyebrow">Resource</span>
            <h3>{res.name}</h3>
            <p className="muted">{res.location || res.category_label}</p>
          </div>
          <span className={"pill " + (res.approval_required ? "warn" : "ok")}>
            {res.approval_required ? "Approval required" : "Instant confirmation"}
          </span>
        </div>

        <div className="booking-steps" aria-label="Booking steps">
          <span className={start ? "complete" : "current"}><b>1</b> Choose a time</span>
          <i />
          <span className={start ? "current" : ""}><b>2</b> Add details</span>
          <i />
          <span><b>3</b> Confirm</span>
        </div>

        <div className="booking-layout">
          <section className="booking-date-panel">
            <div className="booking-section-head">
              <div><span className="eyebrow">Step 1</span><h3>Choose a date</h3></div>
              <span className="muted">{calendarDate(day, { month: "long", year: "numeric" })}</span>
            </div>
            <div className="date-options">
              {dateChoices.map((date) => (
                <button type="button" key={date} className={"date-option" + (day === date ? " selected" : "")}
                  aria-pressed={day === date} onClick={() => chooseDay(date)}>
                  <small>{calendarDate(date, { weekday: "short" })}</small>
                  <b>{calendarDate(date, { day: "numeric" })}</b>
                </button>
              ))}
            </div>
            <label className="calendar-input">Choose another date
              <input type="date" value={day} min={today()} max={maxDay}
                onChange={(event) => chooseDay(event.target.value)} />
            </label>
            <p className="booking-hours">Available daily, {res.open_hour}:00–{res.close_hour}:00</p>
          </section>

          <section className="booking-time-panel">
            <div className="booking-section-head">
              <div><span className="eyebrow">Step 2</span><h3>Pick a time</h3></div>
              <label className="duration-select">Duration
                <select value={duration} onChange={(event) => { setDuration(Number(event.target.value)); setStart(""); }}>
                  {durationChoices.map((minutes) => (
                    <option key={minutes} value={minutes}>
                      {minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr${minutes % 60 ? ` ${minutes % 60} min` : ""}`}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <p className="muted">{calendarDate(day, { weekday: "long", month: "long", day: "numeric" })}</p>
            {loading ? <p className="availability-message">Checking available times…</p>
              : availabilityError ? <p className="error">{availabilityError}</p>
              : slots.length === 0 ? <p className="availability-message">No times available for this duration. Try another date or a shorter slot.</p>
              : (
                <div className="time-options">
                  {slots.map((time) => (
                    <button type="button" key={time} aria-pressed={start === time}
                      className={"time-option" + (start === time ? " selected" : "")}
                      onClick={() => { setStart(time); setErr(""); setSuggestions([]); }}>
                      {displayTime(day, time)}
                    </button>
                  ))}
                </div>
              )}
          </section>
        </div>

        {start && (
          <section className="booking-details">
            <div className="booking-section-head">
              <div><span className="eyebrow">Step 3</span><h3>Booking details</h3></div>
              <div className="booking-summary">{calendarDate(day, { weekday: "short", month: "short", day: "numeric" })} · {displayTime(day, start)} – {displayTime(day, end)}</div>
            </div>
            <label>What will you use it for? <span className="muted">(optional)</span>
              <input value={purpose} maxLength={300} onChange={(event) => setPurpose(event.target.value)}
                placeholder="e.g. Group presentation rehearsal" />
            </label>
            {user.role === "faculty" && (
              <label className="check">
                <input type="checkbox" checked={academic} onChange={(event) => setAcademic(event.target.checked)} />
                Academic activity (may receive priority over student bookings)
              </label>
            )}
          </section>
        )}

        {res.approval_required && (
          <p className="notice">This resource requires administrator approval. You’ll receive an email after a decision.</p>
        )}
        {err && <p className="error">{err}</p>}
        {suggestions.length > 0 && (
          <div className="suggestion-block">
            <b>Try one of these available times</b>
            <div className="time-options">
              {suggestions.map((suggestion, index) => {
                const suggestionDay = suggestion.start_local.slice(0, 10);
                const suggestionStart = suggestion.start_local.slice(11, 16);
                const suggestionDuration = toMin(suggestion.end_local.slice(11, 16)) - toMin(suggestionStart);
                return (
                  <button type="button" key={index} className="time-option"
                    onClick={() => {
                      chooseDay(suggestionDay);
                      setDuration(suggestionDuration);
                      setStart(suggestionStart);
                    }}>
                    {calendarDate(suggestionDay, { month: "short", day: "numeric" })} · {displayTime(suggestionDay, suggestionStart)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="booking-footer">
          <span className="muted">{res.approval_required ? "Your request will be reviewed." : "Your booking will be confirmed right away."}</span>
          <div className="actions">
            <button type="button" onClick={onClose}>Cancel</button>
            <button className="primary" disabled={busy || !start || loading || Boolean(availabilityError)}>
              {busy ? "Sending…" : res.approval_required ? "Request booking" : "Confirm booking"}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  );
}