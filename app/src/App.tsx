import React, { useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import { Icon, ToastProvider, useSystemTheme } from "./components/ui";
import { getSettings, saveSettings } from "./lib/storage";
import Dashboard from "./pages/Dashboard";
import TestSetup from "./pages/TestSetup";
import ExamHall from "./pages/ExamHall";
import Result from "./pages/Result";
import Progress from "./pages/Progress";
import Settings from "./pages/Settings";
import Coverage from "./pages/Coverage";

function TopBar() {
  const [settings, setSettings] = useState<ReturnType<typeof getSettings>>(getSettings());
  const { resolved, setSys } = useSystemTheme(settings.theme);

  const toggleTheme = () => {
    const next: "light" | "dark" = resolved === "dark" ? "light" : "dark";
    setSys(next);
    const s = { ...getSettings(), theme: next };
    saveSettings(s);
    setSettings(s);
  };

  useEffect(() => {
    const s = getSettings();
    if (s.theme !== "system") setSys(s.theme);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-mark">J</span>
        <span>
          PYQ Studio
          <span className="brand-sub" style={{ display: "block" }}>JEE PYQ Mock Platform</span>
        </span>
      </div>
      <nav className="nav">
        <NavLink to="/" end className={({ isActive }) => (isActive ? "active" : "")}><Icon name="home" size={15} /> Dashboard</NavLink>
        <NavLink to="/progress" className={({ isActive }) => (isActive ? "active" : "")}><Icon name="chart" size={15} /> Progress</NavLink>
        <NavLink to="/coverage" className={({ isActive }) => (isActive ? "active" : "")}><Icon name="book" size={15} /> Coverage</NavLink>
        <NavLink to="/settings" className={({ isActive }) => (isActive ? "active" : "")}><Icon name="settings" size={15} /> Settings</NavLink>
      </nav>
      <div className="topbar-right">
        <button className="btn btn-ghost btn-icon" onClick={toggleTheme} title="Toggle theme" aria-label="Toggle theme">
          <Icon name={resolved === "dark" ? "sun" : "moon"} size={17} />
        </button>
      </div>
    </header>
  );
}

function Shell() {
  const loc = useLocation();
  const examMode = loc.pathname.startsWith("/exam");
  useEffect(() => {
    document.body.classList.toggle("exam-mode", examMode);
    window.scrollTo(0, 0);
  }, [loc.pathname, examMode]);

  if (examMode) {
    return (
      <Routes>
        <Route path="/exam/:exam" element={<ExamHall />} />
        <Route path="/exam/:exam/result/:id" element={<Result />} />
      </Routes>
    );
  }

  return (
    <div className="app-shell">
      <TopBar />
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/setup/:exam" element={<TestSetup />} />
        <Route path="/result/:id" element={<Result />} />
        <Route path="/progress" element={<Progress />} />
        <Route path="/coverage" element={<Coverage />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Dashboard />} />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <ToastProvider>
      <Shell />
    </ToastProvider>
  );
}
