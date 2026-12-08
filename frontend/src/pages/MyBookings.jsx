import { useEffect, useState } from "react";
import { api, fmtDate, fmtTime, toInput, STATUS } from "../api";
import { Empty, Modal, useToast } from "../components.jsx";

const LIVE = ["pending", "approved", "checked_in", "conflict_review"];
const ICON = { classroom: "🏫", hall: "🏛️", equipment: "🎥" };

export default function MyBookings() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [view, setView] = useState("upcoming");
  const [edit, setEdit] = useState(null);

  const load = () => api("/bookings/mine").then(setRows);
  useEffect(() => { load(); }, []);

  const act = async (fn, ok) => {
    try { await fn(); toast(ok); load(); } catch (e) { toast(e.message, "err"); }
  };

  const shown = rows.filter((b) => (view === "upcoming" ? LIVE.includes(b.status) : !LIVE.includes(b.status)));

  return (
    <>
      <div className="page-head">
        <div><h2>My bookings</h2><p className="muted">Check in when your slot starts, or change and cancel before it does.</p></div>
        <div className="seg-tabs">
          <button className={view === "upcoming" ? "on" : ""} onClick={() => setView("upcoming")}>Active</button>
          <button className={view === "history" ? "on" : ""} onClick={() => setView("history")}>History</button>
        </div>
      </div>

      {shown.length === 0 ? <Empty>No {view === "upcoming" ? "active bookings" : "past bookings"}.</Empty> : (
        <div className="list">
          {shown.map((b) => (
            <div key={b.id} className="item">
              <span className="res-icon">{ICON[b.resource_category] || "📦"}</span>
              <div className="grow">
                <b>{b.resource_name}</b>
                <p className="muted">{fmtDate(b.start_time)} · {fmtTime(b.start_time)} – {fmtTime(b.end_time)}{b.purpose && ` · ${b.purpose}`}</p>
              </div>
              <span className={"tag " + b.status}>{STATUS[b.status] || b.status}</span>
              <div className="item-actions">
                {b.status === "approved" && (
                  <button className="primary" onClick={() => act(() => api(`/bookings/${b.id}/checkin`, { method: "POST" }), "Checked in.")}>Check in</button>
                )}
                {["pending", "approved", "checked_in"].includes(b.status) && (
                  <button onClick={() => setEdit({ id: b.id, name: b.resource_name, day: toInput(b.start_time).slice(0, 10),
                    start: toInput(b.start_time).slice(11), end: toInput(b.end_time).slice(11), status: b.status })}>
                    {b.status === "checked_in" ? "Extend" : "Change"}
                  </button>
                )}
                {["pending", "approved", "conflict_review"].includes(b.status) && (
                  <button className="danger" onClick={() => window.confirm("Cancel this booking?") &&
                    act(() => api(`/bookings/${b.id}/cancel`, { method: "POST" }), "Booking cancelled.")}>Cancel</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {edit && <ChangeModal edit={edit} onClose={() => setEdit(null)} onDone={() => { setEdit(null); load(); }} />}
    </>
  );
}

function ChangeModal({ edit, onClose, onDone }) {
  const toast = useToast();
  const [f, setF] = useState(edit);
  const [err, setErr] = useState("");
  const [sugg, setSugg] = useState([]);

  const save = async (e) => {
    e.preventDefault(); setErr(""); setSugg([]);
    try {
      await api(`/bookings/${edit.id}`, { method: "PUT", body: {
        start_time: `${f.day}T${f.start}`, end_time: `${f.day}T${f.end}` } });
      toast("Booking updated."); onDone();
    } catch (e2) { setErr(e2.message); setSugg(e2.suggestions || []); }
  };

  return (
    <Modal title={`${edit.status === "checked_in" ? "Extend" : "Change"} ${edit.name}`} onClose={onClose}>
      <form onSubmit={save}>
        <label>Date<input type="date" value={f.day} disabled={edit.status === "checked_in"} onChange={(e) => setF({ ...f, day: e.target.value })} /></label>
        <div className="two">
          <label>From<input type="time" value={f.start} disabled={edit.status === "checked_in"} onChange={(e) => setF({ ...f, start: e.target.value })} /></label>
          <label>To<input type="time" value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></label>
        </div>
        {err && <p className="error">{err}</p>}
        {sugg.length > 0 && (
          <div className="chips">
            {sugg.map((s, i) => (
              <button type="button" key={i} className="chip"
                onClick={() => setF({ ...f, day: s.start_local.slice(0, 10), start: s.start_local.slice(11, 16), end: s.end_local.slice(11, 16) })}>
                {s.start_local.slice(0, 10)} {s.start_local.slice(11, 16)} – {s.end_local.slice(11, 16)}
              </button>
            ))}
          </div>
        )}
        <div className="actions"><button type="button" onClick={onClose}>Close</button><button className="primary">Save</button></div>
      </form>
    </Modal>
  );
}