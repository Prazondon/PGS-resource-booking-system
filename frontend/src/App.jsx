import { useEffect, useState } from "react";
import { api, getToken, setToken } from "./api";
import { ToastProvider } from "./components.jsx";
import Login from "./pages/Login.jsx";
import Resources from "./pages/Resources.jsx";
import MyBookings from "./pages/MyBookings.jsx";
import Admin from "./pages/Admin.jsx";
import Profile from "./pages/Profile.jsx";

function Shell() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState("resources");
  const [notes, setNotes] = useState({ unread: 0, items: [] });
  const [showNotes, setShowNotes] = useState(false);

  useEffect(() => {
    if (!getToken()) return setReady(true);
    api("/auth/me").then(setUser).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);

  const loadNotes = () => api("/notifications").then(setNotes).catch(() => {});
  useEffect(() => {
    if (!user) return;
    loadNotes();
    const t = setInterval(loadNotes, 30000);
    return () => clearInterval(t);
  }, [user]);

  const logout = () => { setToken(null); setUser(null); setTab("resources"); };
  const openNotes = async () => {
    const next = !showNotes;
    setShowNotes(next);
    if (next && notes.unread) { await api("/notifications/read-all", { method: "POST" }); loadNotes(); }
  };

  if (!ready) return <p className="center">Loading…</p>;
  if (!user) return <Login onLogin={setUser} />;

  const tabs = [["resources", "Resources"], ["mine", "My bookings"], ...(user.role === "admin" ? [["admin", "Admin"]] : [])];

  return (
    <>
      <header className="topbar">
        <div className="brand"><span className="logo">PGS</span> Resource Booking</div>
        <nav>
          {tabs.map(([k, label]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{label}</button>
          ))}
        </nav>
        <div className="right">
          <div className="bell-wrap">
            <button className="icon" onClick={openNotes} aria-label="Notifications">
              🔔{notes.unread > 0 && <b className="dot">{notes.unread}</b>}
            </button>
            {showNotes && (
              <div className="notes">
                <h4>Notifications</h4>
                {notes.items.length === 0 && <p className="muted">Nothing yet.</p>}
                {notes.items.map((n) => <p key={n.id} className={n.is_read ? "" : "unread"}>{n.message}</p>)}
              </div>
            )}
          </div>
          <button className={"user-btn " + (tab === "profile" ? "on" : "")} onClick={() => setTab("profile")}>
            <span className="avatar">{user.name[0]}</span>
            <span className="who">{user.name}<small>{user.role}</small></span>
          </button>
          <button className="ghost" onClick={logout}>Log out</button>
        </div>
      </header>

     

      <main>
        {tab === "resources" && <Resources user={user} />}
        {tab === "mine" && <MyBookings />}
        {tab === "admin" && user.role === "admin" && <Admin />}
        {tab === "profile" && <Profile user={user} onUpdate={setUser} onNavigate={setTab} />}
      </main>
    </>
  );
}

export default function App() {
  return <ToastProvider><Shell /></ToastProvider>;
}