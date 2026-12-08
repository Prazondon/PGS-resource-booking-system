import { useEffect, useState } from "react";
import { api, fmtDate, fmtTime, STATUS } from "../api";
import { Empty, useToast } from "../components.jsx";

const ACTIVE = ["pending", "approved", "checked_in", "conflict_review"];
const OUTCOME = {
  pending: "Awaiting approval",
  approved: "Confirmed",
  checked_in: "In progress",
  completed: "Completed",
  rejected: "Declined",
  cancelled: "Cancelled",
  no_show: "No-show",
  expired: "Expired",
  conflict_review: "Under review",
  bumped: "Rescheduled",
};

export default function Profile({ user, onUpdate, onNavigate }) {
  const toast = useToast();
  const [name, setName] = useState(user.name);
  const [bookings, setBookings] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  useEffect(() => {
    api("/bookings/mine")
      .then(setBookings)
      .catch((error) => toast(`Could not load your bookings: ${error.message}`, "err"))
      .finally(() => setLoading(false));
  }, []);

  const save = async (e) => {
    e.preventDefault(); setErr("");
    try { onUpdate(await api("/auth/me", { method: "PUT", body: { name } })); toast("Profile saved."); }
    catch (e2) { setErr(e2.message); }
  };
  const test = async () => {
    try { const r = await api("/auth/me/test-email", { method: "POST" }); toast(`Test email sent to ${user.email} (${r.provider}).`); }
    catch (e) { toast(e.message, "err"); }
  };

  const awaiting = bookings.filter((booking) => ["pending", "conflict_review"].includes(booking.status)).length;
  const confirmed = bookings.filter((booking) => ["approved", "checked_in"].includes(booking.status)).length;
  const completed = bookings.filter((booking) => booking.status === "completed").length;
  const recent = [...bookings]
    .sort((a, b) => new Date(b.created_at || b.start_time) - new Date(a.created_at || a.start_time))
    .slice(0, 5);

  return (
    <div className="user-dashboard">
      <div className="page-head">
        <div>
          <span className="eyebrow">{user.role} dashboard</span>
          <h2>Welcome back, {user.name.split(" ")[0]}</h2>
          <p className="muted">A clear view of your bookings and their latest status.</p>
        </div>
        <div className="dashboard-actions">
          <button onClick={() => onNavigate("mine")}>View all bookings</button>
          <button className="primary" onClick={() => onNavigate("resources")}>Find a resource</button>
        </div>
      </div>

      <section className="stats user-stats" aria-label="Booking overview">
        <div className="stat"><span>Total bookings</span><b>{loading ? "—" : bookings.length}</b><small>All time</small></div>
        <div className="stat"><span>Awaiting decision</span><b>{loading ? "—" : awaiting}</b><small>Requests under review</small></div>
        <div className="stat"><span>Confirmed</span><b>{loading ? "—" : confirmed}</b><small>Approved or in progress</small></div>
        <div className="stat"><span>Completed</span><b>{loading ? "—" : completed}</b><small>Successfully finished</small></div>
      </section>

      <section className="panel recent-panel">
        <div className="section-title">
          <div><h3>Recent bookings</h3><p className="muted">See what you booked and how each request turned out.</p></div>
          <button className="text-button" onClick={() => onNavigate("mine")}>Booking history →</button>
        </div>
        {loading ? <p className="muted">Loading your booking activity…</p>
          : recent.length === 0 ? (
            <Empty icon="▦">Your booking activity will appear here.</Empty>
          ) : (
            <div className="recent-bookings">
              {recent.map((booking) => (
                <article className="recent-booking" key={booking.id}>
                  <div className="recent-booking-date">
                    <span>{fmtDate(booking.start_time)}</span>
                    <b>{fmtTime(booking.start_time)}</b>
                  </div>
                  <div className="recent-booking-info">
                    <h4>{booking.resource_name}</h4>
                    <p className="muted">
                      Until {fmtTime(booking.end_time)}
                      {booking.purpose && ` · ${booking.purpose}`}
                    </p>
                    <small className="muted">Requested {fmtDate(booking.created_at || booking.start_time)}</small>
                  </div>
                  <div className="recent-booking-outcome">
                    <span className={"tag " + booking.status}>{OUTCOME[booking.status] || STATUS[booking.status] || booking.status}</span>
                    <small>{booking.status === "approved" || booking.status === "completed"
                      ? "Booking accepted"
                      : booking.status === "pending" || booking.status === "conflict_review"
                        ? "Decision pending"
                        : booking.status === "rejected" || booking.status === "no_show"
                          ? "Not completed"
                          : "Latest outcome"}</small>
                  </div>
                </article>
              ))}
            </div>
          )}
      </section>

      <section className="panel profile-panel">
        <div className="section-title">
          <div><h3>Profile details</h3><p className="muted">Manage the name and email address associated with your bookings.</p></div>
        </div>
        <form onSubmit={save}>
          <div className="profile-fields">
            <label>Full name<input value={name} onChange={(e) => setName(e.target.value)} required minLength={2} /></label>
            <label>Email
              <input value={user.email} disabled />
              <small className="muted">Booking updates are sent to this address.</small>
            </label>
          </div>
          {err && <p className="error">{err}</p>}
          <div className="actions">
            <button type="button" onClick={test}>Send test email</button>
            <button className="primary">Save changes</button>
          </div>
        </form>
      </section>
    </div>
  );
}