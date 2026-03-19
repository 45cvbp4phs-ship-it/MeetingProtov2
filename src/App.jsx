import { useState, useEffect, useRef, useCallback } from "react";

// ─── Auth ───────────────────────────────────────────────────────────
async function loginAPI(username, password) {
  const r = await fetch("/api/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || "Login fehlgeschlagen");
  return d;
}

async function verifyToken(token) {
  const r = await fetch("/api/verify", {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!r.ok) return null;
  return r.json();
}

// ─── IndexedDB ──────────────────────────────────────────────────────
const DB = "MeetingMindV2";
function openDB() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 2);
    r.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains("meetings")) {
        const s = db.createObjectStore("meetings", { keyPath: "id", autoIncrement: true });
        s.createIndex("date", "date");
      }
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function dbOp(store, mode, fn) {
  const db = await openDB();
  return new Promise((res, rej) => {
    const tx = db.transaction(store, mode);
    const result = fn(tx.objectStore(store));
    if (result && result.onsuccess !== undefined) {
      result.onsuccess = () => res(result.result);
      result.onerror = () => rej(result.error);
    } else {
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error);
    }
  });
}
const saveMeeting = (m) => dbOp("meetings", "readwrite", (s) => s.add(m));
const getAllMeetings = () => dbOp("meetings", "readonly", (s) => s.getAll());
const deleteMeetingDB = (id) => dbOp("meetings", "readwrite", (s) => s.delete(id));

// ─── Claude API ─────────────────────────────────────────────────────
async function callClaude(system, user, apiKey, maxTokens = 1024) {
  const r = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
    body: JSON.stringify({ model: "claude-sonnet-4-20250514", max_tokens: maxTokens, system, messages: [{ role: "user", content: user }] }),
  });
  if (!r.ok) throw new Error(`API ${r.status}`);
  const d = await r.json();
  return d.content.map((b) => b.text || "").join("");
}

// ─── Speech Recognition ─────────────────────────────────────────────
function useSpeech() {
  const ref = useRef(null);
  const alive = useRef(false);
  const [on, setOn] = useState(false);
  const [text, setText] = useState("");
  const [interim, setInterim] = useState("");

  const start = useCallback((lang = "de-DE") => {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return;
    if (ref.current) try { ref.current.abort(); } catch {}
    const rec = new SR();
    rec.continuous = true; rec.interimResults = true; rec.lang = lang; rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let f = "", im = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) f += t + " "; else im += t;
      }
      if (f) setText((p) => p + f);
      setInterim(im);
    };
    rec.onend = () => { if (alive.current) try { rec.start(); } catch {} };
    rec.onerror = (e) => { if (e.error === "not-allowed") { setOn(false); alive.current = false; } };
    ref.current = rec; rec.start(); setOn(true); alive.current = true;
  }, []);

  const stop = useCallback(() => {
    alive.current = false; setOn(false); setInterim("");
    if (ref.current) try { ref.current.stop(); } catch {}
  }, []);

  return { on, text, interim, start, stop, setText };
}

// ─── Prompts ────────────────────────────────────────────────────────
const SYS_ANALYSIS = `Du bist Meeting Mind, ein präziser Meeting-Analyst. Analysiere das Transkript auf:
1. Widersprüche zu früheren Aussagen (auch aus vergangenen Meetings)
2. Offene Punkte die erwähnt aber nicht geklärt wurden
3. Vage Zusagen ohne Verantwortlichkeit oder Deadline
4. Wichtige Entscheidungen die getroffen wurden

REGELN:
- Wenn nichts Relevantes: antworte exakt "NONE"
- Sonst gib 1-3 Hinweise, je eine Zeile:
  ⚠️ Widerspruch: [Beschreibung]
  ❓ Offen: [Beschreibung]
  🔍 Vage: [Beschreibung]
  ✅ Entscheidung: [Beschreibung]
- Max 2 Sätze pro Hinweis. Auf Deutsch.`;

const SYS_CHAT = `Du bist Meeting Mind, ein persönlicher Meeting-Assistent. Du hast Zugriff auf das aktuelle Meeting-Transkript und Zusammenfassungen vergangener Meetings.
REGELN:
- Antworte präzise und knapp (max 3-4 Sätze)
- Referenziere Quellen: [Meeting vom DD.MM.]
- Wenn du etwas nicht weißt, sag es ehrlich
- Antworte auf Deutsch`;

const SYS_SUMMARY = `Erstelle eine knappe Zusammenfassung des Meeting-Transkripts.
FORMAT (exakt einhalten):
TITEL: [Kurzer Meeting-Titel, max 6 Worte]
ZUSAMMENFASSUNG: [2-3 Sätze Kerninhalt]
ENTSCHEIDUNGEN: [Kommagetrennte Liste oder "Keine"]
OFFENE PUNKTE: [Kommagetrennte Liste oder "Keine"]
TEILNEHMER: [Erkannte Namen oder "Nicht erkannt"]
Auf Deutsch. Sei extrem knapp.`;

