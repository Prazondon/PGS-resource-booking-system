import { useEffect, useState } from "react";
import { api, fmt, fmtTime, STATUS } from "../api";
import { Empty, Modal, useToast } from "../components.jsx";

const ROLES = ["student", "faculty", "admin"];

const BLANK_RESOURCE = {
  name: "", category: "classroom", location: "", capacity: 20, description: "",
  requires_approval: false, max_duration_minutes: 120,
  student_advance_days: 7, faculty_advance_days: 30,
  open_hour: 8, close_hour: 20, checkin_grace_minutes: 15, is_active: true,
};

/* ============ Main page with four tabs ============ */
export default function Admin() {
  const [tab, setTab] = useState("requests");
  const tabs = [
    ["requests", "Requests"],
    ["resources", "Resources"],
    ["users", "Users"],
    ["reports", "Reports"],
  ];

  return (
    <>
      <div className="page-head">
        <div>
          <h2>Administration</h2>
          <p className="muted">Approve requests, manage resources and users, and read usage reports.</p>
        </div>
        <div className="seg-tabs">
          {tabs.map(([key, label]) => (
            <button key={key} className={tab === key ? "on" : ""} onClick={() => setTab(key)}>
              {label}
            </button>
          ))}
        </div>
      </div>

      {tab === "requests" && <Requests />}
      {tab === "resources" && <ResourcesTab />}
      {tab === "users" && <UsersTab />}
      {tab === "reports" && <Reports />}
    </>
  );
}

/* ============ 1. Requests: approve or reject ============ */
function Requests() {
  const toast = useToast();
  const [rows, setRows] = useState([]);

  const load = () => api("/admin/bookings").then(setRows);
  useEffect(() => { load(); }, []);

  const approve = async (id) => {
    try {
      await api(`/admin/bookings/${id}/approve`, { method: "POST" });
      toast("Approved. A confirmation email was sent to the user.");
      load();
    } catch (e) { toast(e.message, "err"); }
  };

  const reject = async (id) => {
    const reason = window.prompt("Reason for rejecting (optional):");
    if (reason === null) return; // admin pressed Cancel
    try {
      await api(`/admin/bookings/${id}/reject`, { method: "POST", body: { reason } });
      toast("Rejected. The user was emailed.");
      load();
    } catch (e) { toast(e.message, "err"); }
  };

  if (rows.length === 0) return <Empty icon="✅">Nothing is waiting for a decision.</Empty>;

  return (
    <div className="list">
      {rows.map((b) => (
        <div key={b.id} className="item">
          <div className="grow">
            <b>{b.resource_name}</b>{" "}
            <span className="tag pending">{b.resource_category}</span>{" "}
            {b.status === "conflict_review" && (
              <span className="tag conflict_review">Faculty priority conflict</span>
            )}
            <p className="muted">
              {fmt(b.start_time)} – {fmtTime(b.end_time)} · {b.user_name} ({b.user_role})
              {b.purpose && ` · ${b.purpose}`}
            </p>
          </div>
          <div className="item-actions">
            <button className="primary" onClick={() => approve(b.id)}>Approve</button>
            <button className="danger" onClick={() => reject(b.id)}>Reject</button>
          </div>
        </div>
      ))}
    </div>
  );
}

