import { useState } from "react";
import { api, setToken } from "../api";

export default function Login({ onLogin }) {
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setErr(""); setBusy(true);
    try {
      const body = mode === "login" ? { email: f.email, password: f.password } : f;
      const r = await api(`/auth/${mode}`, { method: "POST", body });
      setToken(r.access_token);
      onLogin(r.user);
    } catch (e2) { setErr(e2.message); } finally { setBusy(false); }
  };

  return (
    <div className="auth">
      <div className="hero">
        <span className="logo big">PGS</span>
        <p>Presidential Graduate School</p>
        <h1>Book class, halls, and equipments in seconds.</h1>
        <ul>
          <li>See what is free right now</li>
          <li>No double bookings, ever</li>
          <li>Get an email when your booking is confirmed</li>
        </ul>
      </div>
      <form className="auth-card" onSubmit={submit}>
        <h2>{mode === "login" ? "Welcome back" : "Create your account"}</h2>
        {mode === "register" && (
          <label>Full name<input value={f.name} onChange={set("name")} required minLength={2} /></label>
        )}
        <label>Email
          <input type="email" value={f.email} onChange={set("email")} required />
          {mode === "register" && <small className="muted">Booking updates are emailed to this address.</small>}
        </label>
        <label>Password<input type="password" value={f.password} onChange={set("password")} required minLength={6} /></label>
        {err && <p className="error">{err}</p>}
        <button className="primary block" disabled={busy}>
          {busy ? "Please wait…" : mode === "login" ? "Log in" : "Create student account"}
        </button>
        <a href="#" onClick={(e) => { e.preventDefault(); setErr(""); setMode(mode === "login" ? "register" : "login"); }}>
          {mode === "login" ? "New student? Register" : "Have an account? Log in"}
        </a>
      </form>
    </div>
  );
}