// ─── Icons ──────────────────────────────────────────────────────────
const MicSVG = () => <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/></svg>;
const StopSVG = () => <svg width="26" height="26" viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="6" width="12" height="12" rx="2.5"/></svg>;
const SendSVG = () => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="22" x2="11" y1="2" y2="13"/><polygon points="22 2 15 22 11 13 2 9 22 2"/></svg>;
const ArchiveSVG = () => <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="3" width="20" height="5" rx="1"/><path d="M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8"/><path d="M10 12h4"/></svg>;
const GearSVG = () => <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.68 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.68a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.65 1.65 0 0 0 19.4 9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>;
const BackSVG = () => <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></svg>;
const TrashSVG = () => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/></svg>;
const SearchSVG = () => <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>;
const LogoutSVG = () => <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" x2="9" y1="12" y2="12"/></svg>;

const WaveAnim = () => (
  <svg width="36" height="20" viewBox="0 0 36 20" fill="none" style={{ display: "block" }}>
    {[0,1,2,3,4].map(i => (
      <rect key={i} x={2+i*7} width="3" rx="1.5" fill="currentColor" opacity={0.5}>
        <animate attributeName="height" values="4;14;4" dur={`${0.5+i*0.08}s`} repeatCount="indefinite"/>
        <animate attributeName="y" values="8;3;8" dur={`${0.5+i*0.08}s`} repeatCount="indefinite"/>
      </rect>
    ))}
  </svg>
);

