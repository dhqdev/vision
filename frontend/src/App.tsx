import { useEffect, useState, type FormEvent } from "react";
import { API_BASE, currentUser, logout, onAuthChange } from "./api";
import { Toast } from "./components/ui";
import Addons from "./pages/Addons";
import Admin from "./pages/Admin";
import Console from "./pages/Console";
import Detail from "./pages/Detail";
import Discover from "./pages/Discover";
import Home from "./pages/Home";
import Library from "./pages/Library";
import Login from "./pages/Login";
import Player from "./pages/Player";
import Search from "./pages/Search";
import SettingsPage from "./pages/SettingsPage";
import SuperAdmin from "./pages/SuperAdmin";
import { navigate, useRoute, withQuery } from "./router";
import type { User } from "./types";

const NAV: [string, string][] = [
  ["/", "Início"],
  ["/discover", "Descobrir"],
  ["/library", "Biblioteca"],
  ["/addons", "Add-ons"],
  ["/settings", "Configurações"],
  ["/console", "API"],
];

export default function App() {
  const [user, setUser] = useState<User | null>(currentUser);
  const route = useRoute();
  const [notice, setNotice] = useState<string | null>(null);
  const [q, setQ] = useState("");

  useEffect(() => onAuthChange(setUser), []);
  useEffect(() => {
    const n = sessionStorage.getItem("vision.notice");
    if (n && user) {
      sessionStorage.removeItem("vision.notice");
      setNotice(n);
    }
  }, [user]);

  if (!user) return <Login />;

  const section = "/" + (route.parts[0] ?? "");
  let page;
  switch (route.parts[0]) {
    case undefined:
      page = <Home />;
      break;
    case "discover":
      page = <Discover route={route} />;
      break;
    case "search":
      page = <Search route={route} />;
      break;
    case "detail":
      page = <Detail key={route.parts.join("/")} route={route} />;
      break;
    case "player":
      page = <Player />;
      break;
    case "library":
      page = <Library />;
      break;
    case "addons":
      page = <Addons />;
      break;
    case "settings":
      page = <SettingsPage />;
      break;
    case "admin":
      page = user.role === "admin" ? <Admin /> : <p className="page">Acesso restrito a administradores.</p>;
      break;
    case "superadmin":
      page = user.superAdmin ? <SuperAdmin /> : <p className="page">Acesso restrito ao super admin.</p>;
      break;
    case "console":
      page = <Console />;
      break;
    default:
      page = <p className="page">Página não encontrada.</p>;
  }

  function search(e: FormEvent) {
    e.preventDefault();
    if (q.trim()) navigate(withQuery("/search", { q: q.trim() }));
  }

  return (
    <div className="app">
      <header className="topbar">
        <a className="brand" href="#/">
          <span className="logo">V</span> Vision
        </a>
        <nav>
          {NAV.map(([to, label]) => (
            <a key={to} href={"#" + to} className={section === to ? "active" : ""}>
              {label}
            </a>
          ))}
          {user.role === "admin" && (
            <a href="#/admin" className={section === "/admin" ? "active" : ""}>
              Admin
            </a>
          )}
          {user.superAdmin && (
            <a href="#/superadmin" className={section === "/superadmin" ? "active" : ""}>
              Super Admin
            </a>
          )}
        </nav>
        <form className="top-search" onSubmit={search}>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar…" />
        </form>
        <div className="user">
          <span title={user.email}>{user.name}</span>
          <button className="btn small ghost" onClick={() => logout()}>
            Sair
          </button>
        </div>
      </header>
      <main>{page}</main>
      <footer className="footer muted small">
        Vision web {__APP_VERSION__} · compatível com add-ons do Stremio · <a href={API_BASE + "/api/docs"} target="_blank" rel="noreferrer">API</a>
      </footer>
      <Toast message={notice} onDone={() => setNotice(null)} />
    </div>
  );
}