/* ============ 2. Resources: grouped by category ============ */
function ResourcesTab() {
  const toast = useToast();
  const [rows, setRows] = useState([]);
  const [cats, setCats] = useState([]);
  const [form, setForm] = useState(null); // resource being added or edited

  const load = () => {
    api("/resources").then(setRows);
    api("/categories").then(setCats);
  };
  useEffect(() => { load(); }, []);

  const toggleActive = async (r) => {
    try {
      await api(`/resources/${r.id}`, { method: "PUT", body: { ...r, is_active: !r.is_active } });
      load();
    } catch (e) { toast(e.message, "err"); }
  };

  return (
    <>
      <div className="toolbar">
        <button className="primary" onClick={() => setForm(BLANK_RESOURCE)}>+ Add resource</button>
      </div>

      {cats.map((c) => {
        const items = rows.filter((r) => r.category === c.key);
        return (
          <div key={c.key} className="panel">
            <h3>
              {c.icon} {c.label}{" "}
              {c.requires_approval && <small className="muted">· always needs approval</small>}
            </h3>
            {items.length === 0 ? (
              <p className="muted">None yet.</p>
            ) : (
              <table>
                <thead>
                  <tr><th>Name</th><th>Location</th><th>Rules</th><th>Status</th><th></th></tr>
                </thead>
                <tbody>
                  {items.map((r) => (
                    <tr key={r.id}>
                      <td><b>{r.name}</b></td>
                      <td>{r.location}</td>
                      <td>
                        <small>
                          {r.open_hour}–{r.close_hour}h · max {r.max_duration_minutes} min ·{" "}
                          {r.approval_required ? "approval" : "auto"}
                        </small>
                      </td>
                      <td>
                        <span className={"tag " + (r.is_active ? "approved" : "cancelled")}>
                          {r.is_active ? "Active" : "Inactive"}
                        </span>
                      </td>
                      <td className="right-cell">
                        <button onClick={() => setForm(r)}>Edit</button>
                        <button onClick={() => toggleActive(r)}>
                          {r.is_active ? "Deactivate" : "Activate"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        );
      })}

      {form && (
        <ResourceForm
          initial={form}
          cats={cats}
          onClose={() => setForm(null)}
          onSaved={() => { setForm(null); load(); }}
        />
      )}
    </>
  );
}

function ResourceForm({ initial, cats, onClose, onSaved }) {
  const toast = useToast();
  const [f, setF] = useState(initial);
  const [err, setErr] = useState("");

  // Equipment always needs approval, so the checkbox is locked on for it.
  const locked = cats.find((c) => c.key === f.category)?.requires_approval;
  const text = (key) => (e) => setF({ ...f, [key]: e.target.value });
  const num = (key) => (e) => setF({ ...f, [key]: Number(e.target.value) });

  const save = async (e) => {
    e.preventDefault();
    setErr("");
    const body = { ...f, requires_approval: locked || f.requires_approval };
    try {
      if (f.id) await api(`/resources/${f.id}`, { method: "PUT", body });
      else await api("/resources", { method: "POST", body });
      toast("Resource saved.");
      onSaved();
    } catch (e2) { setErr(e2.message); }
  };

  return (
    <Modal title={f.id ? `Edit ${initial.name}` : "Add resource"} onClose={onClose} wide>
      <form onSubmit={save}>
        <div className="two">
          <label>Name<input value={f.name} onChange={text("name")} required /></label>
          <label>Category
            <select value={f.category} onChange={text("category")}>
              {cats.map((c) => <option key={c.key} value={c.key}>{c.icon} {c.label}</option>)}
            </select>
          </label>
        </div>

        <div className="two">
          <label>Location<input value={f.location} onChange={text("location")} /></label>
          <label>Capacity<input type="number" min="0" value={f.capacity} onChange={num("capacity")} /></label>
        </div>

        <label>Description<input value={f.description} onChange={text("description")} /></label>

        <div className="four">
          <label>Opens (hour)<input type="number" min="0" max="23" value={f.open_hour} onChange={num("open_hour")} /></label>
          <label>Closes (hour)<input type="number" min="1" max="23" value={f.close_hour} onChange={num("close_hour")} /></label>
          <label>Max minutes<input type="number" min="15" value={f.max_duration_minutes} onChange={num("max_duration_minutes")} /></label>
          <label>Check-in grace<input type="number" min="1" value={f.checkin_grace_minutes} onChange={num("checkin_grace_minutes")} /></label>
        </div>

        <div className="two">
          <label>Student advance days<input type="number" min="0" value={f.student_advance_days} onChange={num("student_advance_days")} /></label>
          <label>Faculty advance days<input type="number" min="0" value={f.faculty_advance_days} onChange={num("faculty_advance_days")} /></label>
        </div>

        <label className="check">
          <input
            type="checkbox"
            checked={locked || f.requires_approval}
            disabled={locked}
            onChange={(e) => setF({ ...f, requires_approval: e.target.checked })}
          />
          Requires administrator approval {locked && "(always on for this category)"}
        </label>
        <label className="check">
          <input type="checkbox" checked={f.is_active} onChange={(e) => setF({ ...f, is_active: e.target.checked })} />
          Active
        </label>

        {err && <p className="error">{err}</p>}
        <div className="actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button className="primary">Save</button>
        </div>
      </form>
    </Modal>
  );
}

/* ============ 3. Users: list, change role, add ============ */
function UsersTab() {
  const toast = useToast();
  const blank = { name: "", email: "", password: "", role: "faculty" };
  const [rows, setRows] = useState([]);
  const [f, setF] = useState(blank);
  const [err, setErr] = useState("");

  const load = () => api("/admin/users").then(setRows);
  useEffect(() => { load(); }, []);

  const changeRole = async (u, role) => {
    try {
      await api(`/admin/users/${u.id}/role`, { method: "PUT", body: { role } });
      toast("Role updated.");
      load();
    } catch (e) { toast(e.message, "err"); load(); }
  };

  const addUser = async (e) => {
    e.preventDefault();
    setErr("");
    try {
      await api("/admin/users", { method: "POST", body: f });
      toast("User created.");
      setF(blank);
      load();
    } catch (e2) { setErr(e2.message); }
  };

  const roleSelect = (value, onChange) => (
    <select value={value} onChange={onChange}>
      {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
    </select>
  );

  return (
    <>
      <div className="panel">
        <h3>Users</h3>
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
          <tbody>
            {rows.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.email}</td>
                <td>{roleSelect(u.role, (e) => changeRole(u, e.target.value))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <form className="panel" onSubmit={addUser}>
        <h3>Add user</h3>
        <div className="four">
          <label>Name
            <input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required />
          </label>
          <label>Email
            <input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required />
          </label>
          <label>Password
            <input type="password" minLength={6} value={f.password}
              onChange={(e) => setF({ ...f, password: e.target.value })} required />
          </label>
          <label>Role
            {roleSelect(f.role, (e) => setF({ ...f, role: e.target.value }))}
          </label>
        </div>
        {err && <p className="error">{err}</p>}
        <div className="actions"><button className="primary">Create user</button></div>
      </form>
    </>
  );
}

/* ============ 4. Reports ============ */
function Reports() {
  const [s, setS] = useState(null);
  useEffect(() => { api("/admin/stats").then(setS); }, []);
  if (!s) return <p className="muted">Loading…</p>;

  const maxHours = Math.max(1, ...s.usage.map((u) => u.hours));
  const maxDay = Math.max(1, ...s.daily.map((d) => d.count));

  return (
    <>
      <div className="stats">
        <div className="stat"><b>{s.total}</b><span>Total bookings</span></div>
        <div className="stat"><b>{s.waiting}</b><span>Waiting for decision</span></div>
        <div className="stat"><b>{s.no_show_rate}%</b><span>No-show rate</span></div>
        <div className="stat"><b>{s.by_status.completed || 0}</b><span>Completed</span></div>
      </div>

      <div className="panel">
        <h3>Bookings per day (last 14 days)</h3>
        <div className="bars">
          {s.daily.map((d) => (
            <div key={d.day} className="bar-col" title={`${d.day}: ${d.count}`}>
              <div className="bar" style={{ height: (d.count / maxDay) * 100 + "%" }} />
              <small>{d.day.slice(8)}</small>
            </div>
          ))}
        </div>
      </div>

      <div className="panel">
        <h3>Resource usage (checked-in and completed)</h3>
        {s.usage.map((u) => (
          <div key={u.resource} className="usage">
            <span className="u-name">{u.resource}</span>
            <div className="u-bar"><div style={{ width: (u.hours / maxHours) * 100 + "%" }} /></div>
            <span className="u-num">{u.hours} h · {u.bookings}</span>
          </div>
        ))}
      </div>

      <div className="panel">
        <h3>By status</h3>
        <div className="chips">
          {Object.entries(s.by_status).map(([k, v]) => (
            <span key={k} className={"tag " + k}>{STATUS[k] || k}: {v}</span>
          ))}
        </div>
      </div>
    </>
  );
}