// ─── Login Screen ───────────────────────────────────────────────────
function LoginScreen({ onLogin }) {
  const [user, setUser] = useState("");
  const [pass, setPass] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async () => {
    if (!user.trim() || !pass) return;
    setError(""); setLoading(true);
    try {
      const data = await loginAPI(user.trim(), pass);
      onLogin(data.token, data.username);
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
  };

  return (
    <div style={LS.wrap}>
      <div style={LS.card}>
        <div style={LS.icon}>🎙️</div>
        <div style={LS.title}>Meeting Mind</div>
        <div style={LS.sub}>Anmelden um fortzufahren</div>

        {error && <div style={LS.error}>{error}</div>}

        <input
          style={LS.input}
          type="text"
          placeholder="Benutzername"
          value={user}
          onChange={e => setUser(e.target.value)}
          onKeyDown={e => e.key === "Enter" && handleSubmit()}
          autoComplete="username"
          autoCapitalize="off"
        />
        <input
          style={LS.input}
          type="password"
          placeholder="Passwort"
          value={pass}
          onChange={e => setPass(e.target.value)}
          onKeyDown={e => e.key === "Enter" && handleSubmit()}
          autoComplete="current-password"
        />
        <button
          style={{ ...LS.btn, opacity: loading || !user.trim() || !pass ? 0.5 : 1 }}
          onClick={handleSubmit}
          disabled={loading || !user.trim() || !pass}
        >
          {loading ? "Wird geprüft..." : "Anmelden"}
        </button>
      </div>
      <div style={LS.footer}>Zugriff nur mit gültigen Zugangsdaten</div>
    </div>
  );
}

const LS = {
  wrap: { fontFamily: "'Outfit',system-ui,sans-serif", background: "#060710", minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: 24 },
  card: { width: "100%", maxWidth: 360, display: "flex", flexDirection: "column", gap: 14 },
  icon: { fontSize: 48, textAlign: "center", marginBottom: 4 },
  title: { fontSize: 26, fontWeight: 700, textAlign: "center", color: "rgba(255,255,255,0.88)", letterSpacing: "-0.02em" },
  sub: { fontSize: 14, textAlign: "center", color: "rgba(255,255,255,0.25)", marginBottom: 8 },
  error: { background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.15)", borderRadius: 11, padding: "10px 14px", fontSize: 13, color: "#f87171", textAlign: "center" },
  input: { width: "100%", background: "rgba(255,255,255,0.04)", border: "1px solid rgba(255,255,255,0.07)", borderRadius: 13, padding: "14px 16px", color: "#e2e4ea", fontSize: 15, outline: "none", fontFamily: "inherit", boxSizing: "border-box" },
  btn: { width: "100%", background: "linear-gradient(135deg,#3b82f6,#6366f1)", border: "none", borderRadius: 13, padding: "14px 0", color: "#fff", fontSize: 15, fontWeight: 600, cursor: "pointer", fontFamily: "inherit", marginTop: 4, transition: "opacity 0.2s" },
  footer: { marginTop: 32, fontSize: 12, color: "rgba(255,255,255,0.1)", textAlign: "center" },
};

// ─── Main App ───────────────────────────────────────────────────────
export default function App() {
  const [authState, setAuthState] = useState("loading"); // loading | login | ready
  const [username, setUsername] = useState("");
  const [token, setToken] = useState("");

  // Check for existing session
  useEffect(() => {
    const stored = localStorage.getItem("mm2_token");
    if (stored) {
      verifyToken(stored).then(data => {
        if (data?.valid) {
          setToken(stored);
          setUsername(data.username);
          setAuthState("ready");
        } else {
          localStorage.removeItem("mm2_token");
          setAuthState("login");
        }
      }).catch(() => {
        setAuthState("login");
      });
    } else {
      setAuthState("login");
    }
  }, []);

  const handleLogin = (newToken, name) => {
    localStorage.setItem("mm2_token", newToken);
    setToken(newToken);
    setUsername(name);
    setAuthState("ready");
  };

  const handleLogout = () => {
    localStorage.removeItem("mm2_token");
    setToken("");
    setUsername("");
    setAuthState("login");
  };

  if (authState === "loading") {
    return (
      <div style={{ fontFamily: "'Outfit',system-ui,sans-serif", background: "#060710", minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "rgba(255,255,255,0.2)", fontSize: 14 }}>
        Wird geladen...
      </div>
    );
  }

  if (authState === "login") {
    return <LoginScreen onLogin={handleLogin} />;
  }

  return <MeetingMind username={username} onLogout={handleLogout} />;
}

// ─── Meeting Mind (Protected) ───────────────────────────────────────
function MeetingMind({ username, onLogout }) {
  const [view, setView] = useState("meeting");
  const [apiKey, setApiKey] = useState("");
  const [chat, setChat] = useState([]);
  const [chatIn, setChatIn] = useState("");
  const [insights, setInsights] = useState([]);
  const [meetings, setMeetings] = useState([]);
  const [selMeeting, setSelMeeting] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [sending, setSending] = useState(false);
  const [time, setTime] = useState(0);
  const [lang, setLang] = useState("de-DE");
  const [intv, setIntv] = useState(60);
  const [keyVis, setKeyVis] = useState(false);
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("transcript");
  const [speakerLabel, setSpeakerLabel] = useState("");

  const speech = useSpeech();
  const tRef = useRef(null);
  const cRef = useRef(null);
  const timerRef = useRef(null);
  const analysisRef = useRef(null);
  const lastAnalyzed = useRef("");
  const meetStartRef = useRef(null);

  useEffect(() => {
    try {
      const k = localStorage.getItem("mm2_key"); if (k) setApiKey(k);
      const l = localStorage.getItem("mm2_lang"); if (l) setLang(l);
      const a = localStorage.getItem("mm2_int"); if (a) setIntv(parseInt(a));
    } catch {}
  }, []);

  useEffect(() => { getAllMeetings().then(setMeetings).catch(() => {}); }, [view, saving]);
  useEffect(() => { tRef.current?.scrollIntoView({ behavior: "smooth" }); }, [speech.text, speech.interim]);
  useEffect(() => { cRef.current?.scrollIntoView({ behavior: "smooth" }); }, [chat]);

  useEffect(() => {
    if (speech.on) { setTime(0); timerRef.current = setInterval(() => setTime(t => t + 1), 1000); }
    else clearInterval(timerRef.current);
    return () => clearInterval(timerRef.current);
  }, [speech.on]);

  useEffect(() => {
    if (speech.on && apiKey && intv > 0) {
      analysisRef.current = setInterval(doAnalysis, intv * 1000);
    } else clearInterval(analysisRef.current);
    return () => clearInterval(analysisRef.current);
  }, [speech.on, apiKey, intv, speech.text]);

  const doAnalysis = async () => {
    const t = speech.text;
    if (!t || t === lastAnalyzed.current || !apiKey) return;
    lastAnalyzed.current = t;
    setAnalyzing(true);
    try {
      let ctx = "";
      try {
        const past = await getAllMeetings();
        const recent = past.slice(-3);
        if (recent.length) ctx = "\n\nFRÜHERE MEETINGS:\n" + recent.map(m =>
          `[${new Date(m.date).toLocaleDateString("de-DE")}${m.title ? " – " + m.title : ""}]: ${m.summary || m.transcript.slice(0, 600)}`
        ).join("\n\n");
      } catch {}
      const res = await callClaude(SYS_ANALYSIS, `TRANSKRIPT:\n${t}${ctx}`, apiKey);
      if (res && !res.includes("NONE")) {
        const items = res.split("\n").filter(l => l.trim().length > 3);
        if (items.length) setInsights(prev => [...items.map(text => ({ text, ts: Date.now() })), ...prev].slice(0, 15));
      }
    } catch (e) { console.error(e); }
    setAnalyzing(false);
  };

  const makeSummary = async (transcript) => {
    if (!apiKey) return null;
    try {
      const r = await callClaude(SYS_SUMMARY, transcript, apiKey, 512);
      const o = {}; for (const l of r.split("\n")) {
        const [k, ...v] = l.split(":"); const key = k?.trim(); const val = v.join(":").trim();
        if (key === "TITEL") o.title = val;
        else if (key === "ZUSAMMENFASSUNG") o.summary = val;
        else if (key === "ENTSCHEIDUNGEN") o.decisions = val;
        else if (key === "OFFENE PUNKTE") o.open = val;
        else if (key === "TEILNEHMER") o.participants = val;
      }
      return o;
    } catch { return null; }
  };

  const handleToggle = async () => {
    if (speech.on) {
      speech.stop();
      if (speech.text.trim()) {
        setSaving(true);
        const m = { date: meetStartRef.current || new Date().toISOString(), transcript: speech.text.trim(), duration: time, title: "", summary: "", decisions: "", openPoints: "", participants: "", insights: insights.map(i => i.text), user: username };
        const s = await makeSummary(speech.text.trim());
        if (s) { m.title = s.title || ""; m.summary = s.summary || ""; m.decisions = s.decisions || ""; m.openPoints = s.open || ""; m.participants = s.participants || ""; }
        await saveMeeting(m).catch(() => {});
        setSaving(false);
      }
      speech.setText(""); setInsights([]); setChat([]); lastAnalyzed.current = ""; setTab("transcript"); meetStartRef.current = null;
    } else {
      meetStartRef.current = new Date().toISOString();
      speech.start(lang);
    }
  };

  const addLabel = () => {
    if (!speakerLabel.trim()) return;
    speech.setText(p => p + `\n[${speakerLabel.trim()}]: `);
    setSpeakerLabel("");
  };

  const handleChat = async () => {
    if (!chatIn.trim() || !apiKey || sending) return;
    const q = chatIn.trim(); setChatIn("");
    setChat(p => [...p, { role: "user", text: q }]);
    setSending(true);
    try {
      let ctx = `TRANSKRIPT:\n${speech.text || "(leer)"}`;
      try {
        const past = await getAllMeetings();
        if (past.length) ctx += "\n\nFRÜHERE MEETINGS:\n" + past.slice(-5).map(m =>
          `[${new Date(m.date).toLocaleDateString("de-DE")}${m.title ? " – " + m.title : ""}]: ${m.summary || m.transcript.slice(0, 800)}`
        ).join("\n\n");
      } catch {}
      const res = await callClaude(SYS_CHAT, `${ctx}\n\nFRAGE: ${q}`, apiKey);
      setChat(p => [...p, { role: "assistant", text: res }]);
    } catch (e) { setChat(p => [...p, { role: "assistant", text: `Fehler: ${e.message}` }]); }
    setSending(false);
  };

  const handleDel = async (id) => {
    await deleteMeetingDB(id);
    setMeetings(p => p.filter(m => m.id !== id));
    if (selMeeting?.id === id) setView("archive");
  };

  const fmt = (s) => `${String(Math.floor(s/60)).padStart(2,"0")}:${String(s%60).padStart(2,"0")}`;
  const fmtD = (d) => new Date(d).toLocaleDateString("de-DE", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
  const hasSR = typeof window !== "undefined" && !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  const filtered = meetings.filter(m => { if (!search.trim()) return true; const s = search.toLowerCase(); return [m.transcript, m.title, m.summary].some(f => f?.toLowerCase().includes(s)); });

  return (
    <div style={S.root}>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Outfit:wght@300;400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap');
        @keyframes pulse{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.65;transform:scale(1.08)}}
        @keyframes slideUp{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:translateY(0)}}
        @keyframes glow{0%,100%{box-shadow:0 0 24px rgba(239,68,68,0.25)}50%{box-shadow:0 0 44px rgba(239,68,68,0.45)}}
        @keyframes spin{from{transform:rotate(0)}to{transform:rotate(360deg)}}
        *{box-sizing:border-box;margin:0;padding:0}
        input::placeholder{color:rgba(255,255,255,0.18)}
        ::-webkit-scrollbar{width:3px}::-webkit-scrollbar-thumb{background:rgba(255,255,255,0.05);border-radius:3px}
        input,select,button,textarea{font-family:inherit}
      `}</style>

      {/* HEADER */}
      <header style={S.hdr}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {(view !== "meeting") && <button style={S.iBtn} onClick={() => setView(view === "detail" ? "archive" : "meeting")}><BackSVG /></button>}
          <span style={S.hdrTitle}>{view === "detail" ? (selMeeting?.title || "Meeting") : view === "archive" ? "Archiv" : view === "settings" ? "Einstellungen" : "Meeting Mind"}</span>
          {speech.on && <span style={S.liveTag}><span style={S.liveD} />LIVE</span>}
          {analyzing && <span style={{ ...S.liveD, background: "#fbbf24", width: 7, height: 7, marginLeft: 2 }} />}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 2 }}>
          {view === "meeting" && (
            <>
              <span style={S.userBadge}>{username}</span>
              <button style={S.iBtn} onClick={() => setView("archive")}><ArchiveSVG /></button>
              <button style={S.iBtn} onClick={() => setView("settings")}><GearSVG /></button>
            </>
          )}
        </div>
      </header>

      {/* TABS */}
      {view === "meeting" && speech.on && (
        <nav style={S.tabs}>
          {["transcript","chat","insights"].map(t => (
            <button key={t} style={tab === t ? S.tabOn : S.tabOff} onClick={() => setTab(t)}>
              {t === "transcript" ? "Text" : t === "chat" ? "Chat" : "Hinweise"}
              {t === "insights" && insights.length > 0 && <span style={S.badge}>{insights.length}</span>}
              {t === "chat" && chat.length > 0 && <span style={S.badgeB}>{chat.length}</span>}
            </button>
          ))}
        </nav>
      )}

      {/* ═══ MEETING ═══ */}
      {view === "meeting" && (
        <>
          <main style={S.main}>
            {!hasSR && <div style={S.nil}>🚫<br/>Spracherkennung nicht unterstützt. Nutze Chrome oder Safari.</div>}
            {hasSR && !apiKey && <div style={S.nil}>🔑<br/>Bitte <button style={S.link} onClick={() => setView("settings")}>API-Key hinterlegen</button></div>}
            {hasSR && apiKey && !speech.on && !saving && <div style={S.nil}><div style={{ fontSize: 44, marginBottom: 12, opacity: 0.3 }}>🎙️</div><div style={{ fontSize: 16, fontWeight: 500, opacity: 0.25 }}>Bereit</div><div style={{ fontSize: 13, opacity: 0.13, marginTop: 4 }}>Angemeldet als {username}</div></div>}
            {saving && <div style={S.nil}><div style={{ animation: "spin 1s linear infinite", display: "inline-block", fontSize: 20 }}>⏳</div><br/><span style={{ opacity: 0.3, fontSize: 13 }}>Zusammenfassung wird erstellt...</span></div>}

            {speech.on && tab === "transcript" && (
              <div style={S.txArea}>{speech.text}{speech.interim && <span style={S.txGhost}>{speech.interim}</span>}<div ref={tRef} /></div>
            )}
            {speech.on && tab === "chat" && (
              <div style={S.chArea}>
                {chat.length === 0 && <div style={{ ...S.nil, padding: "36px 20px" }}><span style={{ opacity: 0.15, fontSize: 13 }}>Fragen zum Meeting oder zu vergangenen Gesprächen stellen</span></div>}
                {chat.map((m, i) => (
                  <div key={i} style={{ ...S.bub, background: m.role === "user" ? "rgba(96,165,250,0.07)" : "rgba(255,255,255,0.02)", border: `1px solid ${m.role === "user" ? "rgba(96,165,250,0.1)" : "rgba(255,255,255,0.03)"}`, borderRadius: m.role === "user" ? "16px 16px 4px 16px" : "16px 16px 16px 4px", marginLeft: m.role === "user" ? "auto" : 0, color: m.role === "user" ? "rgba(147,197,253,0.85)" : "rgba(255,255,255,0.55)", animation: "slideUp 0.2s ease" }}>
                    {m.role === "assistant" && <div style={S.bubLbl}>✦ Meeting Mind</div>}
                    <div style={{ whiteSpace: "pre-wrap" }}>{m.text}</div>
                  </div>
                ))}
                {sending && <div style={{ ...S.bub, opacity: 0.4, borderRadius: "16px 16px 16px 4px", background: "rgba(255,255,255,0.02)", border: "1px solid rgba(255,255,255,0.03)" }}><div style={S.bubLbl}>✦ Meeting Mind</div><em style={{ opacity: 0.4 }}>Denkt nach...</em></div>}
                <div ref={cRef} />
              </div>
            )}
            {speech.on && tab === "insights" && (
              <div style={S.insArea}>
                {insights.length === 0 && <div style={{ ...S.nil, padding: "36px 20px" }}><span style={{ opacity: 0.15, fontSize: 13 }}>Hinweise erscheinen automatisch (alle {intv}s)</span></div>}
                {insights.map((ins, i) => (
                  <div key={i} style={S.insCard}><div style={S.insText}>{ins.text}</div><div style={S.insTime}>{new Date(ins.ts).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</div></div>
                ))}
              </div>
            )}
          </main>

          <div style={S.bot}>
            {speech.on && tab === "transcript" && (
              <div style={S.spkRow}>
                <input style={S.spkIn} placeholder="Sprecher..." value={speakerLabel} onChange={e => setSpeakerLabel(e.target.value)} onKeyDown={e => e.key === "Enter" && addLabel()} />
                <button style={{ ...S.sm, opacity: speakerLabel ? 1 : 0.3 }} onClick={addLabel}>+ Label</button>
                <button style={S.sm} onClick={doAnalysis} disabled={analyzing}>{analyzing ? "..." : "⚡ Jetzt"}</button>
              </div>
            )}
            {speech.on && tab === "chat" && (
              <div style={S.chRow}>
                <input style={S.chIn} placeholder="Frage stellen..." value={chatIn} onChange={e => setChatIn(e.target.value)} onKeyDown={e => e.key === "Enter" && handleChat()} />
                <button style={{ ...S.sndBtn, opacity: sending || !chatIn.trim() ? 0.3 : 1 }} onClick={handleChat} disabled={sending || !chatIn.trim()}><SendSVG /></button>
              </div>
            )}
            <div style={S.recRow}>
              <span style={{ ...S.tmr, color: speech.on ? "#ef4444" : "transparent" }}>{fmt(time)}</span>
              <button style={S.rec(speech.on)} onClick={handleToggle} disabled={!hasSR || saving}>{speech.on ? <StopSVG /> : <MicSVG />}</button>
              <span style={S.tmr}>{speech.on ? <span style={{ color: "#60a5fa" }}><WaveAnim /></span> : <span style={{ color: "transparent" }}>00:00</span>}</span>
            </div>
          </div>
        </>
      )}

      {/* ═══ ARCHIVE ═══ */}
      {view === "archive" && (
        <main style={{ ...S.main, paddingBottom: 24 }}>
          <div style={S.srchWrap}><SearchSVG /><input style={S.srchIn} placeholder="Durchsuchen..." value={search} onChange={e => setSearch(e.target.value)} /></div>
          <div style={S.arcCnt}>{filtered.length} Meeting{filtered.length !== 1 ? "s" : ""}</div>
          {filtered.length === 0 && <div style={S.nil}>{search ? "Nichts gefunden." : "Noch keine Meetings."}</div>}
          {[...filtered].reverse().map(m => (
            <div key={m.id} style={S.mCard} onClick={() => { setSelMeeting(m); setView("detail"); }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
                <div>
                  <div style={S.mTitle}>{m.title || "Meeting"}</div>
                  <div style={S.mDate}>{fmtD(m.date)} · {fmt(m.duration)}</div>
                </div>
                <button style={{ ...S.iBtn, padding: 5 }} onClick={e => { e.stopPropagation(); handleDel(m.id); }}><TrashSVG /></button>
              </div>
              <div style={S.mPrev}>{m.summary || m.transcript?.slice(0, 140) + "..."}</div>
              <div style={S.mTags}>
                {m.decisions && m.decisions !== "Keine" && <span style={S.mTag("g")}>✅ Entscheidungen</span>}
                {m.openPoints && m.openPoints !== "Keine" && <span style={S.mTag("y")}>❓ Offen</span>}
              </div>
            </div>
          ))}
        </main>
      )}

      {/* ═══ DETAIL ═══ */}
      {view === "detail" && selMeeting && (
        <main style={{ ...S.main, paddingBottom: 24 }}>
          <div style={S.dtHead}>
            <div style={S.dtTitle}>{selMeeting.title || "Meeting"}</div>
            <div style={S.mDate}>{fmtD(selMeeting.date)} · {fmt(selMeeting.duration)}</div>
            {selMeeting.participants && selMeeting.participants !== "Nicht erkannt" && <div style={{ ...S.mDate, marginTop: 2 }}>👥 {selMeeting.participants}</div>}
          </div>
          {selMeeting.summary && <Sec label="Zusammenfassung" text={selMeeting.summary} />}
          {selMeeting.decisions && selMeeting.decisions !== "Keine" && <Sec label="✅ Entscheidungen" text={selMeeting.decisions} />}
          {selMeeting.openPoints && selMeeting.openPoints !== "Keine" && <Sec label="❓ Offene Punkte" text={selMeeting.openPoints} />}
          {selMeeting.insights?.length > 0 && (
            <div style={S.dtSec}><div style={S.dtLbl}>💡 Hinweise</div>{selMeeting.insights.map((ins, i) => <div key={i} style={S.dtIns}>{ins}</div>)}</div>
          )}
          <div style={S.dtSec}><div style={S.dtLbl}>Transkript</div><div style={{ ...S.dtTxt, whiteSpace: "pre-wrap", fontSize: 13, opacity: 0.4, lineHeight: 1.85 }}>{selMeeting.transcript}</div></div>
        </main>
      )}

      {/* ═══ SETTINGS ═══ */}
      {view === "settings" && (
        <main style={{ ...S.main, padding: 20, paddingBottom: 40 }}>
          {/* User info */}
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 16px", background: "rgba(96,165,250,0.04)", border: "1px solid rgba(96,165,250,0.08)", borderRadius: 13, marginBottom: 24 }}>
            <div>
              <div style={{ fontSize: 13, color: "rgba(255,255,255,0.3)" }}>Angemeldet als</div>
              <div style={{ fontSize: 16, fontWeight: 600, color: "rgba(255,255,255,0.8)", marginTop: 2 }}>{username}</div>
            </div>
            <button style={S.logoutBtn} onClick={onLogout}>
              <LogoutSVG /> Abmelden
            </button>
          </div>

          <SetField label="API-Key">
            <div style={{ position: "relative" }}>
              <input type={keyVis ? "text" : "password"} style={S.sIn} value={apiKey} onChange={e => { setApiKey(e.target.value); try { localStorage.setItem("mm2_key", e.target.value); } catch {} }} placeholder="sk-ant-..." />
              <button style={S.eye} onClick={() => setKeyVis(!keyVis)}>{keyVis ? "🙈" : "👁️"}</button>
            </div>
          </SetField>
          <SetField label="Sprache">
            <select style={S.sSel} value={lang} onChange={e => { setLang(e.target.value); try { localStorage.setItem("mm2_lang", e.target.value); } catch {} }}>
              <option value="de-DE">🇩🇪 Deutsch</option><option value="en-US">🇺🇸 English (US)</option><option value="en-GB">🇬🇧 English (UK)</option><option value="fr-FR">🇫🇷 Français</option><option value="es-ES">🇪🇸 Español</option>
            </select>
          </SetField>
          <SetField label="Analyse-Intervall">
            <select style={S.sSel} value={intv} onChange={e => { setIntv(parseInt(e.target.value)); try { localStorage.setItem("mm2_int", e.target.value); } catch {} }}>
              <option value={30}>Alle 30 Sekunden</option><option value={60}>Alle 60 Sekunden</option><option value={120}>Alle 2 Minuten</option><option value={0}>Nur manuell</option>
            </select>
          </SetField>
          <SetField label="Daten">
            <button style={S.dng} onClick={async () => { if (confirm("Alle Meetings unwiderruflich löschen?")) { const a = await getAllMeetings(); for (const m of a) await deleteMeetingDB(m.id); setMeetings([]); } }}>Alle Meetings löschen</button>
          </SetField>
          <div style={S.info("b")}>🔒 <strong>Datenschutz:</strong> Transkription lokal. KI-Analyse sendet Text an Anthropic API. Alle Daten im Browser.</div>
          <div style={S.info("r")}>⚖️ <strong>§201 StGB:</strong> Aufnahmen ohne Einwilligung aller Beteiligten sind strafbar.</div>
        </main>
      )}
    </div>
  );
}

function Sec({ label, text }) {
  return <div style={S.dtSec}><div style={S.dtLbl}>{label}</div><div style={S.dtTxt}>{text}</div></div>;
}
function SetField({ label, children }) {
  return <div style={{ marginBottom: 20 }}><label style={S.sLbl}>{label}</label>{children}</div>;
}

// ─── Styles ─────────────────────────────────────────────────────────
const S = {
  root: { fontFamily: "'Outfit',system-ui,sans-serif", background: "#060710", color: "#dfe1e8", minHeight: "100vh", maxWidth: 480, margin: "0 auto", display: "flex", flexDirection: "column" },
  hdr: { padding: "13px 14px 11px", display: "flex", alignItems: "center", justifyContent: "space-between", borderBottom: "1px solid rgba(255,255,255,0.035)", background: "rgba(6,7,16,0.9)", backdropFilter: "blur(28px)", position: "sticky", top: 0, zIndex: 30 },
  hdrTitle: { fontSize: 16, fontWeight: 600, letterSpacing: "-0.01em", color: "rgba(255,255,255,0.82)" },
  iBtn: { background: "none", border: "none", color: "rgba(255,255,255,0.3)", padding: 7, cursor: "pointer", borderRadius: 9, display: "flex", alignItems: "center" },
  liveTag: { display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 9px 2px 7px", borderRadius: 20, background: "rgba(239,68,68,0.1)", border: "1px solid rgba(239,68,68,0.18)", fontSize: 10, fontWeight: 700, color: "#ef4444", letterSpacing: "0.1em" },
  liveD: { width: 6, height: 6, borderRadius: "50%", background: "#ef4444", animation: "pulse 1.5s ease infinite", display: "inline-block" },
  userBadge: { fontSize: 11, fontWeight: 500, color: "rgba(96,165,250,0.7)", padding: "3px 8px", borderRadius: 8, background: "rgba(96,165,250,0.08)", border: "1px solid rgba(96,165,250,0.1)", marginRight: 4 },
  logoutBtn: { display: "flex", alignItems: "center", gap: 6, background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.1)", borderRadius: 10, padding: "8px 14px", color: "#f87171", fontSize: 13, fontWeight: 500, cursor: "pointer", fontFamily: "inherit" },
  tabs: { display: "flex", borderBottom: "1px solid rgba(255,255,255,0.035)", background: "rgba(6,7,16,0.92)", position: "sticky", top: 49, zIndex: 25 },
  tabOn: { flex: 1, padding: "9px 0", background: "none", border: "none", borderBottom: "2px solid #60a5fa", color: "#60a5fa", fontSize: 12.5, fontWeight: 600, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 },
  tabOff: { flex: 1, padding: "9px 0", background: "none", border: "none", borderBottom: "2px solid transparent", color: "rgba(255,255,255,0.25)", fontSize: 12.5, fontWeight: 500, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", gap: 5 },
  badge: { padding: "1px 6px", borderRadius: 8, fontSize: 10, fontWeight: 600, background: "rgba(251,191,36,0.15)", color: "#fbbf24" },
  badgeB: { padding: "1px 6px", borderRadius: 8, fontSize: 10, fontWeight: 600, background: "rgba(96,165,250,0.12)", color: "#60a5fa" },
  main: { flex: 1, overflowY: "auto", paddingBottom: 185 },
  nil: { textAlign: "center", padding: "70px 28px", color: "rgba(255,255,255,0.18)", fontSize: 14, lineHeight: 1.8 },
  link: { background: "none", border: "none", color: "#60a5fa", fontSize: 14, cursor: "pointer", textDecoration: "underline", fontFamily: "inherit" },
  txArea: { padding: "14px 18px", fontSize: 14.5, lineHeight: 1.9, color: "rgba(255,255,255,0.6)", whiteSpace: "pre-wrap" },
  txGhost: { color: "rgba(255,255,255,0.15)", fontStyle: "italic" },
  chArea: { padding: "10px 14px" },
  bub: { padding: "10px 14px", marginBottom: 8, fontSize: 13.5, lineHeight: 1.65, maxWidth: "88%" },
  bubLbl: { fontSize: 10.5, fontWeight: 600, color: "rgba(167,139,250,0.6)", marginBottom: 5, letterSpacing: "0.02em" },
  insArea: { padding: "10px 14px" },
  insCard: { background: "rgba(251,191,36,0.04)", border: "1px solid rgba(251,191,36,0.08)", borderRadius: 13, padding: "11px 13px", marginBottom: 7, animation: "slideUp 0.25s ease" },
  insText: { fontSize: 13, lineHeight: 1.6, color: "rgba(251,191,36,0.8)" },
  insTime: { fontSize: 10.5, color: "rgba(251,191,36,0.25)", marginTop: 5, fontFamily: "'JetBrains Mono',monospace" },
  bot: { position: "fixed", bottom: 0, left: "50%", transform: "translateX(-50%)", width: "100%", maxWidth: 480, background: "linear-gradient(to top, #060710 72%, transparent)", padding: "14px 14px 26px", zIndex: 20, display: "flex", flexDirection: "column", gap: 8 },
  spkRow: { display: "flex", gap: 5, alignItems: "center" },
  spkIn: { flex: 1, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)", borderRadius: 9, padding: "7px 11px", color: "#dfe1e8", fontSize: 12.5, outline: "none", fontFamily: "inherit" },
  sm: { background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 9, padding: "6px 10px", color: "rgba(255,255,255,0.4)", fontSize: 11.5, fontWeight: 500, cursor: "pointer", whiteSpace: "nowrap", fontFamily: "inherit" },
  chRow: { display: "flex", gap: 7, alignItems: "center" },
  chIn: { flex: 1, background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.06)", borderRadius: 13, padding: "11px 15px", color: "#dfe1e8", fontSize: 13.5, outline: "none", fontFamily: "inherit" },
  sndBtn: { background: "rgba(96,165,250,0.08)", border: "1px solid rgba(96,165,250,0.15)", borderRadius: 13, padding: "9px 11px", color: "#60a5fa", cursor: "pointer", display: "flex", alignItems: "center" },
  recRow: { display: "flex", alignItems: "center", justifyContent: "center", gap: 18 },
  tmr: { fontSize: 12.5, fontWeight: 500, fontVariantNumeric: "tabular-nums", minWidth: 48, textAlign: "center", fontFamily: "'JetBrains Mono',monospace", color: "rgba(255,255,255,0.2)" },
  rec: (on) => ({ width: 60, height: 60, borderRadius: "50%", border: "none", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", color: "#fff", background: on ? "linear-gradient(135deg,#ef4444,#b91c1c)" : "linear-gradient(135deg,#3b82f6,#6366f1)", boxShadow: on ? "0 0 30px rgba(239,68,68,0.3)" : "0 4px 20px rgba(59,130,246,0.2)", transition: "all 0.3s", animation: on ? "glow 2s ease infinite" : "none" }),
  srchWrap: { display: "flex", alignItems: "center", gap: 9, padding: "11px 14px", margin: "8px 14px 0", background: "rgba(255,255,255,0.025)", borderRadius: 13, border: "1px solid rgba(255,255,255,0.03)", color: "rgba(255,255,255,0.2)" },
  srchIn: { flex: 1, background: "none", border: "none", color: "#dfe1e8", fontSize: 13.5, outline: "none", fontFamily: "inherit" },
  arcCnt: { padding: "10px 18px 2px", fontSize: 11.5, color: "rgba(255,255,255,0.15)", fontWeight: 500, letterSpacing: "0.05em", textTransform: "uppercase" },
  mCard: { padding: "13px 18px", borderBottom: "1px solid rgba(255,255,255,0.025)", cursor: "pointer" },
  mTitle: { fontSize: 14.5, fontWeight: 600, color: "rgba(255,255,255,0.75)" },
  mDate: { fontSize: 11.5, color: "rgba(255,255,255,0.2)" },
  mPrev: { fontSize: 12.5, color: "rgba(255,255,255,0.3)", lineHeight: 1.6, marginTop: 5, display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden" },
  mTags: { display: "flex", gap: 5, marginTop: 7, flexWrap: "wrap" },
  mTag: (c) => ({ padding: "2px 7px", borderRadius: 7, fontSize: 10.5, fontWeight: 500, background: c === "g" ? "rgba(34,197,94,0.06)" : "rgba(251,191,36,0.06)", color: c === "g" ? "rgba(34,197,94,0.6)" : "rgba(251,191,36,0.6)", border: `1px solid ${c === "g" ? "rgba(34,197,94,0.1)" : "rgba(251,191,36,0.1)"}` }),
  dtHead: { padding: "18px 18px 14px", borderBottom: "1px solid rgba(255,255,255,0.03)" },
  dtTitle: { fontSize: 19, fontWeight: 700, color: "rgba(255,255,255,0.88)", marginBottom: 3 },
  dtSec: { padding: "14px 18px", borderBottom: "1px solid rgba(255,255,255,0.025)" },
  dtLbl: { fontSize: 11.5, fontWeight: 600, color: "rgba(255,255,255,0.3)", letterSpacing: "0.04em", textTransform: "uppercase", marginBottom: 7 },
  dtTxt: { fontSize: 13.5, lineHeight: 1.7, color: "rgba(255,255,255,0.55)" },
  dtIns: { fontSize: 12.5, lineHeight: 1.6, color: "rgba(251,191,36,0.65)", padding: "5px 0", borderBottom: "1px solid rgba(255,255,255,0.015)" },
  sLbl: { display: "block", fontSize: 11.5, fontWeight: 600, color: "rgba(255,255,255,0.3)", letterSpacing: "0.05em", textTransform: "uppercase", marginBottom: 7 },
  sIn: { width: "100%", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)", borderRadius: 11, padding: "11px 14px", paddingRight: 44, color: "#dfe1e8", fontSize: 13.5, outline: "none", fontFamily: "inherit", boxSizing: "border-box" },
  sSel: { width: "100%", background: "rgba(255,255,255,0.03)", border: "1px solid rgba(255,255,255,0.05)", borderRadius: 11, padding: "11px 14px", color: "#dfe1e8", fontSize: 13.5, outline: "none", fontFamily: "inherit", boxSizing: "border-box", appearance: "none" },
  eye: { position: "absolute", right: 10, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", fontSize: 15, cursor: "pointer", padding: 3 },
  dng: { background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.1)", borderRadius: 11, padding: "11px 14px", color: "#ef4444", fontSize: 13.5, fontWeight: 500, cursor: "pointer", width: "100%", fontFamily: "inherit" },
  info: (c) => ({ marginTop: 14, padding: "12px 14px", borderRadius: 12, fontSize: 12.5, lineHeight: 1.7, color: c === "b" ? "rgba(96,165,250,0.6)" : "rgba(239,68,68,0.6)", background: c === "b" ? "rgba(96,165,250,0.03)" : "rgba(239,68,68,0.03)", border: `1px solid ${c === "b" ? "rgba(96,165,250,0.06)" : "rgba(239,68,68,0.06)"}` }),
};
