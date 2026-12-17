import { useState, useEffect, useRef, useCallback, Fragment } from "react";
import Head from "next/head";
import { useUser } from "../lib/UserContext";
import MagenMedicalSummary from "../components/MagenMedicalSummary";
import WhatsAppButton from "../components/WhatsAppButton";
import PortalAgent from "../components/PortalAgent";
import FeedbackWidget, { shouldShowFeedback } from "../components/FeedbackWidget";
import AccessibilityWidget from "../components/AccessibilityWidget";
import TaskQueue from "../components/TaskQueue";
import dynamic from "next/dynamic";
const BrowserAgentView = dynamic(() => import("../components/BrowserAgentView"), { ssr: false });
const AgentChoiceModal = dynamic(() => import("../components/AgentChoiceModal"), { ssr: false });
const WalkthroughTour = dynamic(() => import("../components/WalkthroughTour"), { ssr: false });

// ─── Utilities ────────────────────────────────────────────

function formatDate(str) {
  if (!str) return "";
  const d = new Date(str + "T00:00:00");
  return d.toLocaleDateString("he-IL", { weekday: "short", day: "numeric", month: "long" });
}

function daysUntil(str) {
  const now = new Date(); now.setHours(0,0,0,0);
  const d   = new Date(str + "T00:00:00");
  const diff = Math.round((d - now) / 86400000);
  if (diff < 0) return null;
  if (diff === 0) return "היום!";
  if (diff === 1) return "מחר";
  if (diff <= 7)  return `בעוד ${diff} ימים`;
  return null;
}

const URGENCY = {
  high:   { label: "חשוב לממש", color: "var(--accent-primary)", bg: "var(--accent-soft)" },
  medium: { label: "שווה לבדוק", color: "var(--status-warning)", bg: "color-mix(in srgb, var(--status-warning) 14%, transparent)" },
  low:    { label: "לתשומת לב",  color: "var(--status-success)", bg: "color-mix(in srgb, var(--status-success) 10%, transparent)"  },
};

const RCATS = ["הכל","כספי","בריאות","משפטי","לימודים","תעסוקה","מיסים","פנאי"];
const CITIES = ["הכל","תל אביב","ירושלים","חיפה","באר שבע","כלל הארץ"];
const ECATS  = ["הכל","תרבות","אמנות ויצירה","טיולים ופנאי","העצמה אישית","ספורט","לימודים"];
const ORGANIZERS = [
  "הכל",
  "בית הלוחם תל אביב",
  "בית הלוחם ירושלים",
  "בית הלוחם חיפה",
  "בית הלוחם באר שבע",
  "ארגון נכי צה\"ל",
  "אגף השיקום",
  "עמותה",
];

const INTEREST_OPTIONS = ["תרבות","ספורט","אמנות","טיולים","העצמה","לימודים","מוזיקה","יצירה"];
const PROFILE_CITIES = ["תל אביב","ירושלים","חיפה","באר שבע","אחר"];
const CLAIM_STAGES = ["טרם הגשתי תביעה","הגשתי תביעה — ממתין","הכרה עקרונית (03)","ממתין לוועדה רפואית","בערעור"];

// ─── Bookmarklet generator — fills textarea on shikum portal ──

function generateBookmarklet(text) {
  const code = `(function(){try{if(!location.hostname.includes('myshikum.mod.gov.il')){alert('\\u05D9\\u05E9 \\u05DC\\u05E4\\u05EA\\u05D5\\u05D7 \\u05D0\\u05EA \\u05D0\\u05EA\\u05E8 \\u05D0\\u05D2\\u05E3 \\u05D4\\u05E9\\u05D9\\u05E7\\u05D5\\u05DD \\u05E7\\u05D5\\u05D3\\u05DD');return;}var t=document.querySelectorAll('textarea');if(t.length>0){t[0].value=${JSON.stringify(text)};t[0].dispatchEvent(new Event('input',{bubbles:true}));t[0].dispatchEvent(new Event('change',{bubbles:true}));alert('\\u05D4\\u05D8\\u05D5\\u05E4\\u05E1 \\u05DE\\u05D5\\u05DC\\u05D0! \\u05D1\\u05D3\\u05D5\\u05E7 \\u05E9\\u05D4\\u05DB\\u05DC \\u05E0\\u05DB\\u05D5\\u05DF \\u05D5\\u05DC\\u05D7\\u05E5 \\u05E9\\u05DC\\u05D7.');}else{alert('\\u05DC\\u05D0 \\u05DE\\u05E6\\u05D0\\u05EA\\u05D9 \\u05E9\\u05D3\\u05D4 \\u05D8\\u05E7\\u05E1\\u05D8. \\u05D5\\u05D3\\u05D0 \\u05E9\\u05D0\\u05EA\\u05D4 \\u05D1\\u05D3\\u05E3 \\u05D4\\u05E0\\u05DB\\u05D5\\u05DF.')}}catch(e){alert('\\u05E9\\u05D2\\u05D9\\u05D0\\u05D4: '+e.message)}})()`;
  return 'javascript:' + encodeURIComponent(code);
}

// ─── ChatBubbleContent — renders message with copyable נוסח + bookmarklet blocks ──

function ChatBubbleContent({ text }) {
  const [copiedIdx, setCopiedIdx] = useState(null);
  const [showInstructions, setShowInstructions] = useState(false);
  if (!text || typeof text !== "string") return text || null;

  // Strip bookmarklet blocks first, collect them
  const bookmarkletBlocks = [];
  const textWithoutBookmarklets = text.replace(/---bookmarklet---([\s\S]*?)---סוף bookmarklet---/g, (_, json) => {
    try {
      const parsed = JSON.parse(json.trim());
      bookmarkletBlocks.push(parsed);
    } catch {}
    return '';
  });

  // Split on ---נוסח--- ... ---סוף נוסח---
  const parts = textWithoutBookmarklets.split(/(---נוסח---[\s\S]*?---סוף נוסח---)/g);
  const hasBlocks = parts.length > 1 || bookmarkletBlocks.length > 0;
  if (!hasBlocks) return text;

  // Track which bookmarklet to show after each nusach
  let bookmarkletIdx = 0;

  return parts.map((part, i) => {
    const match = part.match(/---נוסח---([\s\S]*?)---סוף נוסח---/);
    if (!match) {
      const trimmed = part.trim();
      return trimmed ? <span key={i}>{part}</span> : null;
    }
    const nusach = match[1].trim();
    const bm = bookmarkletBlocks[bookmarkletIdx] || null;
    bookmarkletIdx++;
    const bookmarkletUrl = bm ? generateBookmarklet(bm.text || nusach) : null;
    return (
      <Fragment key={i}>
        <div className="nusach-block">
          <div className="nusach-text">{nusach}</div>
          <button
            className={`nusach-copy ${copiedIdx === i ? "copied" : ""}`}
            onClick={() => {
              navigator.clipboard.writeText(nusach);
              setCopiedIdx(i);
              setTimeout(() => setCopiedIdx(null), 2000);
            }}
          >
            {copiedIdx === i ? "\u2713 הועתק" : "העתק נוסח"}
          </button>
        </div>
        {bm && bookmarkletUrl && (
          <div className="bookmarklet-block">
            <div className="bookmarklet-header">מילוי אוטומטי</div>
            <p className="bookmarklet-desc">גרור את הכפתור לסרגל הסימניות, או לחץ עליו כשאתה בדף הנכון:</p>
            <a href={bookmarkletUrl} className="bookmarklet-btn"
               onClick={e => { e.preventDefault(); setShowInstructions(true); }}>
              מלא טופס — {bm.label}
            </a>
            {showInstructions && (
              <div className="bookmarklet-steps">
                <strong>שלבים:</strong>
                <ol>
                  <li>היכנס ל-<a href="https://myshikum.mod.gov.il" target="_blank" rel="noopener noreferrer">myshikum.mod.gov.il</a> והתחבר</li>
                  <li>נווט: {bm.portalPath}</li>
                  <li>גרור את הכפתור הכתום לסרגל הסימניות</li>
                  <li>לחץ על הסימנייה — הטופס יתמלא!</li>
                  <li>בדוק שהכל נכון ← לחץ &quot;שלח&quot;</li>
                </ol>
              </div>
            )}
          </div>
        )}
      </Fragment>
    );
  });
}

// ─── RightCard ─────────────────────────────────────────────

function RightCard({ r, open, onToggle }) {
  const u = URGENCY[r.urgency];
  const { user, userRights, updateRightStatus } = useUser();

  const rightStatus = userRights[r.id] || "not_started";

  function handleStatus(e, status) {
    e.stopPropagation();
    updateRightStatus(r.id, status);
  }

  return (
    <div className={`card ${open?"open":""}`} data-cat={r.category} onClick={onToggle} role="button" tabIndex={0} aria-expanded={open} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onToggle(); } }}>
      <div className="card-row">
        <span className="badge cat-badge" data-cat={r.category}>{r.category}</span>
        <span className="badge urg-badge" style={{ color: u.color, background: u.bg }}>{u.label}</span>
      </div>
      <h3 className="card-h">{r.title}</h3>
      <p className="card-sub">{r.summary}</p>
      {open && (
        <div className="card-body">
          <p>{r.details}</p>
          {r.tip && <div className="tip-box">{r.tip}</div>}
          {r.link && <a href={r.link} target="_blank" rel="noopener noreferrer" className="ext-link" onClick={e=>e.stopPropagation()}>למידע נוסף ←</a>}
          {user && (
            <div className="right-status" onClick={e => e.stopPropagation()}>
              <span className="right-status-label">מצב מימוש:</span>
              <button className={`status-btn ${rightStatus==="not_started"?"active":""}`} onClick={e => handleStatus(e,"not_started")}>לא התחלתי</button>
              <button className={`status-btn in-prog ${rightStatus==="in_progress"?"active":""}`} onClick={e => handleStatus(e,"in_progress")}>בתהליך</button>
              <button className={`status-btn done ${rightStatus==="completed"?"active":""}`} onClick={e => handleStatus(e,"completed")}>מומשה ✓</button>
            </div>
          )}
        </div>
      )}
      <span className="chev" aria-hidden="true"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>
    </div>
  );
}

// ─── EventCard ─────────────────────────────────────────────

const ORG_COLORS = {
  "בית הלוחם תל אביב":    { color: "var(--cat-blue)", bg: "color-mix(in srgb, var(--cat-blue) 12%, transparent)" },
  "בית הלוחם ירושלים":    { color: "var(--cat-purple)", bg: "color-mix(in srgb, var(--cat-purple) 12%, transparent)" },
  "בית הלוחם חיפה":       { color: "var(--status-success-light)", bg: "color-mix(in srgb, var(--status-success-light) 12%, transparent)"  },
  "בית הלוחם באר שבע":    { color: "var(--cat-orange)", bg: "color-mix(in srgb, var(--cat-orange) 12%, transparent)"  },
  "ארגון נכי צה\"ל":       { color: "var(--cat-pink)", bg: "color-mix(in srgb, var(--cat-pink) 12%, transparent)" },
  "אגף השיקום":            { color: "var(--status-urgent)", bg: "color-mix(in srgb, var(--status-urgent) 12%, transparent)"   },
  "עמותה":                 { color: "var(--text-muted)", bg: "color-mix(in srgb, var(--text-muted) 10%, transparent)"  },
};

function OrgBadge({ organizer }) {
  const s = ORG_COLORS[organizer] || { color: "var(--text-muted)", bg: "color-mix(in srgb, var(--text-muted) 10%, transparent)" };
  return <span className="badge org-badge" style={{ color: s.color, background: s.bg }}>{organizer}</span>;
}

function EventCard({ ev }) {
  const soon = daysUntil(ev.date);
  return (
    <div className="ev-card">
      <div className="ev-top">
        <OrgBadge organizer={ev.organizer || "אחר"} />
        <span className="badge cat-badge" data-cat={ev.category}>{ev.category}</span>
        {ev.free && <span className="badge free-badge">חינם</span>}
        {soon && <span className="badge soon-badge">{soon}</span>}
      </div>
      <h3 className="ev-h">{ev.title}</h3>
      <div className="ev-meta">
        <span>{formatDate(ev.date)}{ev.time ? ` \u00B7 ${ev.time}` : ""}</span>
        <span>{ev.location}</span>
      </div>
      <p className="ev-desc">{ev.description}</p>
      <div className="ev-foot">
        {ev.registration && <span className="ev-reg">{ev.registration}</span>}
        {ev.link && !/^https?:\/\/[^/]+\/?$/.test(ev.link) && <a href={ev.link} target="_blank" rel="noopener noreferrer" className="ext-link">פרטים ←</a>}
      </div>
    </div>
  );
}

// ─── Sidebar icons ────────────────────────────────────────

const ICON_PHONE = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg>';
const ICON_HEART = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 12.572l-7.5 7.428l-7.5-7.428a5 5 0 1 1 7.5-6.566a5 5 0 1 1 7.5 6.572z"/></svg>';
const ICON_MAIL  = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>';
const ICON_WA    = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>';

function GoogleG() {
  return (
    <svg className="google-g" width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.8 6C12.3 13.6 17.7 9.5 24 9.5z"/>
      <path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8C43.8 38 46.5 31.8 46.5 24.5z"/>
      <path fill="#FBBC05" d="M10.4 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A24 24 0 0 0 0 24c0 3.9.9 7.5 2.6 10.7l7.8-6z"/>
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.5-5.8c-2.1 1.4-4.9 2.3-8.4 2.3-6.3 0-11.7-4.1-13.6-9.9l-7.8 6C6.5 42.6 14.6 48 24 48z"/>
    </svg>
  );
}

// ─── AuthButton — labeled Google sign-in with clear states ──

function AuthButton({ hint = true }) {
  const { signInWithGoogle, signingIn, authError } = useUser();
  return (
    <div className="auth-box">
      <button type="button" className={`auth-google-btn ${signingIn ? "busy" : ""}`} onClick={signInWithGoogle} disabled={signingIn} data-tooltip="התחבר עם Google" aria-busy={signingIn}>
        {signingIn ? <span className="auth-spinner" aria-hidden="true"/> : <GoogleG/>}
        <span className="auth-google-lbl">{signingIn ? "מתחבר…" : "התחבר עם Google"}</span>
      </button>
      {hint && !authError && <p className="auth-hint">שומר התקדמות, התיק שלי ותקציר רפואי. בלי חשבון — הכל עדיין פתוח.</p>}
      {authError && <p className="auth-inline-error" role="status">ההתחברות נכשלה — ראה הודעה למטה.</p>}
    </div>
  );
}

// ─── AuthToast — global feedback when sign-in fails ────────

function AuthToast() {
  const { authError, clearAuthError, signInWithGoogle } = useUser();
  if (!authError) return null;
  return (
    <div className="auth-toast" role="alert" dir="rtl">
      <div className="auth-toast-icon" aria-hidden="true">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>
      </div>
      <div className="auth-toast-body">
        <strong>לא הצלחנו להתחבר</strong>
        <p>{authError}</p>
        <div className="auth-toast-actions">
          <button type="button" className="auth-toast-retry" onClick={() => { clearAuthError(); signInWithGoogle(); }}>נסה שוב</button>
          <button type="button" className="auth-toast-guest" onClick={clearAuthError}>המשך כאורח</button>
          <a className="auth-toast-help" href="tel:*6500">צריך עזרה? מוקד *6500</a>
        </div>
      </div>
      <button type="button" className="auth-toast-close" onClick={clearAuthError} aria-label="סגור">✕</button>
    </div>
  );
}

// ─── SidebarProfile ───────────────────────────────────────

function SidebarProfile({ rights, onShowUnstarted, mini, onFeedback, onTerms, onUpgrade }) {
  const { user, profile, userRights, loading, signInWithGoogle, signOut, toggleProfilePanel } = useUser();
  const [popupOpen, setPopupOpen] = useState(false);
  const popupRef = useRef(null);

  const totalRights = rights.length;
  const completedRights = Object.values(userRights).filter(s => s === "completed").length;
  const notStarted = totalRights - Object.keys(userRights).length;
  const progressPct = totalRights > 0 ? Math.round((completedRights / totalRights) * 100) : 0;

  // Close popup on outside click
  useEffect(() => {
    if (!popupOpen) return;
    function handleClick(e) {
      if (popupRef.current && !popupRef.current.contains(e.target)) setPopupOpen(false);
    }
    document.addEventListener("mousedown", handleClick);
    return () => document.removeEventListener("mousedown", handleClick);
  }, [popupOpen]);

  const inProgressCount = Object.values(userRights).filter(s => s === "in_progress").length;

  // ── Mini mode (desktop sidebar) ──
  if (mini) {
    if (!user) return <AuthButton />;

    const displayName = profile?.name || user.user_metadata?.full_name || user.email?.split("@")[0] || "משתמש";
    const avatar = profile?.avatar_url || user.user_metadata?.avatar_url;

    return (
      <div className="sb-avatar-wrap" ref={popupRef}>
        <button type="button" className="sb-user-btn" onClick={() => setPopupOpen(!popupOpen)} aria-expanded={popupOpen} aria-haspopup="dialog" data-tooltip={displayName}>
          <span className="sb-mini-avatar">{avatar ? <img src={avatar} alt="" /> : <span>{displayName[0]}</span>}</span>
          <span className="sb-user-meta">
            <span className="sb-user-name">{displayName}</span>
            <span className="sb-user-sub">{completedRights}/{totalRights} זכויות מומשו</span>
          </span>
          <svg className="sb-user-chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><polyline points="18 15 12 9 6 15"/></svg>
        </button>
        {popupOpen && (
          <div className="sb-popup" role="dialog" aria-label="הפרופיל שלי">
            <div className="sb-popup-header">
              <div className="profile-avatar">
                {avatar ? <img src={avatar} alt="" /> : <span>{displayName[0]}</span>}
              </div>
              <div>
                <div className="profile-name">{displayName}</div>
                {profile?.city && <div className="sb-popup-detail">{profile.city}</div>}
              </div>
            </div>

            {profile?.claim_status === "before_recognition" && profile?.claim_stage && (
              <div className="sb-popup-status">{profile.claim_stage}</div>
            )}
            {profile?.claim_status === "after_recognition" && profile?.disability_percent != null && (
              <div className="sb-popup-status">אחוזי נכות: {profile.disability_percent}%</div>
            )}

            <div className="sb-popup-stats">
              <div className="sb-popup-stat">
                <span className="sb-popup-stat-num done">{completedRights}</span>
                <span className="sb-popup-stat-label">מומשו</span>
              </div>
              <div className="sb-popup-stat">
                <span className="sb-popup-stat-num prog">{inProgressCount}</span>
                <span className="sb-popup-stat-label">בתהליך</span>
              </div>
              <div className="sb-popup-stat">
                <span className="sb-popup-stat-num">{notStarted}</span>
                <span className="sb-popup-stat-label">טרם נבדקו</span>
              </div>
            </div>

            <div className="progress-section">
              <div className="progress-label">זכויות שבדקת: {completedRights}/{totalRights}</div>
              <div className="progress-bar"><div className="progress-fill" style={{ width: `${progressPct}%` }}/></div>
            </div>
            {notStarted > 0 && <button className="nudge nudge-btn" onClick={() => { setPopupOpen(false); onShowUnstarted(); }}>יש זכויות שאולי מתאימות לך ←</button>}

            <div className="sb-popup-links">
              <button className="sb-popup-link" onClick={toggleProfilePanel}>
                <span className="sb-popup-link-icon">⚙</span>הגדרות פרופיל
              </button>
              <a href="https://shikum.mod.gov.il" target="_blank" rel="noopener noreferrer" className="sb-popup-link">
                <span className="sb-popup-link-icon">🏛</span>האזור האישי שלי
              </a>
              <button className="sb-popup-link sb-agent-btn" onClick={() => { setPopupOpen(false); if (typeof window !== "undefined") window.dispatchEvent(new Event("open-browser-agent")); }}>
                <span className="sb-popup-link-icon">📋</span>סוכן — הגשת פנייה
              </button>
            </div>

            <div className="sb-popup-footer">
              <a href="/pricing" className="sb-popup-link sb-upgrade-btn">מסלולים ומחירים</a>
              <div className="sb-popup-footer-row">
                <button className="sb-popup-link sb-terms-link" onClick={() => { setPopupOpen(false); onTerms(); }}>תנאי שימוש</button>
                <span className="sb-popup-sep">·</span>
                <button className="signout-link" onClick={signOut}>התנתק</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );
  }

  // ── Full mode (mobile menu) ──
  if (!user) {
    return (
      <div className="sb-profile-zone">
        <AuthButton />
      </div>
    );
  }

  const displayName = profile?.name || user.user_metadata?.full_name || user.email?.split("@")[0] || "משתמש";
  const avatar = profile?.avatar_url || user.user_metadata?.avatar_url;

  return (
    <div className="sb-profile-zone">
      <div className="profile-header">
        <div className="profile-avatar">
          {avatar ? <img src={avatar} alt="" /> : <span>{displayName[0]}</span>}
        </div>
        <div className="profile-name">{displayName}</div>
        <button className="profile-settings-btn" onClick={toggleProfilePanel} title="הגדרות">{"\u2699"}</button>
      </div>
      <div className="progress-section">
        <div className="progress-label">זכויות שבדקת: {completedRights}/{totalRights}</div>
        <div className="progress-bar"><div className="progress-fill" style={{ width: `${progressPct}%` }}/></div>
      </div>
      {notStarted > 0 && <button className="nudge nudge-btn" onClick={onShowUnstarted}>יש זכויות שאולי מתאימות לך →</button>}
      <button className="signout-link" onClick={signOut}>התנתק</button>
    </div>
  );
}

// ─── ProfileSettingsPanel ─────────────────────────────────

function ProfileSettingsPanel() {
  const { profile, showProfilePanel, toggleProfilePanel, updateProfile, signOut, clearMemory, clearAllSessions, userMemory, chatSessions, deleteAccount } = useUser();
  const [city, setCity] = useState(profile?.city || "");
  const [claimStatus, setClaimStatus] = useState(profile?.claim_status || "");
  const [claimStage, setClaimStage] = useState(profile?.claim_stage || "");
  const [pct, setPct] = useState(profile?.disability_percent ?? "");
  const [interests, setInterests] = useState(profile?.interests || []);
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (profile) {
      setCity(profile.city || "");
      setClaimStatus(profile.claim_status || "");
      setClaimStage(profile.claim_stage || "");
      setPct(profile.disability_percent ?? "");
      setInterests(profile.interests || []);
    }
  }, [profile]);

  if (!showProfilePanel) return null;

  function toggleInterest(i) {
    setInterests(prev => prev.includes(i) ? prev.filter(x => x !== i) : [...prev, i]);
  }

  async function handleSave() {
    setSaving(true);
    await updateProfile({
      city: city || null,
      claim_status: claimStatus || null,
      claim_stage: claimStatus === "before_recognition" ? (claimStage || null) : null,
      disability_percent: claimStatus === "after_recognition" && pct !== "" ? Number(pct) : null,
      interests,
    });
    setSaving(false);
    toggleProfilePanel();
  }

  return (
    <div className="settings-overlay" onClick={toggleProfilePanel}>
      <div className="settings-panel" onClick={e => e.stopPropagation()}>
        <h3>הגדרות פרופיל</h3>

        <label className="settings-label">עיר</label>
        <select value={city} onChange={e => setCity(e.target.value)} className="settings-select">
          <option value="">בחר עיר</option>
          {PROFILE_CITIES.map(c => <option key={c} value={c}>{c}</option>)}
        </select>

        <label className="settings-label">מצב בתביעה</label>
        <select value={claimStatus} onChange={e => { setClaimStatus(e.target.value); }} className="settings-select">
          <option value="">בחר מצב</option>
          <option value="before_recognition">לפני הכרה</option>
          <option value="after_recognition">אחרי הכרה — יש אחוזים</option>
        </select>

        {claimStatus === "before_recognition" && <>
          <label className="settings-label">באיזה שלב אתה?</label>
          <select value={claimStage} onChange={e => setClaimStage(e.target.value)} className="settings-select">
            <option value="">בחר שלב</option>
            {CLAIM_STAGES.map(s => <option key={s} value={s}>{s}</option>)}
          </select>
        </>}

        {claimStatus === "after_recognition" && <>
          <label className="settings-label">אחוזי נכות</label>
          <input type="number" min="0" max="100" value={pct} onChange={e => setPct(e.target.value)} placeholder="0-100" className="settings-input"/>
        </>}

        <label className="settings-label">תחומי עניין</label>
        <div className="interest-chips">
          {INTEREST_OPTIONS.map(i => (
            <button key={i} className={`interest-chip ${interests.includes(i)?"on":""}`} onClick={() => toggleInterest(i)}>{i}</button>
          ))}
        </div>

        <label className="settings-label" style={{marginTop:16}}>פרטיות</label>
        <div className="privacy-actions">
          {userMemory.length > 0 && (
            <button className="privacy-btn" onClick={() => { if(confirm("למחוק את כל הזיכרון? השיחות הבאות לא יכירו מידע מסשנים קודמים.")) clearMemory(); }}>
              מחק זיכרון ({userMemory.length} פריטים)
            </button>
          )}
          {chatSessions.length > 0 && (
            <button className="privacy-btn" onClick={() => { if(confirm("למחוק את כל היסטוריית השיחות?")) clearAllSessions(); }}>
              מחק היסטוריית שיחות ({chatSessions.length})
            </button>
          )}
          {userMemory.length === 0 && chatSessions.length === 0 && (
            <p style={{fontSize:12.5,color:"var(--text-secondary)"}}>אין נתונים שמורים</p>
          )}
          <button
            className="privacy-btn privacy-btn-danger"
            disabled={deleting}
            onClick={async () => {
              if (!confirm("למחוק את כל המידע שלך לצמיתות?\n\nפרופיל, תיק משפטי, פגיעות, שיחות, זיכרון, מנויים — הכל יימחק ולא ניתן לשחזר.\n\nלהמשיך?")) return;
              if (!confirm("בטוח? הפעולה בלתי הפיכה.")) return;
              setDeleting(true);
              await deleteAccount();
            }}
          >
            {deleting ? "מוחק..." : "מחק את כל המידע שלי"}
          </button>
        </div>

        <div className="settings-actions">
          <button className="save-btn" onClick={handleSave} disabled={saving}>{saving ? "שומר..." : "שמור"}</button>
          <button className="signout-btn" onClick={signOut}>התנתק</button>
        </div>
      </div>
    </div>
  );
}

// ─── UserTopBar ───────────────────────────────────────────

function UserTopBar({ onProfile }) {
  const { user, profile, loading, signInWithGoogle } = useUser();
  if (loading) return null;

  if (!user) {
    return (
      <button className="user-top-btn" onClick={signInWithGoogle} title="התחבר">
        <div className="user-top-avatar anon">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><circle cx="12" cy="8" r="4"/><path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2"/></svg>
        </div>
      </button>
    );
  }

  const displayName = profile?.name || user.user_metadata?.full_name || user.email?.split("@")[0] || "משתמש";
  const avatar = profile?.avatar_url || user.user_metadata?.avatar_url;
  const initial = displayName[0];

  return (
    <button className="user-top-btn" onClick={onProfile} title="הפרופיל שלי">
      <div className="user-top-avatar">
        {avatar ? <img src={avatar} alt="" /> : <span>{initial}</span>}
      </div>
    </button>
  );
}

// ─── ProfileView ──────────────────────────────────────────

function ProfileView({ rights, onNavigateToRight }) {
  const { user, profile, userRights, toggleProfilePanel } = useUser();

  if (!user) return <div className="empty">התחבר כדי לראות את הפרופיל שלך</div>;

  const displayName = profile?.name || user.user_metadata?.full_name || user.email?.split("@")[0] || "משתמש";
  const avatar = profile?.avatar_url || user.user_metadata?.avatar_url;

  const completed = rights.filter(r => userRights[r.id] === "completed");
  const inProgress = rights.filter(r => userRights[r.id] === "in_progress");
  const notStarted = rights.filter(r => !userRights[r.id] || userRights[r.id] === "not_started");

  return (
    <>
      <div className="pg-hdr">
        <h1>הפרופיל שלי</h1>
      </div>

      <div className="profile-card">
        <div className="profile-card-header">
          <div className="profile-big-avatar">
            {avatar ? <img src={avatar} alt="" /> : <span>{displayName[0]}</span>}
          </div>
          <div>
            <h2 className="profile-card-name">{displayName}</h2>
            {profile?.city && <p className="profile-card-detail">{profile.city}</p>}
            {profile?.claim_status === "before_recognition" && profile?.claim_stage && (
              <p className="profile-card-detail">{profile.claim_stage}</p>
            )}
            {profile?.claim_status === "after_recognition" && profile?.disability_percent != null && (
              <p className="profile-card-detail">אחוזי נכות: {profile.disability_percent}%</p>
            )}
          </div>
          <button className="profile-edit-btn" onClick={toggleProfilePanel}>עריכה</button>
        </div>
      </div>

      <div className="profile-section">
        <h3 className="profile-section-title">מימוש זכויות</h3>
        <div className="profile-stats">
          <div className="profile-stat">
            <div className="profile-stat-num done">{completed.length}</div>
            <div className="profile-stat-label">מומשו</div>
          </div>
          <div className="profile-stat">
            <div className="profile-stat-num prog">{inProgress.length}</div>
            <div className="profile-stat-label">בתהליך</div>
          </div>
          <div className="profile-stat">
            <div className="profile-stat-num">{notStarted.length}</div>
            <div className="profile-stat-label">טרם התחילו</div>
          </div>
        </div>
      </div>

      {inProgress.length > 0 && (
        <div className="profile-section">
          <h3 className="profile-section-title">בתהליך עכשיו</h3>
          <div className="stack">
            {inProgress.map(r => (
              <div key={r.id} className="profile-right-item prog clickable" onClick={() => onNavigateToRight(r.id)}>
                <span className="badge cat-badge" data-cat={r.category}>{r.category}</span>
                <span>{r.title}</span>
                <span className="profile-right-arrow">←</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {completed.length > 0 && (
        <div className="profile-section">
          <h3 className="profile-section-title">מומשו</h3>
          <div className="stack">
            {completed.map(r => (
              <div key={r.id} className="profile-right-item done clickable" onClick={() => onNavigateToRight(r.id)}>
                <span className="badge cat-badge" data-cat={r.category}>{r.category}</span>
                <span>{r.title}</span>
                <span className="profile-check">✓</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {notStarted.length > 0 && (
        <div className="profile-section">
          <h3 className="profile-section-title">שווה לבדוק</h3>
          <p className="profile-section-sub">זכויות שאולי מגיעות לך ועדיין לא בדקת</p>
          <div className="stack">
            {notStarted.slice(0, 5).map(r => (
              <div key={r.id} className="profile-right-item clickable" onClick={() => onNavigateToRight(r.id)}>
                <span className="badge cat-badge" data-cat={r.category}>{r.category}</span>
                <span>{r.title}</span>
                <span className="profile-right-arrow">←</span>
              </div>
            ))}
            {notStarted.length > 5 && (
              <button className="profile-more profile-more-btn" onClick={() => onNavigateToRight(null)}>
                ועוד {notStarted.length - 5} זכויות נוספות — לחץ לצפייה →
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
}

// ─── FeedbackModal ────────────────────────────────────────

function FeedbackModal({ open, onClose }) {
  const { user } = useUser();
  const [text, setText] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [sending, setSending] = useState(false);

  if (!open) return null;

  async function handleSend() {
    if (!text.trim()) return;
    setSending(true);
    try {
      const { supabase } = await import("../lib/supabase");
      await supabase.from("feedback").insert({
        user_id: user?.id || null,
        message: text.trim(),
        contact_email: email.trim() || null,
        contact_phone: phone.trim() || null,
        page: typeof window !== "undefined" ? window.location.pathname : null,
      });
      setSent(true);
      setText("");
      setEmail("");
      setPhone("");
    } catch {}
    setSending(false);
  }

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-panel" onClick={e => e.stopPropagation()}>
        {sent ? (
          <div style={{ textAlign: "center", padding: "20px 0" }}>
            <div style={{ fontSize: 24, marginBottom: 12, color: "var(--status-success)" }}>{"\u2713"}</div>
            <h3 style={{ color: "var(--stone-50)", marginBottom: 8 }}>תודה!</h3>
            <p style={{ color: "var(--text-secondary)", fontSize: 14 }}>ההודעה שלך התקבלה. אנחנו קוראים הכל.</p>
            <button className="save-btn" style={{ marginTop: 16 }} onClick={onClose}>סגור</button>
          </div>
        ) : (
          <>
            <h3>רעיונות לשימור/שיפור?</h3>
            <p style={{ color: "var(--text-secondary)", fontSize: 13.5, marginBottom: 14, lineHeight: 1.6 }}>
              נשמח לשמוע — מה עובד, מה לא, מה חסר. כל מילה חשובה לנו.
            </p>
            <textarea
              value={text}
              onChange={e => setText(e.target.value)}
              placeholder="כתוב כאן..."
              className="feedback-textarea"
              rows={4}
            />
            <div className="feedback-contact">
              <input value={email} onChange={e => setEmail(e.target.value)} placeholder="מייל (אופציונלי)" className="settings-input feedback-input" type="email"/>
              <input value={phone} onChange={e => setPhone(e.target.value)} placeholder="טלפון (אופציונלי)" className="settings-input feedback-input" dir="ltr"/>
            </div>
            <p style={{ color: "var(--text-muted)", fontSize: 11.5, marginTop: 4 }}>השאר פרטים אם תרצה שנחזור אליך</p>
            <div className="settings-actions">
              <button className="save-btn" onClick={handleSend} disabled={sending || !text.trim()}>
                {sending ? "שולח..." : "שלח"}
              </button>
              <button className="signout-btn" onClick={onClose}>ביטול</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

// ─── KnowledgeView ───────────────────────────────────────────

const KNOWLEDGE_CATS = ["הכל", "ועדות רפואיות", "בירוקרטיה", "טיפול נפשי", "תעסוקה", "דיור", "לימודים", "כללי"];

const FEATURED_CAT_LABELS = { rights: "זכויות", general: "כללי", health: "בריאות", vehicle: "רכב", housing: "דיור", faq: "שאלות נפוצות" };

function KnowledgeView({ onAskAbout }) {
  const { user } = useUser();
  const [items, setItems] = useState([]);
  const [myItems, setMyItems] = useState([]);
  const [featured, setFeatured] = useState([]);
  const [kCat, setKCat] = useState("הכל");
  const [featuredCat, setFeaturedCat] = useState("הכל");
  const [expandedId, setExpandedId] = useState(null);
  const [loadingK, setLoadingK] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formCat, setFormCat] = useState("כללי");
  const [formTitle, setFormTitle] = useState("");
  const [formContent, setFormContent] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [voted, setVoted] = useState({});

  // Load featured articles once on mount
  useEffect(() => {
    fetch("/api/knowledge?featured=1")
      .then(r => r.json())
      .then(d => setFeatured(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, []);

  // Load user's own submissions when user changes
  useEffect(() => {
    if (!user) { setMyItems([]); return; }
    fetch("/api/knowledge?mine=1")
      .then(r => r.json())
      .then(d => setMyItems(Array.isArray(d) ? d : []))
      .catch(() => {});
  }, [user]);

  useEffect(() => {
    fetchKnowledge();
  }, [kCat]);

  async function fetchKnowledge() {
    setLoadingK(true);
    try {
      const url = kCat === "הכל" ? "/api/knowledge" : `/api/knowledge?category=${encodeURIComponent(kCat)}`;
      const r = await fetch(url);
      const d = await r.json();
      setItems(Array.isArray(d) ? d : []);
    } catch { setItems([]); }
    setLoadingK(false);
  }

  async function handleSubmit() {
    if (!formTitle.trim() || !formContent.trim()) return;
    setSubmitting(true);
    try {
      await fetch("/api/knowledge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: formCat, title: formTitle.trim(), content: formContent.trim() }),
      });
      setFormTitle("");
      setFormContent("");
      setShowForm(false);
      // Refresh both community tips and user's own submissions
      fetchKnowledge();
      fetch("/api/knowledge?mine=1")
        .then(r => r.json())
        .then(d => setMyItems(Array.isArray(d) ? d : []))
        .catch(() => {});
    } catch {}
    setSubmitting(false);
  }

  async function handleVote(knowledgeId) {
    try {
      const r = await fetch("/api/knowledge", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ knowledge_id: knowledgeId }),
      });
      const d = await r.json();
      setVoted(prev => ({ ...prev, [knowledgeId]: d.voted }));
      setItems(prev => prev.map(item =>
        item.id === knowledgeId
          ? { ...item, upvotes: item.upvotes + (d.voted ? 1 : -1) }
          : item
      ));
    } catch {}
  }

  // Map knowledge_articles categories to display-friendly Hebrew labels
  const ARTICLE_CAT_LABELS = { rights: "זכויות", medical: "רפואי", general: "כללי", bureaucracy: "בירוקרטיה", mental_health: "טיפול נפשי", employment: "תעסוקה", housing: "דיור", education: "לימודים" };

  // Pending items from user that aren't in the approved list
  const pendingMyItems = myItems.filter(mi => !mi.approved && !items.some(it => it.id === mi.id));

  return (
    <>
      <div className="pg-hdr">
        <h1>חכמת ותיקים</h1>
        <p>שתפו ניסיון אמיתי — היועץ AI לומד מכם ומעביר הלאה</p>
      </div>

      <div className="knowledge-explainer">
        <div className="knowledge-explainer-icon">{"\u2736"}</div>
        <div className="knowledge-explainer-text">
          <strong>איך זה עובד?</strong> אתם משתפים טיפים מהניסיון שלכם, ואחרי אישור — היועץ AI משתמש בהם כדי לעזור לפצועים חדשים. ככה הידע שלכם ממשיך לעזור.
        </div>
      </div>

      {/* Featured knowledge articles from curated analysis */}
      {featured.length > 0 && (() => {
        const featuredCats = ["הכל", ...Array.from(new Set(featured.map(a => a.category).filter(Boolean)))];
        const filteredFeatured = featuredCat === "הכל" ? featured : featured.filter(a => a.category === featuredCat);
        return (
        <div style={{marginBottom:24}}>
          <p className="section-tag" style={{marginBottom:12}}>ידע מקצועי מאומת</p>
          <div className="chips" style={{marginBottom:14}}>
            {featuredCats.map(c => (
              <button key={c} className={`chip ${featuredCat===c?"on":""}`} onClick={() => setFeaturedCat(c)}>
                {c === "הכל" ? "הכל" : (FEATURED_CAT_LABELS[c] || c)}
              </button>
            ))}
          </div>
          <div className="stack">
            {filteredFeatured.map(art => {
              const artId = art.id || art.slug;
              const isExpanded = expandedId === artId;
              return (
              <div key={artId} className={`knowledge-card featured-expandable ${isExpanded ? "expanded" : ""}`} style={{borderInlineStart:"3px solid var(--olive-600)", cursor:"pointer"}} onClick={() => setExpandedId(isExpanded ? null : artId)}>
                <div className="knowledge-top">
                  <span className="badge cat-badge" style={{background:"color-mix(in srgb, var(--accent-secondary) 15%, transparent)",color:"var(--olive-400)"}}>{ARTICLE_CAT_LABELS[art.category] || art.category}</span>
                  <span className="featured-chevron">{isExpanded ? "\u25B2" : "\u25BC"}</span>
                </div>
                <h3 className="knowledge-title">{art.title_he}</h3>
                <p className="knowledge-content">{art.summary}</p>
                {isExpanded && art.content && (
                  <div className="featured-expanded-content">{art.content}</div>
                )}
                {art.keywords && art.keywords.length > 0 && (
                  <div style={{marginTop:8,display:"flex",flexWrap:"wrap",gap:4}}>
                    {art.keywords.slice(0, 5).map(kw => (
                      <span key={kw} style={{fontSize:11,padding:"2px 8px",borderRadius:3,background:"color-mix(in srgb, var(--stone-400) 10%, transparent)",color:"var(--text-secondary)"}}>{kw}</span>
                    ))}
                  </div>
                )}
                {onAskAbout && (
                  <button className="featured-ask-btn" onClick={(e) => { e.stopPropagation(); onAskAbout(art.title_he); }}>
                    {"שאל על זה \u2192"}
                  </button>
                )}
              </div>
              );
            })}
          </div>
        </div>
        );
      })()}

      {user ? (
        <div style={{marginBottom:20}}>
          <button className="knowledge-share-btn" onClick={() => setShowForm(!showForm)}>
            {showForm ? "ביטול" : "שתף מהניסיון שלך"}
          </button>
        </div>
      ) : (
        <div className="knowledge-login-hint">התחבר כדי לשתף מהניסיון שלך</div>
      )}

      {showForm && (
        <div className="knowledge-form">
          <label className="knowledge-form-label">בחר קטגוריה:</label>
          <select value={formCat} onChange={e => setFormCat(e.target.value)} className="settings-select" style={{marginBottom:12}}>
            {KNOWLEDGE_CATS.filter(c => c !== "הכל").map(c => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="knowledge-form-label">מה למדת? (כותרת קצרה)</label>
          <input value={formTitle} onChange={e => setFormTitle(e.target.value)} placeholder='למשל: "לא ללכת לוועדה בלי נציג"' className="settings-input" style={{marginBottom:12}}/>
          <label className="knowledge-form-label">ספר בפירוט — מה עשית, מה עבד, מה לא</label>
          <textarea value={formContent} onChange={e => setFormContent(e.target.value)} placeholder="שתף את מה שלמדת מהניסיון שלך... מה היית רוצה שמישהו היה אומר לך בהתחלה?" className="feedback-textarea" rows={4}/>
          <button className="save-btn" style={{marginTop:10,maxWidth:160}} onClick={handleSubmit} disabled={submitting || !formTitle.trim() || !formContent.trim()}>
            {submitting ? "שולח..." : "שלח ליועץ AI"}
          </button>
        </div>
      )}

      {/* User's own pending submissions */}
      {pendingMyItems.length > 0 && (
        <div style={{marginBottom:20}}>
          <p style={{color:"var(--text-secondary)",fontSize:13,marginBottom:8}}>השיתופים שלך:</p>
          <div className="stack">
            {pendingMyItems.map(item => (
              <div key={item.id} className="knowledge-card" style={{borderInlineStart:"3px solid var(--status-warning)",opacity:0.85}}>
                <div className="knowledge-top">
                  <span className="badge cat-badge" data-cat={item.category}>{item.category}</span>
                  <span className="badge" style={{background:"color-mix(in srgb, var(--accent-primary) 15%, transparent)",color:"var(--status-warning)",fontSize:"0.65rem",padding:"2px 8px",borderRadius:3}}>בבדיקה</span>
                </div>
                <h3 className="knowledge-title">{item.title}</h3>
                <p className="knowledge-content">{item.content}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="filters" style={{display:"flex",alignItems:"center",gap:12,flexWrap:"wrap",marginTop:16}}>
        <div className="chips">
          {KNOWLEDGE_CATS.map(c => (
            <button key={c} className={`chip ${kCat===c?"on":""}`} onClick={() => setKCat(c)}>{c}</button>
          ))}
        </div>
      </div>

      {loadingK ? (
        <div className="empty">טוען...</div>
      ) : items.length === 0 && featured.length === 0 ? (
        <div className="empty" style={{textAlign:"center",padding:"40px 20px"}}>
          <div style={{fontSize:32,marginBottom:12,opacity:0.7}}>&#x270D;</div>
          <div style={{fontSize:16,fontWeight:600,color:"var(--stone-200)",marginBottom:8}}>היה הראשון לשתף!</div>
          <div style={{fontSize:14,color:"var(--text-secondary)",lineHeight:1.7,maxWidth:360,margin:"0 auto"}}>
            הניסיון שלך יכול לעזור לפצוע אחר. טיפ קטן על ועדה, זכות שגילית באיחור, או דרך לעקוף בירוקרטיה — הכל שווה זהב.
          </div>
        </div>
      ) : items.length === 0 ? (
        <div className="empty" style={{marginTop:16}}>אין טיפים מהקהילה בקטגוריה זו עדיין{user ? " — היה הראשון לשתף!" : ""}</div>
      ) : (
        <>
          <p style={{color:"var(--text-secondary)",fontSize:13,marginTop:12,marginBottom:8}}>טיפים מהקהילה ({items.length}):</p>
          <div className="stack">
            {items.map(item => (
              <div key={item.id} className="knowledge-card">
                <div className="knowledge-top">
                  <span className="badge cat-badge" data-cat={item.category}>{item.category}</span>
                  <span className="knowledge-date">{new Date(item.created_at).toLocaleDateString("he-IL")}</span>
                </div>
                <h3 className="knowledge-title">{item.title}</h3>
                <p className="knowledge-content">{item.content}</p>
                <div className="knowledge-foot">
                  <button
                    className={`knowledge-vote-btn ${voted[item.id] ? "voted" : ""}`}
                    onClick={() => user && handleVote(item.id)}
                    disabled={!user}
                    title={user ? "גם לי עזר" : "התחבר כדי לאשר"}
                  >
                    ✅ {item.upvotes} {item.upvotes === 1 ? "ותיק אישר" : "ותיקים אישרו"}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </>
  );
}

// ─── TipsView ────────────────────────────────────────────────

const TIPS = [
  {
    title: "קח עו\"ד או נציג מארגון נכי צה\"ל — חינם",
    content: "ארגון נכי צה\"ל נותן ייצוג חינם בוועדות רפואיות ובערעורים. בנוסף, תוכנית ממשלתית חדשה מציעה ייצוג ב-500 \u20AA בלבד. לא ללכת לוועדה לבד!",
    action: "ארגון נכי צה\"ל: 03-5254646",
  },
  {
    title: "הזמן תיק רפואי צבאי מיד",
    content: "התיק הרפואי הצבאי הוא הבסיס לכל תביעה. ככל שתזמין מוקדם יותר — תקבל מוקדם יותר. ההזמנה חינם ומקוונת.",
    action: "archives.mod.gov.il",
  },
  {
    title: "אל תלך לוועדה רפואית בלי נציג",
    content: "ועדה רפואית קובעת את אחוזי הנכות שלך, וזה משפיע על כל הזכויות. עם ייצוג — הסיכוי לאחוזים נכונים עולה משמעותית. הם גם יכולים להוריד אחוזים בערעור!",
  },
  {
    title: "אל תמעיט בפגיעה בפני הוועדה",
    content: "יש נטייה טבעית להגיד \"אני בסדר\". בוועדה — תספר בדיוק מה קשה לך ביומיום. זה לא מגזים — זה מדויק. הרופאים צריכים לשמוע את התמונה המלאה.",
  },
  {
    title: "הגש תביעה מהר — עיכובים עולים כסף",
    content: "תביעה תוך שנה מהשחרור = תגמולים מיום השחרור. אחרי שנה = תגמולים רק מיום ההגשה. כל יום שעובר הוא כסף שאתה מפסיד.",
  },
  {
    title: "טיפול נפשי זמין גם לפני הכרה רשמית",
    content: "לא צריך לחכות להכרה רשמית כדי לקבל עזרה. מדיניות חדשה מאפשרת טיפול נפשי מיידי. נפש אחת *8944 זמין 24/7, אנונימי, אנשי מקצוע שהיו שם.",
    action: "נפש אחת: *8944",
  },
  {
    title: "שמור כל מסמך ומספר פנייה",
    content: "כל פנייה, קבלה, מכתב, אישור — שמור! צלם ותשמור בענן. מספרי פניות חשובים למעקב. אם אין תשובה תוך 30 יום — התקשר עם מספר הפנייה.",
  },
  {
    title: "התקשר *6500 לכל שאלה",
    content: "מוקד הפצועים *6500 הוא הכתובת לכל דבר. קצין שיקום, ועדה רפואית, תגמולים, ציוד — הכל מתחיל שם. תגיד: \"אני נכה צה\"ל, מספר תיק ___, ואני צריך...\"",
    action: "מוקד פצועים: *6500",
  },
  {
    title: "מרכז \"בידיים טובות\" — עזרה חינם בהגשה",
    content: "מרכז \"בידיים טובות\" (מוטה גור 5, פתח תקווה) מסייע חינם בהכנת תיק, הגשת תביעה, וליווי לוועדות רפואיות. שווה לבוא גם אם כבר התחלת תהליך.",
  },
];

function TipsView() {
  return (
    <>
      <div className="pg-hdr">
        <h1>צעדים ראשונים</h1>
        <p>9 דברים שכל פצוע צה"ל חייב לדעת — מניסיון של אלפי חבר'ה שעברו את זה</p>
      </div>
      <div className="tips-grid">
        {TIPS.map((tip, i) => (
          <div key={i} className="tip-card">
            <div className="tip-card-num">{i + 1}</div>
            <h3 className="tip-card-title">{tip.title}</h3>
            <p className="tip-card-content">{tip.content}</p>
            {tip.action && <div className="tip-card-action">{tip.action}</div>}
          </div>
        ))}
      </div>
    </>
  );
}

// ─── TermsView ───────────────────────────────────────────────

function TermsView() {
  const listStyle = {paddingInlineStart:"18px",margin:"6px 0",lineHeight:"1.7"};
  return (
    <>
      <div className="pg-hdr">
        <h1>תנאי שימוש ומדיניות פרטיות</h1>
        <p>עודכן לאחרונה: 20 באפריל 2026</p>
      </div>
      <div className="terms-content">

        <div className="terms-section">
          <h3>1. כללי</h3>
          <p>מגן (להלן: "השירות") הוא פלטפורמת מידע וסיוע המיועדת לפצועי צה"ל, נכי צה"ל ובני משפחותיהם. השירות מופעל באמצעות אתר אינטרנט בכתובת shikum.org ובוט WhatsApp.</p>
          <p>השימוש בשירות מהווה הסכמה לתנאים המפורטים להלן. אם אינך מסכים לתנאים אלה — אנא הימנע משימוש בשירות.</p>
          <p>השירות אינו גוף ממשלתי, אינו קשור לאגף השיקום במשרד הביטחון, ואינו מייצג גורם רשמי כלשהו.</p>
        </div>

        <div className="terms-section terms-highlight">
          <h3>2. הגבלת אחריות — חשוב לקרוא</h3>
          <p><strong>השירות מספק מידע לצרכי אינפורמציה כללית בלבד. אין במידע זה תחליף לייעוץ משפטי, רפואי, כלכלי או מקצועי מוסמך.</strong></p>
          <p>היועצים הדיגיטליים (דן, מיכל, הפסיכולוג, רועי, מגן) הם כלי עזר מבוססי בינה מלאכותית (AI). הם אינם אנשי מקצוע מורשים, אינם מחליפים ייצוג אנושי, ועלולים לטעות.</p>
          <ul style={listStyle}>
            <li>סכומים, אחוזים, תנאי זכאות ומועדים עשויים להשתנות. האתר עושה מאמץ להתעדכן אך <strong>אינו מתחייב לדיוק מוחלט</strong>.</li>
            <li>לפני ביצוע כל פעולה משפטית, רפואית או כלכלית על סמך מידע מהשירות — <strong>חובה לוודא את המידע מול גורם מקצועי מוסמך</strong> (עורך דין, רופא, עובד סוציאלי וכו').</li>
            <li>הנהלת השירות אינה אחראית לנזק כלשהו, ישיר או עקיף, שייגרם כתוצאה מהסתמכות על המידע המופיע בשירות.</li>
            <li>השימוש בשירות הוא <strong>על אחריות המשתמש בלבד</strong>.</li>
          </ul>
          <p>במצב חירום נפשי, יש לפנות מיידית לקו <strong>"נפש אחת" *8944</strong> (24/7) או למיון הקרוב.</p>
        </div>

        <div className="terms-section">
          <h3>3. מדיניות פרטיות</h3>
          <p>מגן מחויב לפרטיות המשתמשים. מדיניות זו תואמת את חוק הגנת הפרטיות, התשמ"א-1981 ותקנות הגנת הפרטיות (אבטחת מידע), התשע"ז-2017.</p>

          <h4>3.1 שיחות ללא הרשמה (אנונימי)</h4>
          <p>ניתן להשתמש בצ'אט ללא הרשמה וללא מסירת פרטים מזהים. שיחות אלה הן <strong>אנונימיות לחלוטין</strong>:</p>
          <ul style={listStyle}>
            <li>לא נשמר שם, ת.ז., טלפון, מייל או כל פרט מזהה</li>
            <li>תוכן השיחה (שאלה + תשובה) נשמר עם מזהה סשן אקראי בלבד — ללא חיבור לזהות המשתמש</li>
            <li>לא ניתן לשייך את תוכן השיחה לאדם מסוים, גם לא על ידינו</li>
          </ul>

          <h4>3.2 משתמשים רשומים</h4>
          <p>אם בחרת להירשם, המידע הבא נשמר באופן מוצפן בשרתי Supabase (אירוח באירופה — פרנקפורט):</p>
          <ul style={listStyle}>
            <li><strong>פרופיל:</strong> שם, עיר, אחוזי נכות, שלב תביעה</li>
            <li><strong>תיק משפטי:</strong> שלב, סוגי פגיעה, תאריך ועדה</li>
            <li><strong>פגיעות:</strong> אזורי גוף, חומרה, אחוזי נכות לפגיעה</li>
            <li><strong>היסטוריית שיחות:</strong> שיחות שמורות לצורך המשכיות</li>
            <li><strong>זיכרון:</strong> העדפות ומידע שביקשת שמגן יזכור</li>
          </ul>
          <p>מידע זה נגיש <strong>רק לך</strong> ומשמש אך ורק כדי שמגן יוכל לתת לך מענה מותאם אישית. <strong>ניתן למחוק את כל המידע בכל רגע מהגדרות הפרופיל.</strong></p>

          <h4>3.3 שיחות WhatsApp</h4>
          <p>הודעות WhatsApp מועברות דרך Twilio (ספק API) ומעובדות על ידי Anthropic (ספק מודל AI). מספר הטלפון שלך נשמר אצל Twilio בלבד ואינו מועבר לגורמים אחרים.</p>

          <h4>3.4 מטרות שמירת מידע אנונימי</h4>
          <p>תוכן שיחות אנונימי (ללא פרטים מזהים) נשמר לשתי מטרות בלבד:</p>
          <ul style={listStyle}>
            <li>שיפור איכות התשובות ואיתור שגיאות</li>
            <li>אימון מודלים פנימיים לצורך הורדת עלויות והמשך מתן שירות חינמי או בעלות סמלית</li>
          </ul>

          <h4>3.5 מה אנחנו לא עושים</h4>
          <ul style={listStyle}>
            <li>לא מוכרים מידע לאף גורם</li>
            <li>לא מעבירים מידע מזהה לצדדים שלישיים מסחריים</li>
            <li>לא משתמשים במידע לפרסום ממוקד</li>
            <li>לא צומדים פרטים מזהים לתוכן שיחות אנונימיות</li>
          </ul>

          <h4>3.6 זכות מחיקה</h4>
          <p>בהתאם לחוק הגנת הפרטיות, לכל משתמש רשום עומדת הזכות לדרוש מחיקת כל המידע האישי שלו. ניתן לבצע זאת בלחיצת כפתור מ"הגדרות פרופיל". המחיקה היא מלאה ובלתי הפיכה — כל הנתונים (פרופיל, תיק, פגיעות, שיחות, זיכרון, מנויים) יימחקו לצמיתות.</p>

          <h4>3.7 אבטחת מידע</h4>
          <ul style={listStyle}>
            <li>כל התקשורת מוצפנת ב-TLS (HTTPS)</li>
            <li>בסיס הנתונים מוצפן at rest ומאוחסן בשרתים באירופה (פרנקפורט)</li>
            <li>גישה לנתונים מוגנת באמצעות Row Level Security (RLS) — כל משתמש רואה רק את הנתונים שלו</li>
            <li>אין גישת אדמין לתוכן שיחות של משתמשים רשומים, אלא באמצעות מפתח שירות מוגבל (service role)</li>
          </ul>
        </div>

        <div className="terms-section">
          <h3>4. שימוש בבינה מלאכותית</h3>
          <p>השירות משתמש במודלים של בינה מלאכותית (Claude מבית Anthropic, וכן מודלים פנימיים) ליצירת תשובות. מודלים אלה:</p>
          <ul style={listStyle}>
            <li>אינם בני אדם ואינם מחליפים ייעוץ מקצועי</li>
            <li>עלולים לייצר מידע שגוי או לא מעודכן</li>
            <li>מתבססים על מידע שנאסף ממקורות ציבוריים ומבסיס ידע פנימי</li>
          </ul>
          <p>השיחות עם היועצים הדיגיטליים אינן חסויות במובן המשפטי של יחסי עורך דין-לקוח או רופא-מטופל.</p>
        </div>

        <div className="terms-section">
          <h3>5. פידבק ודירוג</h3>
          <p>מדי פעם נציע לדרג תשובה (1-5 כוכבים). הדירוג הוא אופציונלי, נשמר באופן אנונימי, ומסייע לנו לשפר את איכות השירות.</p>
        </div>

        <div className="terms-section">
          <h3>6. זכויות יוצרים</h3>
          <p>תכני השירות, לרבות עיצוב, טקסטים וקוד, מוגנים בזכויות יוצרים. ניתן לשתף מידע מהשירות לצרכים אישיים ולמען קהילת פצועי צה"ל.</p>
        </div>

        <div className="terms-section">
          <h3>7. שינויים בתנאי השימוש</h3>
          <p>הנהלת השירות רשאית לעדכן תנאים אלה מעת לעת. שינויים מהותיים יפורסמו באתר. המשך השימוש לאחר עדכון מהווה הסכמה לתנאים המעודכנים.</p>
        </div>

        <div className="terms-section">
          <h3>8. יצירת קשר</h3>
          <p>לשאלות בנוגע לתנאי השימוש, מדיניות הפרטיות, או לבקשת מחיקת מידע:</p>
          <ul style={listStyle}>
            <li>דרך כפתור "רעיונות לשיפור" בתפריט</li>
            <li>דוא"ל: contact@shikum.org</li>
          </ul>
        </div>

      </div>
    </>
  );
}

// ─── Chat ──────────────────────────────────────────────────

const HATS = [
  { id:"magen",   icon:"מ", emoji:"🛡️", label:"שאל הכל",  name:"מגן", desc:"הכי מקיף — לשאלות מורכבות" },
  { id:"lawyer",  icon:"ז", emoji:"⚖️", label:"זכויות",  name:"זכויות", desc:"מה מגיע לי, ועדות, ערעורים" },
  { id:"social",  icon:"ר", emoji:"🤝", label:"רווחה", name:"רווחה", desc:"בירוקרטיה, טפסים, ניווט" },
  { id:"psycho",  icon:"נ", emoji:"💙", label:"נפש", name:"נפש", desc:"מה עובר עליי, תמיכה" },
  { id:"veteran", icon:"ט", emoji:"🎖️", label:"טיפים", name:"טיפים", desc:"חכמת שטח מוותיקים" },
  { id:"events", group:"more",  icon:"א", emoji:"🎯", label:"אירועים", name:"אירועים", desc:"מה קורה, סדנאות, מפגשים" },
];

const HAT_GREETINGS = {
  magen:   "היי\n\nספר לי מה עובר עליך — זכויות, בירוקרטיה, תמיכה, הכל במקום אחד.",
  lawyer:  "היי\n\nאני יכול לעזור בכל עניין של זכויות מול משרד הביטחון.\n\nאיפה הדברים עומדים אצלך?",
  social:  "היי\n\nניווט בבירוקרטיה, טפסים, גורמי טיפול — הכל.\n\nמה הכי לוחץ עליך עכשיו?",
  psycho:  "היי\n\nהכל כאן סודי — אף אחד לא רואה את השיחה.\n\nמה עובר עליך?",
  veteran: "היי\n\nטיפים מניסיון אמיתי — ועדות, ערעורים, בירוקרטיה.\n\nאיפה אתה עומד?",
  events:  "היי\n\nאירועים, סדנאות, טיולים — הרבה בחינם.\n\nבאיזה אזור אתה? מה מעניין אותך?",
};

const HAT_DETAILS = {
  magen:   "הכי מקיף — מטפל בהכל: זכויות, בירוקרטיה, תמיכה, ניווט. לשאלות מורכבות שחוצות תחומים.",
  lawyer:  "זכויות מול משרד הביטחון. מה מגיע לך, איך מגישים, מה עושים אם דחו.",
  social:  "ניווט בבירוקרטיה — טפסים, גורמי טיפול, לא לפספס כלום.",
  psycho:  "פה בשבילך, בלי שיפוט. קשיים ביומיום, לחצים, או סתם לשחרר.",
  veteran: "טיפים מניסיון אמיתי — ועדות, ערעורים, ניירת. מה לצפות ומה עובד.",
  events:  "אירועים, סדנאות וטיולים — הרבה בחינם. לפי אזור ותחום עניין.",
};

const WELCOME_TIPS = [
  "ידעת? יש לנו רשימת זכויות מעודכנת — אפשר לסנן לפי קטגוריה",
  "בודק אירועים? יש טיולים, סדנאות והרצאות — הרבה בחינם",
  "אפשר לנהל את התיק שלך — לעקוב אחרי שלבים ומסמכים",
  "ב׳חכמת ותיקים׳ יש טיפים ממי שכבר עבר את הדרך",
  "כל שיחה כאן פרטית ומאובטחת — שום דבר לא נשמר",
  "צריך לדבר עם בן אדם? מוקד פצועים *6500, נפש אחת *8944",
];

function FloatingTip() {
  const [idx, setIdx] = useState(0);
  const [visible, setVisible] = useState(true);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setIdx(Math.floor(Math.random() * WELCOME_TIPS.length));
    setMounted(true);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    const interval = setInterval(() => {
      setVisible(false);
      setTimeout(() => {
        setIdx(prev => (prev + 1) % WELCOME_TIPS.length);
        setVisible(true);
      }, 800);
    }, 8000);
    return () => clearInterval(interval);
  }, [mounted]);

  return (
    <div className={`floating-tip ${visible ? "tip-visible" : "tip-hidden"}`}>
      {WELCOME_TIPS[idx]}
    </div>
  );
}

const WELCOME_PATHS = [
  { view:"rights",  title:"אילו זכויות מגיעות לי?", desc:"67 זכויות והטבות, מסוננות לפי תחום — עם טיפים למימוש.",
    icon:'<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>' },
  { view:"case",    title:"איפה התיק שלי עומד?", desc:"מעקב אחרי שלבי התביעה, ועדות רפואיות והכנה לוועדה.",
    icon:'<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>' },
  { view:"events",  title:"מה קורה השבוע?", desc:"סדנאות, טיולים ומפגשים בבתי הלוחם — הרבה בחינם.",
    icon:'<svg xmlns="http://www.w3.org/2000/svg" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>' },
];

function WelcomeScreen({ onSelect, onNavigate }) {
  const magenHat = HATS[0]; // magen is always first
  const secondaryHats = HATS.slice(1);
  return (
    <div className="welcome-screen">
      <header className="welcome-hero">
        <div className="welcome-eyebrow">מרכז זכויות לפצועי צה״ל</div>
        <h1 className="welcome-title">כל הזכויות, התיק והתמיכה — במקום אחד</h1>
        <p className="welcome-subtitle">מידע רשמי ומעודכן, ליווי אישי, ושיחה פרטית שלא נשמרת. איך נוכל לעזור היום?</p>
      </header>

      {/* Featured magen card */}
      <button className="welcome-card-featured" onClick={() => onSelect(magenHat.id)}>
        <div className="wcf-icon-wrap" aria-hidden="true">{magenHat.emoji}</div>
        <div className="wcf-content">
          <div className="wcf-name">דבר עם {magenHat.name}</div>
          <div className="wcf-role">{magenHat.desc}</div>
          <div className="wcf-desc">{HAT_DETAILS[magenHat.id]}</div>
        </div>
        <div className="wcf-arrow" aria-hidden="true">{"\u2190"}</div>
      </button>

      {/* Path selection */}
      <div className="welcome-paths">
        {WELCOME_PATHS.map((p, i) => (
          <button key={p.view} className="path-card" style={{ animationDelay: `${0.08 * (i + 1)}s` }} onClick={() => onNavigate && onNavigate(p.view)}>
            <span className="path-icon" dangerouslySetInnerHTML={{ __html: p.icon }}/>
            <span className="path-title">{p.title}</span>
            <span className="path-desc">{p.desc}</span>
            <span className="path-cta" aria-hidden="true">{"\u2190"}</span>
          </button>
        ))}
      </div>

      {/* Specialist options — compact row */}
      <div className="welcome-specialists">
        <span className="specialists-label">או שיחה ממוקדת עם מומחה:</span>
        <div className="specialists-row">
          {secondaryHats.map((h) => (
            <button key={h.id} className="specialist-chip" onClick={() => onSelect(h.id)} title={h.desc}>
              <span className="specialist-emoji" aria-hidden="true">{h.emoji}</span>
              <span className="specialist-name">{h.name}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Trust strip */}
      <div className="trust-strip" aria-label="ערוצי עזרה">
        <a href="tel:*6500" className="trust-item">
          <span className="trust-icon green" dangerouslySetInnerHTML={{ __html: ICON_PHONE }}/>
          <span className="trust-text"><strong>מוקד פצועים *6500</strong><span>אגף השיקום, 24/7</span></span>
        </a>
        <a href="tel:*8944" className="trust-item">
          <span className="trust-icon red" dangerouslySetInnerHTML={{ __html: ICON_HEART }}/>
          <span className="trust-text"><strong>נפש אחת *8944</strong><span>תמיכה נפשית מיידית</span></span>
        </a>
        <div className="trust-item static">
          <span className="trust-icon blue"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg></span>
          <span className="trust-text"><strong>פרטיות מלאה</strong><span>שיחות לא נשמרות ללא הסכמה</span></span>
        </div>
      </div>

      <FloatingTip />
    </div>
  );
}

// ─── TokenBadge ──────────────────────────────────────────────

function TokenBadge({ subscription, onClick }) {
  if (!subscription) return null;
  const plan_id = subscription.plan_id;
  const plan = subscription.subscription_plans || {};

  // Compute remaining from raw Supabase data
  const isUnlimited = plan_id === "monthly" || plan_id === "premium";
  let remaining;
  if (isUnlimited) {
    remaining = -1;
  } else if (plan_id === "one_time") {
    remaining = subscription.token_balance || 0;
  } else {
    const dailyLimit = plan.daily_token_limit || 50000;
    remaining = Math.max(0, dailyLimit - (subscription.daily_tokens_used || 0));
  }

  let label, colorClass;
  if (remaining === -1) {
    label = "∞";
    colorClass = "tb-green";
  } else {
    const k = Math.round(remaining / 1000);
    label = k >= 1000 ? `${Math.round(k/1000)}M` : `${k}K`;
    const limit = plan_id === "one_time" ? 200000 : 50000;
    const pct = remaining / limit;
    colorClass = pct > 0.5 ? "tb-green" : pct > 0.25 ? "tb-yellow" : "tb-red";
  }

  return (
    <button className={`token-badge ${colorClass}`} onClick={onClick} title="שימוש בטוקנים">
      {label}
    </button>
  );
}

// ─── PricingModal ────────────────────────────────────────────

function PricingModal({ onClose, onSuccess, currentPlanId }) {
  const [plans, setPlans] = useState([]);
  const [loadingPlan, setLoadingPlan] = useState(null);
  const [needsPhone, setNeedsPhone] = useState(false);
  const [phoneInput, setPhoneInput] = useState("");
  const [pendingPlanId, setPendingPlanId] = useState(null);

  useEffect(() => {
    fetch("/api/plans").then(r => r.json()).then(setPlans).catch(() => {});
  }, []);

  // Check for payment=success in URL
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search.includes("payment=success")) {
      window.history.replaceState(null, "", window.location.pathname);
      onSuccess();
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function handleCheckout(planId) {
    console.log("[checkout-client] start, plan:", planId);
    setLoadingPlan(planId);
    try {
      const { supabase: sb } = await import("../lib/supabase");
      console.log("[checkout-client] supabase loaded:", !!sb);
      if (!sb) {
        alert("שגיאת הגדרות — נסה לרענן את הדף");
        setLoadingPlan(null);
        return;
      }

      // Check session via cookies — no localStorage needed
      const { data: { session } } = await sb.auth.getSession();
      console.log("[checkout-client] session:", !!session);
      if (!session) {
        setLoadingPlan(null);
        await sb.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: window.location.origin, queryParams: { prompt: "select_account" } },
        });
        return;
      }

      // Check if user has phone — if not, ask for it
      const { data: { user: u } } = await sb.auth.getUser();
      const hasPhone = !!(u?.user_metadata?.phone || u?.phone);
      console.log("[checkout-client] phone:", hasPhone, "proceeding to checkout");
      if (!hasPhone) {
        setPendingPlanId(planId);
        setNeedsPhone(true);
        setLoadingPlan(null);
        return;
      }

      await proceedToCheckout(planId);
    } catch (err) {
      console.error("[checkout-client] error:", err);
      alert("נראה שיש בעיה זמנית בחיבור. נסו שוב עוד רגע.");
      setLoadingPlan(null);
    }
  }

  async function handlePhoneSubmit() {
    const phone = phoneInput.replace(/[\s\-]/g, "");
    if (!/^0[0-9]{8,9}$/.test(phone)) {
      alert("יש להזין מספר טלפון ישראלי תקין");
      return;
    }
    setLoadingPlan(pendingPlanId);
    setNeedsPhone(false);
    try {
      const { supabase: sb } = await import("../lib/supabase");
      try { await sb.auth.updateUser({ data: { phone } }); } catch {}
      await proceedToCheckout(pendingPlanId);
    } catch (err) {
      console.error("[checkout-client] phone submit error:", err);
      alert("אופס, משהו לא עבד. נסו שוב עוד רגע.");
      setLoadingPlan(null);
    }
  }

  async function proceedToCheckout(planId) {
    console.log("[checkout-client] fetching /api/checkout...");
    const r = await fetch("/api/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ plan_id: planId }),
    });
    console.log("[checkout-client] response status:", r.status);
    let d;
    try { d = await r.json(); } catch { d = {}; }
    console.log("[checkout-client] response data:", d);
    if (d.paymentUrl) {
      console.log("[checkout-client] redirecting to payment...");
      window.location.href = d.paymentUrl;
      return;
    }
    const errMsg = d.error === "payment not configured"
      ? "מערכת התשלומים עדיין לא מוגדרת. נסה שוב מאוחר יותר."
      : "שגיאה ביצירת התשלום. נסה שוב.";
    alert(errMsg);
    setLoadingPlan(null);
  }

  const PLAN_ICONS = { free: "\u2014", one_time: "\u2736", monthly: "\u25CF", premium: "\u2726" };
  const PLAN_DESCS = {
    free: "50K טוקנים/יום",
    one_time: "200K טוקנים (עד שנגמר)",
    monthly: "ללא הגבלה — 30 ימים",
    premium: "Opus + תשובות ארוכות + agent",
  };

  return (
    <div className="pricing-overlay" onClick={loadingPlan ? undefined : onClose}>
      {loadingPlan && (
        <div className="checkout-loading-overlay">
          <div className="checkout-loading-box">
            <div className="checkout-loading-spinner" />
            <p>מעביר לדף תשלום מאובטח...</p>
          </div>
        </div>
      )}
      <div className="pricing-modal" onClick={e => e.stopPropagation()}>
        <button className="pricing-close" onClick={onClose}>✕</button>

        {needsPhone ? (
          <div className="phone-prompt">
            <h2 className="pricing-title">רגע לפני התשלום</h2>
            <p className="phone-prompt-desc">מספר הטלפון נדרש לצורך יצירת קישור תשלום מאובטח ושליחת אישור.</p>
            <input
              className="phone-prompt-input"
              type="tel"
              dir="ltr"
              placeholder="050-1234567"
              value={phoneInput}
              onChange={e => setPhoneInput(e.target.value)}
              onKeyDown={e => e.key === "Enter" && handlePhoneSubmit()}
              autoFocus
            />
            <div className="phone-prompt-actions">
              <button className="plan-btn" onClick={handlePhoneSubmit}>המשך לתשלום</button>
              <button className="phone-prompt-back" onClick={() => { setNeedsPhone(false); setPendingPlanId(null); }}>חזרה</button>
            </div>
          </div>
        ) : (
          <>
            <h2 className="pricing-title">בחר מסלול</h2>
            <div className="pricing-grid">
              {plans.map(p => (
                <div key={p.id} className={`plan-card ${p.id === "premium" ? "plan-featured" : ""}`}>
                  <div className="plan-icon">{PLAN_ICONS[p.id] || "\u25A0"}</div>
                  <div className="plan-name">{p.name}</div>
                  <div className="plan-price">
                    {p.price === 0 ? "חינם" : `${p.price / 100}₪`}
                    {p.period_days ? <span className="plan-period">/חודש</span> : null}
                  </div>
                  <div className="plan-desc">{PLAN_DESCS[p.id] || ""}</div>
                  {p.id === (currentPlanId || "free") ? (
                    <button className="plan-btn plan-btn-current" disabled>המסלול הנוכחי</button>
                  ) : (
                    <button
                      className={`plan-btn ${p.id === "premium" ? "plan-btn-premium" : ""}`}
                      onClick={() => handleCheckout(p.id)}
                      disabled={loadingPlan !== null}
                    >
                      {loadingPlan === p.id ? "מעבד..." : "שדרג"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function Chat({ rights, events, pendingChatPromptRef, onStageUpdate, initialHat, onBack }) {
  const { user, profile, userRights: chatUserRights, userMemory, chatSessions, saveSession, loadSession, deleteSession, saveMemory, legalCase, saveLegalCase, subscription, loadSubscription, refreshTokenBalance } = useUser();
  const [showPricing, setShowPricing] = useState(false);
  const [paymentSuccess, setPaymentSuccess] = useState(false);
  const [hat, setHat]         = useState(initialHat || "lawyer");
  const [msgs, setMsgs]       = useState([]);
  const [feedbackForIdx, setFeedbackForIdx] = useState(null);
  const [input, setInput]     = useState("");
  const [loading, setLoading] = useState(false);
  const [banner, setBanner]   = useState(true);
  const [userCity, setUserCity] = useState(null);
  const [attachment, setAttachment] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [typingText, setTypingText] = useState(null);
  const [placeholder, setPlaceholder] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [sessionId, setSessionId] = useState(null);
  const [showHistory, setShowHistory] = useState(false);
  const [loginHint, setLoginHint] = useState(false);
  const [featureConfig, setFeatureConfig] = useState([]);
  const [enabledFeatures, setEnabledFeatures] = useState({});
  const [showFeaturePanel, setShowFeaturePanel] = useState(false);
  const [taskQueue, setTaskQueue] = useState([]);
  const [taskPanelCollapsed, setTaskPanelCollapsed] = useState(true);
  const [showMagenTip, setShowMagenTip] = useState(true);
  const bottom = useRef(null);
  const fileRef = useRef(null);
  const cameraRef = useRef(null);
  const recognitionRef = useRef(null);
  const textareaRef = useRef(null);
  const hatCacheRef = useRef({}); // { [hatId]: { msgs, sessionId } }
  const activeHatRef = useRef(hat); // track current hat for async safety
  const msgQueueRef = useRef([]);
  const msgsRef = useRef(msgs);
  useEffect(() => { msgsRef.current = msgs; }, [msgs]);

  useEffect(() => {
    if (!showMagenTip) return;
    const t = setTimeout(() => setShowMagenTip(false), 8000);
    return () => clearTimeout(t);
  }, [showMagenTip]);

  const isPsycho = hat === "psycho";
  const warmedUpRef = useRef(false);

  // Load tasks from localStorage on mount
  useEffect(() => {
    try {
      const saved = localStorage.getItem("magen_task_queue");
      if (saved) setTaskQueue(JSON.parse(saved));
    } catch {}
  }, []);

  // Persist tasks to localStorage on change
  function updateTaskQueue(newTasks) {
    setTaskQueue(newTasks);
    try { localStorage.setItem("magen_task_queue", JSON.stringify(newTasks)); } catch {}
  }

  function addSuggestedTasks(tasks) {
    if (!tasks || tasks.length === 0) return;
    setTaskQueue(prev => {
      // Avoid adding duplicate tasks (same title)
      const existingTitles = new Set(prev.map(t => t.title));
      const newTasks = tasks.filter(t => !existingTitles.has(t.title));
      if (newTasks.length === 0) return prev;
      const updated = [...prev, ...newTasks];
      try { localStorage.setItem("magen_task_queue", JSON.stringify(updated)); } catch {}
      // Auto-expand panel when new tasks arrive
      setTaskPanelCollapsed(false);
      return updated;
    });
  }

  // Wake up V5 model container on Modal (fire-and-forget, once per session)
  function warmupV5() {
    if (warmedUpRef.current) return;
    warmedUpRef.current = true;
    fetch("/api/warmup", { method: "POST" }).catch(() => {});
  }

  // Handle payment=success redirect — reload subscription even if PricingModal is not mounted
  useEffect(() => {
    if (typeof window !== "undefined" && window.location.search.includes("payment=success")) {
      window.history.replaceState(null, "", window.location.pathname);
      loadSubscription();
      setPaymentSuccess(true);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Load feature pricing config
  useEffect(() => {
    fetch("/api/feature-pricing").then(r => r.json()).then(config => {
      setFeatureConfig(config);
      const defaults = {};
      config.forEach(f => { defaults[f.id] = f.always_on || f.enabled_by_default; });
      setEnabledFeatures(defaults);
    }).catch(() => {});
  }, []);

  const userPlan = subscription?.plan_id || "free";
  const estimatedCost = featureConfig
    .filter(f => enabledFeatures[f.id] && (f.always_on || f.plans.includes(userPlan)))
    .reduce((sum, f) => sum + f.estimated_tokens, 0);

  // Privacy banner fade out after 15s
  useEffect(() => {
    if (banner) {
      const t = setTimeout(() => setBanner(false), 15000);
      return () => clearTimeout(t);
    }
  }, [banner]);

  // Save current hat state & restore new hat state when switching
  function switchHat(newHat) {
    if (newHat === hat) return;
    // Save current hat conversation to cache
    hatCacheRef.current[hat] = { msgs, sessionId };
    // Restore or initialize new hat
    const cached = hatCacheRef.current[newHat];
    if (cached && cached.msgs.length > 1) {
      setMsgs(cached.msgs);
      setSessionId(cached.sessionId);
    } else {
      setMsgs([{ role: "assistant", content: HAT_GREETINGS[newHat] }]);
      setSessionId(null);
    }
    setLoading(false);
    setTypingText(null);
    setAttachment(null);
    setPlaceholder(getDefaultPlaceholder(newHat));
    activeHatRef.current = newHat;
    setHat(newHat);
  }

  // Initialize first hat greeting
  useEffect(() => {
    setMsgs([{ role: "assistant", content: HAT_GREETINGS[hat] }]);
    setPlaceholder(getDefaultPlaceholder(hat));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Handle pending chat prompt from LegalCaseView ("שאל את דן")
  useEffect(() => {
    if (pendingChatPromptRef?.current) {
      const prompt = pendingChatPromptRef.current;
      pendingChatPromptRef.current = null;
      if (hat !== "lawyer") switchHat("lawyer");
      setInput(prompt);
    }
  }); // eslint-disable-line react-hooks/exhaustive-deps

  function getDefaultPlaceholder(h) {
    switch(h) {
      case "lawyer": return "ספר לי על המצב שלך...";
      case "social": return "מה אתה צריך עזרה בו?";
      case "psycho": return "אפשר לכתוב, להקליט, או פשוט להגיד היי...";
      case "veteran": return "שאל אותי מה שרוצה...";
      case "events": return "מה מעניין אותך?";
      default: return "כתוב כאן...";
    }
  }

  // Update placeholder based on last AI message
  function extractPlaceholder(text) {
    if (!text) return null;
    // Find last question in the text
    const lines = text.split("\n").filter(l => l.trim());
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i].trim();
      if (line.endsWith("?")) {
        // Shorten if too long
        return line.length > 50 ? line.slice(0, 47) + "..." : line;
      }
    }
    return null;
  }

  const msgsContainerRef = useRef(null);
  useEffect(() => {
    const el = msgsContainerRef.current;
    if (!el) { bottom.current?.scrollIntoView({ behavior: "smooth" }); return; }
    // Auto-scroll only if user is near the bottom (within 150px)
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 150;
    if (nearBottom) bottom.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs, typingText]);

  // Auto-resize textarea
  useEffect(() => {
    if (textareaRef.current) {
      textareaRef.current.style.height = "auto";
      textareaRef.current.style.height = Math.min(textareaRef.current.scrollHeight, isPsycho ? 120 : 80) + "px";
    }
  }, [input, isPsycho]);

  // File handling
  function handleFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert("הקובץ גדול מדי (מקסימום 10MB)");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result.split(",")[1];
      const preview = file.type.startsWith("image/") ? reader.result : null;
      setAttachment({ base64, media_type: file.type, file_name: file.name, preview });
    };
    reader.readAsDataURL(file);
    e.target.value = "";
  }

  function handleDrop(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert("הקובץ גדול מדי (מקסימום 10MB)");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const base64 = reader.result.split(",")[1];
      const preview = file.type.startsWith("image/") ? reader.result : null;
      setAttachment({ base64, media_type: file.type, file_name: file.name, preview });
    };
    reader.readAsDataURL(file);
  }

  function handleDragOver(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(true);
  }

  function handleDragLeave(e) {
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
  }

  // Voice recording (Speech Recognition)
  function toggleRecording() {
    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      alert("הדפדפן שלך לא תומך בהקלטה קולית");
      return;
    }
    const recognition = new SR();
    recognition.lang = "he-IL";
    recognition.continuous = true;
    recognition.interimResults = true;
    recognitionRef.current = recognition;

    recognition.onresult = (e) => {
      let transcript = "";
      for (let i = 0; i < e.results.length; i++) {
        transcript += e.results[i][0].transcript;
      }
      setInput(transcript);
    };
    recognition.onerror = () => setIsRecording(false);
    recognition.onend = () => setIsRecording(false);
    recognition.start();
    setIsRecording(true);
  }

  // Typing animation for responses
  const animateTyping = useCallback((fullText, onDone) => {
    let i = 0;
    const words = fullText.split(/(\s+)/);
    let displayed = "";
    setTypingText("");

    const interval = setInterval(() => {
      if (i < words.length) {
        displayed += words[i];
        setTypingText(displayed);
        i++;
      } else {
        clearInterval(interval);
        setTypingText(null);
        onDone(fullText);
      }
    }, isPsycho ? 80 : 45); // Comfortable reading speed

    return () => clearInterval(interval);
  }, [isPsycho]);

  async function send() {
    if (!input.trim() && !attachment) return;
    const text = input.trim();
    const sendHat = hat;
    setInput("");

    if (isRecording) {
      recognitionRef.current?.stop();
      setIsRecording(false);
    }

    const userMsg = { role: "user", content: text, attachment: attachment ? { preview: attachment.preview, file_name: attachment.file_name, media_type: attachment.media_type } : null };
    const currentAttachment = attachment;
    setAttachment(null);

    if (loading || typingText !== null) {
      msgQueueRef.current.push({ text, attachment: currentAttachment, hat: sendHat });
      setMsgs(m => [...m, userMsg]);
      return;
    }

    const newMsgs = [...msgs, userMsg];
    setMsgs(newMsgs);
    setLoading(true);
    doSendToAPI(text, currentAttachment, sendHat, newMsgs);
  }

  async function doSendToAPI(text, currentAttachment, sendHat, newMsgs) {
    try {
      const payload = {
        messages: newMsgs.map(m => ({ role: m.role, content: m.content })),
        hat: sendHat,
        rights,
        enabledFeatures: featureConfig.filter(f => enabledFeatures[f.id]).map(f => f.id),
      };

      if (sendHat === "events") {
        payload.events = events;
        if (userCity) payload.userCity = userCity;
      }

      if (currentAttachment) {
        payload.attachment = {
          base64: currentAttachment.base64,
          media_type: currentAttachment.media_type,
          file_name: currentAttachment.file_name,
        };
        payload.lastMessageText = text;
      }

      if (user && profile) {
        payload.userProfile = {
          name: profile.name,
          city: profile.city,
          claim_status: profile.claim_status,
          claim_stage: profile.claim_stage,
          disability_percent: profile.disability_percent,
          interests: profile.interests,
        };
      }

      // Send memory for context
      if (user && userMemory.length > 0) {
        payload.memory = userMemory;
      }

      // Send rights status for smart detection
      if (user && Object.keys(chatUserRights).length > 0) {
        payload.userRightsStatus = chatUserRights;
      }

      // Send legal case context
      if (user && legalCase) {
        payload.legalCase = {
          stage: legalCase.stage,
          injury_types: legalCase.injury_types || (legalCase.injury_type ? [legalCase.injury_type] : []),
          committee_date: legalCase.committee_date,
          disability_percent: legalCase.disability_percent,
          representative_name: legalCase.representative_name,
          representative_org: legalCase.representative_org,
        };
      }

      // Request memory extraction and title generation
      if (user) {
        payload.extractMemory = newMsgs.length >= 4;
        payload.generateTitle = !sessionId && newMsgs.length >= 2;
      }

      // Auth is handled via cookies — no Bearer token needed
      const headers = { "Content-Type": "application/json" };

      const r = await fetch("/api/chat", {
        method: "POST", headers,
        body: JSON.stringify(payload),
      });

      // Handle 400 — message too long: restore input for editing
      if (r.status === 400) {
        const d = await r.json();
        if (d.reply?.includes("ארוכה מדי")) {
          setInput(text); // restore so user can edit
          setAttachment(currentAttachment); // restore attachment
          setMsgs(msgs); // remove the user message we just added
          setMsgs(m => m.slice(0, -1));
          setLoading(false);
          setMsgs(m => [...m, { role: "assistant", content: "ההודעה ארוכה מדי — נסה לקצר קצת ושלח שוב. הטקסט נשמר כדי שתוכל לערוך." }]);
          processQueue();
          return;
        }
      }

      // Handle 402 — tokens exhausted
      if (r.status === 402) {
        const d = await r.json();
        setMsgs(m => [...m, { role: "assistant", content: d.reply || "נגמרו הטוקנים. שדרג את המסלול כדי להמשיך." }]);
        setLoading(false);
        setShowPricing(true);
        processQueue();
        return;
      }

      let d;
      try { d = await r.json(); } catch { d = { reply: "שגיאה בתשובה מהשרת." }; }
      if (!r.ok && !d.reply) d.reply = "אופס, נתקלנו בתקלה זמנית. אנחנו עובדים על זה — נסו שוב עוד כמה דקות.";
      let reply = d.reply || "אופס, משהו השתבש. נסו שוב עוד רגע.";

      // Update token balance from response
      if (d.tokenInfo) refreshTokenBalance(d.tokenInfo);

      // Show soft upgrade nudge when tokens are very low or exhausted
      if (d.showUpgrade || (d.tokenInfo && !d.tokenInfo.unlimited && d.tokenInfo.remaining >= 0 && d.tokenInfo.remaining < 5000)) {
        reply += "\n\n---\n💡 נגמר השימוש היומי? אפשר לשדרג כדי להמשיך בלי הגבלה.";
      }

      // Stage detection — parse [STAGE_UPDATE:X] from reply
      const stageMatch = reply.match(/\[STAGE_UPDATE:([A-Z_]+)\]/);
      if (stageMatch && onStageUpdate) {
        reply = reply.replace(/\[STAGE_UPDATE:[A-Z_]+\]/, "").trim();
        onStageUpdate(stageMatch[1]);
      }

      // Submission ref detection — parse [SUBMISSION_REF:X] from reply
      const refMatch = reply.match(/\[SUBMISSION_REF:(\S+)\]/);
      if (refMatch) {
        reply = reply.replace(/\[SUBMISSION_REF:\S+\]/, "").trim();
        const refNumber = refMatch[1];
        // Save reference number to legal case notes if user is logged in
        if (user && legalCase) {
          const existingNotes = legalCase.notes || "";
          const refNote = `מספר פנייה: ${refNumber} (${new Date().toLocaleDateString("he-IL")})`;
          if (!existingNotes.includes(refNumber)) {
            saveLegalCase({ notes: existingNotes ? existingNotes + "\n" + refNote : refNote });
          }
        }
      }

      // Medical injury extraction — parse ---injury--- blocks
      const injuryMatch = reply.match(/---injury---\s*\n?(.*?)\n?---סוף injury---/s);
      if (injuryMatch && user) {
        try {
          const injuryData = JSON.parse(injuryMatch[1].trim());
          reply = reply.replace(/---injury---\s*\n?.*?\n?---סוף injury---/s, "").trim();
          // Save injury via API (auth via cookies)
          fetch("/api/medical-summary", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(injuryData),
          }).catch(() => {});
        } catch {}
      }

      // Medical event extraction — parse ---medical_event--- blocks
      const medEvtMatch = reply.match(/---medical_event---\s*\n?(.*?)\n?---סוף medical_event---/s);
      if (medEvtMatch && user) {
        try {
          const evtData = JSON.parse(medEvtMatch[1].trim());
          reply = reply.replace(/---medical_event---\s*\n?.*?\n?---סוף medical_event---/s, "").trim();
          // Save medical event via API (auth via cookies)
          fetch("/api/medical-events", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(evtData),
          }).catch(() => {});
        } catch {}
      }

      // Save extracted memory
      if (d.extractedMemory && d.extractedMemory.length > 0) {
        saveMemory(d.extractedMemory);
      }

      // Add suggested tasks to queue
      if (d.suggestedTasks && d.suggestedTasks.length > 0) {
        addSuggestedTasks(d.suggestedTasks);
      }

      // Update placeholder from reply
      const newPh = extractPlaceholder(reply);
      if (newPh) setPlaceholder(newPh);

      const generatedTitle = d.sessionTitle;

      // If user switched hat while waiting, save response to cache instead
      if (activeHatRef.current !== sendHat) {
        const cachedMsgs = hatCacheRef.current[sendHat]?.msgs || newMsgs;
        hatCacheRef.current[sendHat] = {
          msgs: [...cachedMsgs, { role: "assistant", content: reply }],
          sessionId: hatCacheRef.current[sendHat]?.sessionId || null,
        };
        setLoading(false);
        processQueue();
        return;
      }

      // Typing animation
      setLoading(false);
      const responseLogId = d._logId || null;
      const responseCanDeep = d.canDeepAnswer === true && !deepAnswer;
      animateTyping(reply, (finalText) => {
        setMsgs(m => {
          const updated = [...m, { role: "assistant", content: finalText, logId: responseLogId, canDeepAnswer: responseCanDeep }];
          // Maybe ask for feedback (random sampling, with cooldown)
          if (responseLogId && shouldShowFeedback()) {
            setFeedbackForIdx(updated.length - 1);
          }
          // Show login hint for non-logged-in users
          if (!user && updated.length <= 3 && !loginHint) {
            setLoginHint(true);
            setTimeout(() => setLoginHint(false), 6000);
          }
          // Auto-save session (localStorage for anonymous, Supabase for logged-in)
          if (updated.length >= 3) {
            const sessData = {
              id: sessionId || undefined,
              hat: sendHat,
              title: generatedTitle || (sessionId ? undefined : text.slice(0, 40)),
              messages: updated.map(msg => ({ role: msg.role, content: msg.content })),
            };
            saveSession(sessData).then(saved => {
              if (saved && !sessionId) setSessionId(saved.id);
            });
          }
          // Update hat cache
          hatCacheRef.current[sendHat] = { msgs: updated, sessionId };
          return updated;
        });
        processQueue();
      });
    } catch (err) {
      console.error("Chat send error:", err);
      if (activeHatRef.current === sendHat) {
        setMsgs(m => [...m, { role: "assistant", content: "נראה שיש בעיה זמנית בחיבור. נסו שוב עוד רגע. נסה שוב." }]);
      }
      setLoading(false);
      processQueue();
    }
  }

  function processQueue() {
    if (msgQueueRef.current.length === 0) return;
    const next = msgQueueRef.current.shift();
    setTimeout(() => {
      const currentMsgs = msgsRef.current;
      setLoading(true);
      doSendToAPI(next.text, next.attachment, next.hat, currentMsgs);
    }, 150);
  }

  async function handleDeepAnswer(msgIndex) {
    // Find the user message that preceded this assistant message
    const userMsg = msgs.slice(0, msgIndex).reverse().find(m => m.role === "user");
    if (!userMsg || loading) return;

    // Remove canDeepAnswer flag from the message
    setMsgs(m => m.map((msg, i) => i === msgIndex ? { ...msg, canDeepAnswer: false } : msg));
    setLoading(true);

    try {
      const payload = {
        messages: msgs.slice(0, msgIndex + 1).map(m => ({ role: m.role, content: m.content })),
        hat,
        rights,
        enabledFeatures: featureConfig.filter(f => enabledFeatures[f.id]).map(f => f.id),
        deepAnswer: true,
        sessionId,
      };

      if (user && profile) {
        payload.userProfile = {
          name: profile.name, city: profile.city,
          disability_percent: profile.disability_percent,
        };
      }

      const r = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      let d;
      try { d = await r.json(); } catch { d = { reply: "אופס, משהו השתבש. נסו שוב עוד רגע." }; }
      if (!r.ok && !d.reply) d.reply = "אופס, נתקלנו בתקלה זמנית. אנחנו עובדים על זה — נסו שוב עוד כמה דקות.";

      if (d.tokenInfo) refreshTokenBalance(d.tokenInfo);

      const deepReply = d.reply || "אופס, משהו השתבש. נסו שוב עוד רגע.";
      const deepLogId = d._logId || null;

      setLoading(false);
      animateTyping(deepReply, (finalText) => {
        setMsgs(m => [...m, { role: "assistant", content: finalText, logId: deepLogId, isDeepAnswer: true }]);
      });
    } catch {
      setMsgs(m => [...m, { role: "assistant", content: "נראה שיש בעיה זמנית בחיבור. נסו שוב עוד רגע." }]);
      setLoading(false);
    }
  }

  async function handleLoadSession(sid) {
    const sess = await loadSession(sid);
    if (sess) {
      // Save current hat cache before switching
      hatCacheRef.current[hat] = { msgs, sessionId };
      activeHatRef.current = sess.hat;
      setHat(sess.hat);
      setMsgs(sess.messages || []);
      setSessionId(sess.id);
      setShowHistory(false);
    }
  }

  function handleNewChat() {
    setSessionId(null);
    const greetings = {
      lawyer: "היי, אני דן\n\nאני לא עו\"ד, אבל כנראה שאוכל לעזור לך בכל עניין מול משרד הביטחון.\n\nאיפה הדברים עומדים אצלך?",
      social: "היי, אני מיכל\n\nאני מכירה את כל הבלגן הבירוקרטי מבפנים, ואלווה אותך.\n\nמה הכי לוחץ עליך עכשיו?",
      psycho: "היי, אני אורי\n\nהכל כאן סודי — אף אחד לא רואה את השיחה.\n\nמה עובר עליך?",
      veteran: "היי, אני רועי\n\nעברתי את כל הדרך — ועדות, ערעורים, בירוקרטיה. אשמח לשתף ממה שלמדתי.\n\nאיפה אתה עומד?",
      events: "היי, אני שירה\n\nיש אירועים, סדנאות, טיולים — הרבה בחינם.\n\nבאיזה אזור אתה? מה מעניין אותך?",
    };
    setMsgs([{ role: "assistant", content: greetings[hat] }]);
    setShowHistory(false);
  }

  const curHat = HATS.find(h => h.id === hat);
  const hatSessions = chatSessions.filter(s => s.hat === hat);

  return (
    <div className={`chat-outer ${isPsycho ? "psycho-mode" : ""}`}>
      {/* Privacy banner — fades out */}
      {banner && (
        <div className="privacy-banner">
          <span className="prv-icon">{"\u25CF"}</span>
          <span>השיחה הזו <strong>אנונימית לגמרי</strong>. אתה לא צריך להזדהות, ומה שתספר כאן נשאר ביניכם.</span>
          <button className="prv-close" onClick={() => setBanner(false)}>✕</button>
        </div>
      )}

      {/* Hat selector — in psycho mode, moves to corner */}
      <div className={`hat-row ${isPsycho && msgs.length > 1 ? "hat-row-mini" : ""}`} data-tour="hats">
        {onBack && !(isPsycho && msgs.length > 1) && <button className="back-welcome-btn" onClick={onBack} title="חזרה לבחירת יועץ">←</button>}
        {!(isPsycho && msgs.length > 1) && <span className="hat-label">דבר עם:</span>}
        {HATS.map(h => (
          <button key={h.id} className={`hat-btn ${hat===h.id?"active":""} ${h.id==="events"?"hat-events":""} ${h.id==="magen"?"hat-magen":""}`} onClick={() => { switchHat(h.id); if (h.id === "magen") setShowMagenTip(false); }} title={h.desc}>
            <span className="hat-icon">{h.emoji}</span>
            <span className="hat-name">{h.label}</span>
            {h.id === "magen" && showMagenTip && (
              <span className="magen-tip-balloon" onClick={(e) => { e.stopPropagation(); setShowMagenTip(false); }}>
                הכי מקיף אבל הכי יקר. לשאלה ממוקדת — נסה תחום ספציפי
              </span>
            )}
          </button>
        ))}
      </div>

      {/* City selector for events hat */}
      {hat === "events" && (
        <div className="city-row">
          {["תל אביב","ירושלים","חיפה","באר שבע","כלל הארץ"].map(c => (
            <button key={c} className={`city-btn ${userCity===c?"active":""}`} onClick={() => setUserCity(userCity===c?null:c)}>
              {c}
            </button>
          ))}
        </div>
      )}

      {/* Chat window + Task Queue */}
      <div className={`chat-with-tasks ${taskQueue.length > 0 ? "has-tasks" : ""}`}>
      <div className={`chat-wrap ${isPsycho ? "chat-wrap-full" : ""}`}>
        <div className="chat-hdr">
          <div className="chat-hdr-top">
            <div className="chat-ava">{curHat.emoji}</div>
            <div className="chat-hdr-info">
              <div className="chat-name">{curHat.name}</div>
              <div className="chat-sub-row">
                <span className="chat-sub">{curHat.desc}</span>
                {/* Token panel removed — clean UX */}
              </div>
            </div>
            {subscription && <TokenBadge subscription={subscription} onClick={() => setShowPricing(true)} />}
            <div className="chat-online">● מחובר</div>
            {user && (
              <button className="chat-history-btn" onClick={() => setShowHistory(!showHistory)} title="היסטוריית שיחות">
                {showHistory ? "\u2715" : "\u2630"}
              </button>
            )}
          </div>
          {false && (
            <div className="feature-ledger">{/* Feature panel disabled — clean UX */}
            </div>
          )}
        </div>

        {/* Login hint toast */}
        {loginHint && (
          <div className="login-hint-toast">
            התחבר כדי לשמור שיחות ולהמשיך מאיפה שהפסקת
          </div>
        )}

        {/* History drawer */}
        {showHistory && (
          <div className="chat-history">
            <div className="history-header">
              <span>שיחות קודמות</span>
              <button className="history-new-btn" onClick={handleNewChat}>+ שיחה חדשה</button>
            </div>
            {hatSessions.length === 0 ? (
              <div className="history-empty">אין שיחות קודמות</div>
            ) : (
              <div className="history-list">
                {hatSessions.map(s => (
                  <div key={s.id} className={`history-item ${sessionId === s.id ? "active" : ""}`}>
                    <button className="history-item-btn" onClick={() => handleLoadSession(s.id)}>
                      <span className="history-title">{s.title || "שיחה ללא כותרת"}</span>
                      <span className="history-date">{new Date(s.updated_at).toLocaleDateString("he-IL")}</span>
                    </button>
                    <button className="history-delete" onClick={() => deleteSession(s.id)} title="מחק">✕</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <div className={`chat-msgs${isDragging ? " chat-msgs-dragover" : ""}`} ref={msgsContainerRef} onDrop={handleDrop} onDragOver={handleDragOver} onDragLeave={handleDragLeave} onClick={e => { if (!e.target.closest("button, a, input, textarea, [role='button'], .msg")) textareaRef.current?.focus(); }}>
          {msgs.map((m, i) => (
            <Fragment key={i}>
              <div className={`msg ${m.role}`}>
                {m.role === "assistant" && <div className="msg-ava">{curHat.emoji}</div>}
                <div className="bubble">
                  {m.attachment && m.role === "user" && (
                    <div className="msg-attachment">
                      {m.attachment.preview ? (
                        <img src={m.attachment.preview} alt="" className="msg-attach-img"/>
                      ) : (
                        <div className="msg-attach-file">{m.attachment.file_name}</div>
                      )}
                    </div>
                  )}
                  {m.role === "assistant" ? <ChatBubbleContent text={m.content}/> : m.content}
                </div>
              </div>
              {m.role === "assistant" && m.canDeepAnswer && !loading && (
                <button className="deep-answer-btn" onClick={() => handleDeepAnswer(i)}>
                  <span className="deep-answer-icon">✦</span> תשובה מעמיקה יותר
                </button>
              )}
              {m.role === "assistant" && m.isDeepAnswer && (
                <div className="deep-answer-badge">✦ תשובה מעמיקה</div>
              )}
              {feedbackForIdx === i && m.role === "assistant" && m.logId && (
                <FeedbackWidget chatLogId={m.logId} onClose={() => setFeedbackForIdx(null)} />
              )}
            </Fragment>
          ))}
          {/* Typing animation message */}
          {typingText !== null && (
            <div className="msg assistant">
              <div className="msg-ava">{curHat.emoji}</div>
              <div className="bubble">{typingText}<span className="typing-cursor">|</span></div>
            </div>
          )}
          {loading && typingText === null && (
            <div className="msg assistant">
              <div className="msg-ava">{curHat.emoji}</div>
              <div className="bubble typing"><span/><span/><span/></div>
            </div>
          )}
          <div ref={bottom}/>
        </div>

        {/* Attachment preview */}
        {attachment && (
          <div className="attachment-preview">
            {attachment.preview ? (
              <img src={attachment.preview} alt="" className="attach-thumb"/>
            ) : (
              <span className="attach-file-name">{attachment.file_name}</span>
            )}
            <button className="attach-remove" onClick={() => setAttachment(null)}>✕</button>
          </div>
        )}

        <div className="chat-inp-row chat-input-area">
          {/* Attach button */}
          <button className="attach-btn" onClick={() => fileRef.current?.click()} title="צרף קובץ">{"\u2795"}</button>
          <input ref={fileRef} type="file" accept="image/*,.pdf" style={{display:"none"}} onChange={handleFile}/>
          {/* Camera button — mobile only */}
          <button className="camera-btn" onClick={() => cameraRef.current?.click()} title="צלם">{"\u25CB"}</button>
          <input ref={cameraRef} type="file" accept="image/*" capture="environment" style={{display:"none"}} onChange={handleFile}/>
          {/* Voice button for psycho */}
          {isPsycho && (
            <button className={`voice-btn ${isRecording?"recording":""}`} onClick={toggleRecording} title={isRecording?"הפסק הקלטה":"הקלט"}>
              {isRecording ? "\u25A0" : "\u25CF"}
            </button>
          )}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={e => setInput(e.target.value)}
            onFocus={warmupV5}
            onKeyDown={e => { if (e.key==="Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
            placeholder={placeholder}
            className={`chat-inp ${isPsycho ? "chat-inp-multi" : ""}`}
            rows={1}
            autoFocus
          />
          <button onClick={send} disabled={!input.trim() && !attachment} className="chat-send">←</button>
        </div>
      </div>
      {taskQueue.length > 0 && (
        <TaskQueue
          tasks={taskQueue}
          onUpdateTasks={updateTaskQueue}
          collapsed={taskPanelCollapsed}
          onToggleCollapse={() => setTaskPanelCollapsed(p => !p)}
        />
      )}
      </div>

      <p className="chat-disclaimer">השימוש במגן הוא על אחריות המשתמש בלבד. המידע אינו מהווה ייעוץ משפטי, רפואי או מקצועי ואינו מחליף פנייה לגורם מוסמך.</p>

      {showPricing && <PricingModal currentPlanId={subscription?.plan_id} onClose={() => setShowPricing(false)} onSuccess={() => { setShowPricing(false); setPaymentSuccess(true); loadSubscription(); }} />}
      {paymentSuccess && (
        <div className="payment-success-overlay" onClick={() => setPaymentSuccess(false)}>
          <div className="payment-success-card" onClick={e => e.stopPropagation()}>
            <div className="payment-success-icon">&#10003;</div>
            <h3>התשלום התקבל בהצלחה</h3>
            <p>תודה רבה על האמון. המסלול שלך שודרג והפיצ'רים המתקדמים זמינים עכשיו.</p>
            <p className="payment-success-sub">חשבונית תשלח למייל שלך בדקות הקרובות.</p>
            <button className="payment-success-btn" onClick={() => setPaymentSuccess(false)}>מעולה, בואו נתחיל</button>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── StageUpdateToast ──────────────────────────────────────

const STAGE_LABELS_MAP = {
  NOT_STARTED: "טרם התחיל", GATHERING_DOCUMENTS: "איסוף מסמכים",
  CLAIM_FILED: "תביעה הוגשה", COMMITTEE_SCHEDULED: "ועדה נקבעה",
  COMMITTEE_PREPARATION: "הכנה לוועדה", COMMITTEE_COMPLETED: "ועדה הסתיימה",
  DECISION_RECEIVED: "התקבלה החלטה", APPEAL_CONSIDERATION: "שקילת ערעור",
  APPEAL_FILED: "ערעור הוגש", RIGHTS_FULFILLMENT: "מימוש זכויות",
};

function StageUpdateToast({ stageId, onDismiss }) {
  const { saveLegalCase, legalCase } = useUser();
  if (!stageId || !legalCase) return null;

  async function handleUpdate() {
    await saveLegalCase({ stage: stageId });
    onDismiss();
  }

  return (
    <div className="stage-toast">
      <div className="stage-toast-content">
        <span>עדכון שלב: <strong>{STAGE_LABELS_MAP[stageId]}</strong></span>
        <div className="stage-toast-btns">
          <button className="stage-toast-yes" onClick={handleUpdate}>עדכן</button>
          <button className="stage-toast-no" onClick={onDismiss}>לא עכשיו</button>
        </div>
      </div>
    </div>
  );
}

// ─── LegalCaseView ──────────────────────────────────────────

function LegalCaseView({ legalStages, committeePrepData, injuryProfiles, onAskDan, setView, setChatHat }) {
  const { user, legalCase, caseReminders, saveLegalCase, dismissReminder, signInWithGoogle } = useUser();
  const [wizardStep, setWizardStep] = useState(0);
  const [wizardData, setWizardData] = useState({ injury_types: [], stage: "NOT_STARTED", committee_date: "", representative_name: "", representative_phone: "", representative_org: "" });
  const [editMode, setEditMode] = useState(false);
  const [editData, setEditData] = useState({});
  const [prepChecked, setPrepChecked] = useState({});

  // Load prep checklist from localStorage
  useEffect(() => {
    if (legalCase?.id) {
      try {
        const saved = localStorage.getItem(`magen-prep-${legalCase.id}`);
        if (saved) setPrepChecked(JSON.parse(saved));
      } catch {}
    }
  }, [legalCase?.id]);

  function togglePrepTask(taskId) {
    setPrepChecked(prev => {
      const next = { ...prev, [taskId]: !prev[taskId] };
      if (legalCase?.id) {
        try { localStorage.setItem(`magen-prep-${legalCase.id}`, JSON.stringify(next)); } catch {}
      }
      return next;
    });
  }

  // Not logged in
  if (!user) {
    return (
      <div className="case-section">
        <div className="pg-hdr">
          <h1>התיק שלי</h1>
          <p>ליווי אישי בתהליך המשפטי</p>
        </div>
        <div className="case-login-prompt">
          <div className="case-login-icon">{"\u2696"}</div>
          <p>התחבר כדי לנהל את התיק המשפטי שלך</p>
          <button className="auth-btn google" onClick={signInWithGoogle}>
            <span>G</span> התחבר עם Google
          </button>
        </div>
      </div>
    );
  }

  // No case — creation wizard
  if (!legalCase) {
    const INJURY_OPTIONS = [
      { id: "orthopedic", label: "אורתופדית", icon: "🦴" },
      { id: "neurological", label: "נוירולוגית", icon: "🧠" },
      { id: "ptsd", label: "פוסט-טראומה", icon: "💜" },
      { id: "hearing", label: "שמיעה/טינטון", icon: "👂" },
      { id: "internal", label: "פנימית", icon: "🫁" },
      { id: "other", label: "אחר", icon: "+" },
    ];

    async function handleWizardSubmit() {
      const fields = { ...wizardData };
      if (!fields.committee_date) delete fields.committee_date;
      if (!fields.representative_name) delete fields.representative_name;
      if (!fields.representative_phone) delete fields.representative_phone;
      if (!fields.representative_org) delete fields.representative_org;
      await saveLegalCase(fields);
    }

    return (
      <div className="case-section">
        <div className="pg-hdr">
          <h1>התיק שלי</h1>
          <p>בוא נפתח תיק ונתחיל ללוות אותך</p>
        </div>
        <div className="case-wizard">
          {wizardStep === 0 && (
            <div className="wizard-step">
              <h3>מה סוגי הפגיעה? (אפשר לבחור כמה)</h3>
              <div className="wizard-options">
                {INJURY_OPTIONS.map(o => (
                  <button key={o.id} className={`wizard-opt ${wizardData.injury_types.includes(o.id) ? "selected" : ""}`}
                    onClick={() => setWizardData(d => ({
                      ...d,
                      injury_types: d.injury_types.includes(o.id)
                        ? d.injury_types.filter(t => t !== o.id)
                        : [...d.injury_types, o.id]
                    }))}>
                    <span className="wizard-opt-icon">{o.icon}</span>
                    <span>{o.label}</span>
                  </button>
                ))}
              </div>
              <button className="wizard-next" disabled={wizardData.injury_types.length === 0} onClick={() => setWizardStep(1)}>המשך →</button>
            </div>
          )}
          {wizardStep === 1 && (
            <div className="wizard-step">
              <h3>באיזה שלב אתה?</h3>
              <div className="wizard-stages">
                {legalStages.map(s => (
                  <button key={s.id} className={`wizard-stage ${wizardData.stage === s.id ? "selected" : ""}`}
                    onClick={() => setWizardData(d => ({ ...d, stage: s.id }))}>
                    <span className="wizard-stage-icon">{s.icon}</span>
                    <div>
                      <div className="wizard-stage-label">{s.label}</div>
                      <div className="wizard-stage-desc">{s.description}</div>
                    </div>
                  </button>
                ))}
              </div>
              <div className="wizard-nav">
                <button className="wizard-back" onClick={() => setWizardStep(0)}>← חזור</button>
                <button className="wizard-next" onClick={() => setWizardStep(2)}>המשך →</button>
              </div>
            </div>
          )}
          {wizardStep === 2 && (
            <div className="wizard-step">
              <h3>פרטים נוספים (אופציונלי)</h3>
              <label className="wizard-field">
                <span>תאריך ועדה (אם נקבע)</span>
                <input type="date" value={wizardData.committee_date} onChange={e => setWizardData(d => ({ ...d, committee_date: e.target.value }))} />
              </label>
              <label className="wizard-field">
                <span>שם המייצג</span>
                <input type="text" placeholder="עו״ד / ארגון" value={wizardData.representative_name} onChange={e => setWizardData(d => ({ ...d, representative_name: e.target.value }))} />
              </label>
              <label className="wizard-field">
                <span>טלפון המייצג</span>
                <input type="tel" placeholder="050-0000000" value={wizardData.representative_phone} onChange={e => setWizardData(d => ({ ...d, representative_phone: e.target.value }))} />
              </label>
              <label className="wizard-field">
                <span>ארגון מייצג</span>
                <input type="text" placeholder="ארגון נכי צה״ל / אחר" value={wizardData.representative_org} onChange={e => setWizardData(d => ({ ...d, representative_org: e.target.value }))} />
              </label>
              <div className="wizard-nav">
                <button className="wizard-back" onClick={() => setWizardStep(1)}>← חזור</button>
                <button className="wizard-next wizard-submit" onClick={handleWizardSubmit}>פתח תיק</button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- Case exists — show dashboard ---
  const currentStage = legalStages.find(s => s.id === legalCase.stage) || legalStages[0];
  const currentStageIdx = legalStages.findIndex(s => s.id === legalCase.stage);

  // Committee countdown
  let daysToCommittee = null;
  if (legalCase.committee_date) {
    const today = new Date(); today.setHours(0,0,0,0);
    const cd = new Date(legalCase.committee_date + "T00:00:00");
    daysToCommittee = Math.round((cd - today) / 86400000);
  }

  // Current prep phase
  let currentPrepPhase = null;
  if (daysToCommittee !== null && daysToCommittee >= -30 && daysToCommittee <= 21) {
    for (const phase of committeePrepData.phases) {
      if (daysToCommittee <= phase.daysRange[0] && daysToCommittee >= phase.daysRange[1]) {
        currentPrepPhase = phase;
        break;
      }
    }
    // If between phases, show the closest applicable
    if (!currentPrepPhase && daysToCommittee >= 0) {
      currentPrepPhase = committeePrepData.phases.find(p => daysToCommittee <= p.daysRange[0]) || committeePrepData.phases[0];
    }
    if (!currentPrepPhase && daysToCommittee < 0) {
      currentPrepPhase = committeePrepData.phases[committeePrepData.phases.length - 1];
    }
  }

  // Injury profiles (multiple)
  const activeInjuryTypes = legalCase.injury_types || (legalCase.injury_type ? [legalCase.injury_type] : []);
  const activeInjuryProfiles = activeInjuryTypes
    .map(t => ({ type: t, ...(injuryProfiles[t] || {}) }))
    .filter(p => p.label);

  // Edit modal
  async function handleEditSave() {
    await saveLegalCase(editData);
    setEditMode(false);
  }

  function openEdit() {
    setEditData({
      stage: legalCase.stage,
      injury_types: legalCase.injury_types || (legalCase.injury_type ? [legalCase.injury_type] : []),
      committee_date: legalCase.committee_date || "",
      disability_percent: legalCase.disability_percent ?? "",
      representative_name: legalCase.representative_name || "",
      representative_phone: legalCase.representative_phone || "",
      representative_org: legalCase.representative_org || "",
      notes: legalCase.notes || "",
    });
    setEditMode(true);
  }

  return (
    <div className="case-section">
      <div className="pg-hdr">
        <h1>התיק שלי</h1>
        <p>ליווי אישי בתהליך המשפטי</p>
      </div>

      {/* Proactive next step */}
      <div className="next-step-card">
        <div className="next-step-label">השלב הבא שלך</div>
        <div className="next-step-content">
          <div className="next-step-text">{currentStage?.nextAction || "ספר לי על המצב שלך בצ'אט ואני אמליץ"}</div>
          <button className="next-step-btn" onClick={() => {
            const prompt = `אני בשלב "${currentStage?.label || "תביעה הוגשה"}". ${currentStage?.nextAction || ""}. עזור לי להתקדם לשלב הבא.`;
            onAskDan(prompt);
          }}>
            בוא נתקדם ביחד
          </button>
        </div>
      </div>

      {/* Timeline */}
      <div className="stage-timeline">
        {legalStages.map((s, i) => (
          <div key={s.id} className={`stage-node ${i === currentStageIdx ? "active" : ""} ${i < currentStageIdx ? "done" : ""}`}>
            <div className="stage-circle">{s.icon}</div>
            <div className="stage-label">{s.label}</div>
          </div>
        ))}
      </div>

      {/* Current stage info */}
      <div className="case-card">
        <div className="case-card-header">
          <span className="case-card-icon">{currentStage.icon}</span>
          <div>
            <h3>{currentStage.label}</h3>
            <p className="case-card-desc">{currentStage.description}</p>
          </div>
        </div>
        <div className="case-next-action">
          <strong>הצעד הבא:</strong> {currentStage.nextAction}
        </div>
      </div>

      {/* Countdown */}
      {daysToCommittee !== null && daysToCommittee >= 0 && (
        <div className="countdown-card">
          <div className="countdown-number">{daysToCommittee}</div>
          <div className="countdown-text">ימים לוועדה</div>
          <div className="countdown-date">{formatDate(legalCase.committee_date)}</div>
        </div>
      )}
      {daysToCommittee !== null && daysToCommittee < 0 && daysToCommittee >= -30 && (
        <div className="countdown-card countdown-past">
          <div className="countdown-number">{Math.abs(daysToCommittee)}</div>
          <div className="countdown-text">ימים אחרי הוועדה</div>
        </div>
      )}

      {/* Medical summary — embedded mini view */}
      <div className="case-medical-embed">
        <div className="case-section-label">תקציר רפואי</div>
        <MedicalSummaryView />
      </div>

      {/* Prep Checklist */}
      {currentPrepPhase && (
        <div className="prep-section">
          <h3 className="prep-title">{currentPrepPhase.label} — הכנה לוועדה</h3>
          <p className="prep-desc">{currentPrepPhase.description}</p>
          <div className="prep-tasks">
            {currentPrepPhase.tasks.map(task => (
              <div key={task.id} className={`prep-task ${prepChecked[task.id] ? "checked" : ""}`}>
                <label className="prep-check-label">
                  <input type="checkbox" checked={!!prepChecked[task.id]} onChange={() => togglePrepTask(task.id)} />
                  <span className="prep-task-title">{task.title}</span>
                </label>
                <p className="prep-task-desc">{task.description}</p>
                <button className="prep-ask-btn" onClick={() => onAskDan(task.aiHelpPrompt)}>שאל את דן →</button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Injury Tips */}
      {activeInjuryProfiles.length > 0 && activeInjuryProfiles.map(ip => (
        <div className="injury-tips" key={ip.type}>
          <h3>טיפים — פגיעה {ip.label}</h3>
          <div className="tip-boxes">
            <div className="tip-box">
              <h4>טיפים חשובים</h4>
              <ul>{ip.tips.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
            <div className="tip-box tip-box-warn">
              <h4>טעויות נפוצות — להימנע!</h4>
              <ul>{ip.commonMistakes.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
            <div className="tip-box">
              <h4>בדיקות רלוונטיות</h4>
              <ul>{ip.relevantTests.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
            <div className="tip-box">
              <h4>רופאים מומלצים</h4>
              <ul>{ip.keyDoctors.map((t, i) => <li key={i}>{t}</li>)}</ul>
            </div>
          </div>
        </div>
      ))}

      {/* Reminders */}
      {caseReminders.length > 0 && (
        <div className="case-reminders">
          <h3>תזכורות</h3>
          {caseReminders.map(r => (
            <div key={r.id} className="reminder-card">
              <div className="reminder-header">
                <span className="reminder-type">{r.type === "committee_prep" ? "\u{1F4CB}" : r.type === "deadline" ? "\u23F0" : r.type === "tip" ? "\u{1F4A1}" : r.type === "encouragement" ? "\u{1F4AA}" : "\u{1F4CC}"}</span>
                <strong>{r.title}</strong>
                <button className="reminder-dismiss" onClick={() => dismissReminder(r.id)}>✕</button>
              </div>
              <p>{r.body}</p>
            </div>
          ))}
        </div>
      )}

      {/* Edit button */}
      <button className="case-edit-btn" onClick={openEdit}>עריכת פרטי התיק</button>

      {/* Edit Modal */}
      {editMode && (
        <div className="case-modal-overlay" onClick={() => setEditMode(false)}>
          <div className="case-modal" onClick={e => e.stopPropagation()}>
            <h3>עריכת תיק</h3>
            <label className="wizard-field">
              <span>שלב נוכחי</span>
              <select value={editData.stage} onChange={e => setEditData(d => ({ ...d, stage: e.target.value }))}>
                {legalStages.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
              </select>
            </label>
            <div className="wizard-field">
              <span>סוגי פגיעה</span>
              <div className="edit-injury-grid">
                {[
                  { id: "orthopedic", label: "אורתופדית" },
                  { id: "neurological", label: "נוירולוגית" },
                  { id: "ptsd", label: "פוסט-טראומה" },
                  { id: "hearing", label: "שמיעה/טינטון" },
                  { id: "internal", label: "פנימית" },
                  { id: "other", label: "אחר" },
                ].map(o => (
                  <label key={o.id} className={`edit-injury-opt ${(editData.injury_types || []).includes(o.id) ? "selected" : ""}`}>
                    <input type="checkbox" checked={(editData.injury_types || []).includes(o.id)} onChange={() => setEditData(d => ({
                      ...d,
                      injury_types: (d.injury_types || []).includes(o.id)
                        ? (d.injury_types || []).filter(t => t !== o.id)
                        : [...(d.injury_types || []), o.id]
                    }))} />
                    {o.label}
                  </label>
                ))}
              </div>
            </div>
            <label className="wizard-field">
              <span>תאריך ועדה</span>
              <input type="date" value={editData.committee_date} onChange={e => setEditData(d => ({ ...d, committee_date: e.target.value }))} />
            </label>
            <label className="wizard-field">
              <span>אחוזי נכות</span>
              <input type="number" min="0" max="100" value={editData.disability_percent} onChange={e => setEditData(d => ({ ...d, disability_percent: e.target.value ? parseInt(e.target.value) : "" }))} />
            </label>
            <label className="wizard-field">
              <span>שם המייצג</span>
              <input type="text" value={editData.representative_name} onChange={e => setEditData(d => ({ ...d, representative_name: e.target.value }))} />
            </label>
            <label className="wizard-field">
              <span>טלפון המייצג</span>
              <input type="tel" value={editData.representative_phone} onChange={e => setEditData(d => ({ ...d, representative_phone: e.target.value }))} />
            </label>
            <label className="wizard-field">
              <span>ארגון מייצג</span>
              <input type="text" value={editData.representative_org} onChange={e => setEditData(d => ({ ...d, representative_org: e.target.value }))} />
            </label>
            <label className="wizard-field">
              <span>הערות</span>
              <textarea value={editData.notes} onChange={e => setEditData(d => ({ ...d, notes: e.target.value }))} rows={3} />
            </label>
            <div className="wizard-nav">
              <button className="wizard-back" onClick={() => setEditMode(false)}>ביטול</button>
              <button className="wizard-next wizard-submit" onClick={handleEditSave}>שמור</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// ─── MedicalSummaryView ─────────────────────────────────────

function MedicalSummaryView() {
  const { user } = useUser();
  const [data, setData] = useState({ injuries: [], events: [], legalCase: null, profile: null, eligibleRights: [], userInjuryTypes: [] });
  const [loading, setLoading] = useState(true);

  async function fetchData() {
    if (!user) return;
    setLoading(true);
    try {
      const r = await fetch("/api/medical-summary");
      if (r.ok) {
        const d = await r.json();
        setData(d);
      }
    } catch (e) { console.error("Medical summary fetch error:", e); }
    setLoading(false);
  }

  useEffect(() => { fetchData(); }, [user]);

  if (!user) {
    return (
      <div style={{ padding: 40, textAlign: "center", color: "var(--text-secondary)" }}>
        <div style={{ fontSize: 28, marginBottom: 16, opacity: 0.3, color: "var(--accent-primary)" }}>{"\u271A"}</div>
        <div style={{ fontSize: 15, fontWeight: 600, color: "var(--text-primary)", marginBottom: 8 }}>תקציר רפואי</div>
        <div style={{ fontSize: 13 }}>יש להתחבר כדי לצפות בתקציר הרפואי</div>
      </div>
    );
  }

  return <MagenMedicalSummary injuries={data.injuries} events={data.events} legalCase={data.legalCase} profile={data.profile} eligibleRights={data.eligibleRights} loading={loading} onRefresh={fetchData} />;
}

// ─── Main ──────────────────────────────────────────────────

export default function Home({ rights, updates, events, legalStages, committeePrepData, injuryProfiles }) {
  const { userRights: homeUserRights } = useUser();
  const [view,      setView]      = useState("chat");
  const [chatHat,   setChatHat]   = useState(null);
  const pendingChatPromptRef = useRef(null);
  const [menuOpen,  setMenuOpen]  = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [showPricingGlobal, setShowPricingGlobal] = useState(false);
  const [showPortalAgent, setShowPortalAgent] = useState(false);
  const [showBrowserAgent, setShowBrowserAgent] = useState(false);
  const [browserAgentTask, setBrowserAgentTask] = useState("");
  const [showAgentChoice, setShowAgentChoice] = useState(false);
  const [showTour, setShowTour] = useState(false);
  const [showConsent, setShowConsent] = useState(false);

  // Show tour + consent banner on first visit
  useEffect(() => {
    try {
      if (!localStorage.getItem("magen-tour-done") && localStorage.getItem("magen-consent")) setShowTour(true);
      if (!localStorage.getItem("magen-consent")) setShowConsent(true);
    } catch {}
  }, []);

  // Listen for agent open events (from sidebar popup or chat)
  useEffect(() => {
    const handler = () => setShowPortalAgent(true);
    const baHandler = (e) => {
      const taskDetail = e.detail?.task || "";
      if (taskDetail) {
        setBrowserAgentTask(taskDetail);
        setShowBrowserAgent(true);
      } else {
        setShowAgentChoice(true);
      }
    };
    window.addEventListener("open-portal-agent", handler);
    window.addEventListener("open-browser-agent", baHandler);
    return () => { window.removeEventListener("open-portal-agent", handler); window.removeEventListener("open-browser-agent", baHandler); };
  }, []);
  const [openId,    setOpenId]    = useState(null);
  const [rCat,      setRCat]      = useState("הכל");
  const [rSearch,   setRSearch]   = useState("");
  const [eCity,     setECity]     = useState("הכל");
  const [eCat,      setECat]      = useState("הכל");
  const [eOrg,      setEOrg]      = useState("הכל");
  const [showPast,  setShowPast]  = useState(false);
  const [rStatusFilter, setRStatusFilter] = useState("all"); // "all" or "not_started"
  const [stageToast, setStageToast] = useState(null);

  const today = new Date().toISOString().split("T")[0];

  // Organizers that actually have events
  const orgCounts = {};
  events.forEach(e => { if (e.organizer) orgCounts[e.organizer] = (orgCounts[e.organizer]||0)+1; });
  const activeOrgs = ORGANIZERS.filter(o => o === "הכל" || orgCounts[o]);

  const filteredRights = rights
    .filter(r => rCat === "הכל" || r.category === rCat)
    .filter(r => !rSearch || r.title.includes(rSearch) || r.summary.includes(rSearch))
    .filter(r => rStatusFilter === "all" || !homeUserRights[r.id] || homeUserRights[r.id] === "not_started")
    .sort((a,b) => ({high:0,medium:1,low:2}[a.urgency] - {high:0,medium:1,low:2}[b.urgency]));

  const filteredEvents = events
    .filter(e => eCity === "הכל" || e.city === eCity || e.city === "כלל הארץ")
    .filter(e => eCat  === "הכל" || e.category === eCat)
    .filter(e => eOrg  === "הכל" || e.organizer === eOrg)
    .filter(e => showPast ? true : e.date >= today)
    .sort((a,b) => a.date.localeCompare(b.date));

  const upcomingCount = events.filter(e => e.date >= today).length;

  function showUnstartedRights() {
    setView("rights");
    setRStatusFilter("not_started");
    setRCat("הכל");
    setRSearch("");
  }

  const NAV = [
    { id:"chat", group:"main",    icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>', label:"שיחה" },
    { id:"case", group:"main",    icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><polyline points="9 12 11 14 15 10"/></svg>', label:"התיק שלי" },
    { id:"medical", group:"main", icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19.5 12.572l-7.5 7.428l-7.5-7.428a5 5 0 1 1 7.5-6.566a5 5 0 1 1 7.5 6.572z"/><line x1="12" y1="10" x2="12" y2="16"/><line x1="9" y1="13" x2="15" y2="13"/></svg>', label:"תקציר רפואי" },
    { id:"rights", group:"main",  icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="M9 12l2 2 4-4"/></svg>', label:"זכויות" },
    { id:"tips", group:"more",    icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>', label:"צעדים ראשונים" },
    { id:"events",  icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>', label:"אירועים", badge: upcomingCount||null },
    { id:"knowledge", group:"more", icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7V17h8v-2.3A7 7 0 0 0 12 2z"/></svg>', label:"חכמת ותיקים" },
    { id:"updates", group:"more", icon:'<svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>', label:"עדכונים", badge: updates.length||null },
  ];

  const NAV_GROUPS = [{ id:"main", label:"השירותים שלי" }, { id:"more", label:"מידע וקהילה" }];

  // SVG favicon (shield)
  const faviconSvg = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="0.5" y2="1"><stop offset="0%" stop-color="#3b82f6"/><stop offset="100%" stop-color="#1e40af"/></linearGradient></defs><path d="M32 4 L56 14 L56 30 C56 44 46 54 32 60 C18 54 8 44 8 30 L8 14 Z" fill="url(#g)"/><path d="M32 8 L52 16 L52 30 C52 42 44 51 32 56 C20 51 12 42 12 30 L12 16 Z" fill="none" stroke="rgba(255,255,255,0.35)" stroke-width="1.5"/></svg>`)}`;

  return (
    <>
      <Head>
        <title>שיט.קום — זכויות פצועי צה״ל</title>
        <meta name="viewport" content="width=device-width,initial-scale=1"/>
        <meta name="description" content="מרכז זכויות, אירועים ויועץ AI לפצועי צה״ל"/>
        <link rel="icon" href={faviconSvg} type="image/svg+xml"/>
        <meta name="color-scheme" content="light dark"/>
        <meta name="theme-color" content="#f3f6fb" media="(prefers-color-scheme: light)"/>
        <meta name="theme-color" content="#0b1220" media="(prefers-color-scheme: dark)"/>
        <link rel="preconnect" href="https://fonts.googleapis.com"/>
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous"/>
        <link href="https://fonts.googleapis.com/css2?family=Heebo:wght@400;500;700;800;900&family=IBM+Plex+Mono:wght@400;500;600&display=swap" rel="stylesheet"/>
        <script dangerouslySetInnerHTML={{ __html: `try{var p=JSON.parse(localStorage.getItem('magen-a11y')||'{}');if(p.theme==='light'||p.theme==='dark'){document.documentElement.setAttribute('data-theme',p.theme);}}catch(e){}` }}/>
      </Head>

      <div className="root" dir="rtl">

        {/* ── Mobile Header ── */}
        <div className="mobile-header">
          <div className="logo-icon-row">
            <svg className="logo-svg" viewBox="0 0 36 36" width="24" height="24">
              <defs><linearGradient id="mlg" x1="0" y1="0" x2="0.5" y2="1"><stop offset="0%" className="logo-stop-a"/><stop offset="100%" className="logo-stop-b"/></linearGradient></defs>
              <path d="M18 2 L32 8 L32 17 C32 25 26 31 18 34 C10 31 4 25 4 17 L4 8 Z" fill="url(#mlg)"/>
              <path d="M18 4.5 L30 10 L30 17 C30 24 25 29.5 18 32 C11 29.5 6 24 6 17 L6 10 Z" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="0.8"/>
            </svg>
            <div className="logo-main">שיט<span className="logo-en">.קום</span></div>
          </div>
          <button className="hamburger-btn" onClick={() => setMenuOpen(true)} aria-label="פתח תפריט">
            <span/><span/><span/>
          </button>
        </div>

        {/* ── Mobile Overlay ── */}
        {menuOpen && <div className="mobile-overlay" onClick={() => setMenuOpen(false)}/>}

        {/* ── Mobile Side Menu ── */}
        <div className={`mobile-menu ${menuOpen ? "open" : ""}`}>
          <button className="mobile-menu-close" onClick={() => setMenuOpen(false)}>✕</button>
          <nav className="mobile-nav">
            {NAV.map(n => (
              <button key={n.id} className={`nav-btn ${view===n.id?"active":""}`} onClick={() => { setView(n.id); setMenuOpen(false); }}>
                <span className="nav-icon" dangerouslySetInnerHTML={{ __html: n.icon }}/>
                <span className="nav-lbl">{n.label}</span>
                {n.badge ? <span className="nav-badge">{n.badge}</span> : null}
              </button>
            ))}
          </nav>
          <div className="mobile-menu-profile">
            <SidebarProfile rights={rights} onShowUnstarted={showUnstartedRights} />
          </div>
          <div className="mobile-menu-footer">
            <a href="tel:*6500" className="hotline">מוקד פצועים <strong>*6500</strong></a>
            <a href="tel:*8944" className="hotline red">נפש אחת <strong>*8944</strong></a>
            <a href="https://shikum.mod.gov.il" target="_blank" rel="noopener noreferrer" className="hotline personal-area">האזור האישי שלי</a>
            <a href="https://mod.gov.il/" target="_blank" rel="noopener noreferrer" className="hotline">אגף השיקום</a>
            <button className="hotline feedback-btn" onClick={() => { setFeedbackOpen(true); setMenuOpen(false); }}>רעיונות לשימור/שיפור?</button>
            <button className="hotline terms-link" onClick={() => { setView("terms"); setMenuOpen(false); }}>תנאי שימוש</button>
          </div>
        </div>

        {/* ── Sidebar (desktop) — labeled navigation ── */}
        <aside className="sidebar">
          <div className="sb-brand">
            <svg className="logo-svg" viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
              <defs><linearGradient id="lg" x1="0" y1="0" x2="0.5" y2="1"><stop offset="0%" className="logo-stop-a"/><stop offset="100%" className="logo-stop-b"/></linearGradient></defs>
              <path d="M18 2 L32 8 L32 17 C32 25 26 31 18 34 C10 31 4 25 4 17 L4 8 Z" fill="url(#lg)"/>
              <path d="M18 4.5 L30 10 L30 17 C30 24 25 29.5 18 32 C11 29.5 6 24 6 17 L6 10 Z" fill="none" stroke="rgba(255,255,255,0.2)" strokeWidth="0.8"/>
            </svg>
            <div className="sb-brand-text">
              <div className="sb-brand-name">שיט.קום</div>
              <div className="sb-brand-tag">מרכז זכויות לפצועי צה״ל</div>
            </div>
          </div>

          <nav aria-label="ניווט ראשי">
            {NAV_GROUPS.map(g => (
              <div className="nav-group" key={g.id}>
                <div className="nav-group-label">{g.label}</div>
                {NAV.filter(n => n.group === g.id).map(n => (
                  <button key={n.id} className={`nav-btn ${view===n.id?"active":""}`} onClick={()=>setView(n.id)} data-tooltip={n.label} data-tour={n.id} aria-current={view===n.id ? "page" : undefined}>
                    <span className="nav-icon" dangerouslySetInnerHTML={{ __html: n.icon }}/>
                    <span className="nav-lbl">{n.label}</span>
                    {n.badge ? <><span className="nav-badge">{n.badge}</span><span className="nav-badge-dot"/></> : null}
                  </button>
                ))}
              </div>
            ))}
          </nav>

          <div className="sb-help">
            <a href="tel:*6500" className="sb-help-row green" data-tooltip="מוקד פצועים *6500">
              <span className="sb-help-icon" dangerouslySetInnerHTML={{ __html: ICON_PHONE }}/>
              <span className="sb-help-text">מוקד פצועים <strong>*6500</strong></span>
            </a>
            <a href="tel:*8944" className="sb-help-row red" data-tooltip="נפש אחת *8944">
              <span className="sb-help-icon" dangerouslySetInnerHTML={{ __html: ICON_HEART }}/>
              <span className="sb-help-text">נפש אחת <strong>*8944</strong></span>
            </a>
            <button className="sb-help-row" data-tooltip="רעיונות לשיפור" onClick={() => setFeedbackOpen(true)}>
              <span className="sb-help-icon" dangerouslySetInnerHTML={{ __html: ICON_MAIL }}/>
              <span className="sb-help-text">רעיונות לשיפור</span>
            </button>
            <button className="sb-help-row whatsapp" data-tooltip="המשך בוואטסאפ" onClick={() => window.dispatchEvent(new Event("open-whatsapp-modal"))}>
              <span className="sb-help-icon" dangerouslySetInnerHTML={{ __html: ICON_WA }}/>
              <span className="sb-help-text">המשך בוואטסאפ</span>
            </button>
          </div>

          <div className="sb-user">
            <SidebarProfile mini rights={rights} onShowUnstarted={showUnstartedRights} onFeedback={() => setFeedbackOpen(true)} onTerms={() => setView("terms")} onProfile={() => setView("profile")} onUpgrade={() => setShowPricingGlobal(true)} />
          </div>
        </aside>

        {/* ── Main ── */}
        <main className="main">

          {/* PROFILE */}
          {view==="profile" && <ProfileView rights={rights} onNavigateToRight={(rightId) => {
            setView("rights");
            setRStatusFilter("all");
            if (rightId) setOpenId(rightId);
          }} />}

          {/* TIPS */}
          {view==="tips" && <TipsView />}

          {/* TERMS */}
          {view==="terms" && <TermsView />}

          {/* RIGHTS */}
          {view==="rights" && <>
            <div className="pg-hdr">
              <h1>זכויות והטבות</h1>
              <p>{rights.length} זכויות מרכזיות • מתעדכן אוטומטית</p>
            </div>
            {rStatusFilter === "not_started" && (
              <div className="filter-banner">
                מציג רק זכויות שטרם בדקת
                <button className="filter-banner-clear" onClick={() => setRStatusFilter("all")}>הצג הכל ✕</button>
              </div>
            )}
            <div className="filters">
              <input value={rSearch} onChange={e=>setRSearch(e.target.value)} placeholder="חיפוש זכות..." className="srch"/>
              <div className="chips">
                {RCATS.map(c=><button key={c} className={`chip ${rCat===c?"on":""}`} onClick={()=>setRCat(c)}>{c}</button>)}
              </div>
            </div>
            <div className="stack">
              {filteredRights.map(r=>(
                <RightCard key={r.id} r={r} open={openId===r.id} onToggle={()=>setOpenId(openId===r.id?null:r.id)}/>
              ))}
              {!filteredRights.length && <div className="empty">לא נמצאו תוצאות</div>}
            </div>
          </>}

          {/* EVENTS */}
          {view==="events" && <>
            <div className="pg-hdr">
              <h1>אירועים וסדנאות</h1>
              <p>{upcomingCount} אירועים קרובים • כל בתי הלוחם</p>
            </div>

            {/* Organizer legend */}
            <div className="org-legend">
              {activeOrgs.map(o => {
                const s = o === "הכל" ? null : ORG_COLORS[o];
                return (
                  <button key={o}
                    className={`org-chip ${eOrg===o?"on":""}`}
                    style={eOrg===o && s ? { color: s.color, borderColor: s.color, background: s.bg } : {}}
                    onClick={()=>setEOrg(o)}>
                    {o !== "הכל" && s && <span className="org-dot" style={{ background: s.color }}/>}
                    {o}
                    {o !== "הכל" && orgCounts[o] ? <span className="org-count">{orgCounts[o]}</span> : null}
                  </button>
                );
              })}
            </div>

            <div className="filters">
              <div className="chips">
                {CITIES.map(c=><button key={c} className={`chip ${eCity===c?"on":""}`} onClick={()=>setECity(c)}>{c}</button>)}
              </div>
              <div className="chips" style={{marginTop:6}}>
                {ECATS.map(c=><button key={c} className={`chip ${eCat===c?"on":""}`} onClick={()=>setECat(c)}>{c}</button>)}
              </div>
              <label className="past-toggle">
                <input type="checkbox" checked={showPast} onChange={e=>setShowPast(e.target.checked)}/> הצג אירועים שעברו
              </label>
            </div>

            <div className="ev-grid">
              {filteredEvents.map(e=><EventCard key={e.id} ev={e}/>)}
              {!filteredEvents.length && <div className="empty">אין אירועים קרובים לסינון זה</div>}
            </div>
          </>}

          {/* KNOWLEDGE */}
          {view==="knowledge" && <KnowledgeView onAskAbout={(topic) => { setChatHat("magen"); pendingChatPromptRef.current = topic; setView("chat"); }} />}

          {/* UPDATES */}
          {view==="updates" && <>
            <div className="pg-hdr">
              <h1>עדכונים שוטפים</h1>
              <p>נסרקים אוטומטית פעמיים ביום</p>
            </div>
            {updates.length===0
              ? <div className="empty-state"><div className="empty-icon">◎</div><p>הסוכן יתחיל לאסוף עדכונים בקרוב.</p></div>
              : <div className="stack">
                  {updates.map((u,i)=>(
                    <div key={i} className={`update-card ${u.urgency||"low"}`}>
                      <div className="upd-top">
                        <span className="badge urg-badge" style={{ color: URGENCY[u.urgency||"low"].color, background: URGENCY[u.urgency||"low"].bg }}>{URGENCY[u.urgency||"low"].label}</span>
                        <span className="upd-date">{u.date}</span>
                      </div>
                      <h3>{u.title}</h3>
                      <p>{u.content}</p>
                      {u.link && <a href={u.link} target="_blank" rel="noopener noreferrer" className="ext-link">קרא עוד →</a>}
                    </div>
                  ))}
                </div>
            }
          </>}

          {/* CHAT */}
          {/* CASE */}
          {/* MEDICAL SUMMARY */}
          {view==="medical" && <>
            <div className="pg-hdr">
              <h1>תקציר רפואי</h1>
              <p>מפת פגיעות, חישוב נכות וציר זמן</p>
            </div>
            <MedicalSummaryView />
          </>}

          {view==="case" && <LegalCaseView
            legalStages={legalStages}
            committeePrepData={committeePrepData}
            injuryProfiles={injuryProfiles}
            onAskDan={(prompt) => { pendingChatPromptRef.current = prompt; setView("chat"); }}
            setView={setView}
            setChatHat={setChatHat}
          />}

          {view==="chat" && <>
            {chatHat === null && !pendingChatPromptRef.current ? (
              <>
                <WelcomeScreen onSelect={(hatId) => setChatHat(hatId)} onNavigate={(v) => setView(v)} />
              </>
            ) : (
              <>
                <div className="pg-hdr">
                  <p style={{color:"var(--stone-400)",fontSize:13}}>שיחה פרטית ומאובטחת</p>
                </div>
                <Chat rights={rights} events={events} pendingChatPromptRef={pendingChatPromptRef} initialHat={chatHat || "magen"} onBack={() => setChatHat(null)} onStageUpdate={(stageId) => {
                  setStageToast(stageId);
                }}/>
              </>
            )}
          </>}

        </main>
      </div>

      <ProfileSettingsPanel />
      <FeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <StageUpdateToast stageId={stageToast} onDismiss={() => setStageToast(null)} />
      <AuthToast />

      <style jsx global>{`
        :root {
          color-scheme: light;
          /* Neutral scale — cool slate */
          --n-0:#ffffff; --n-50:#f8fafc; --n-100:#f1f5f9; --n-200:#e2e8f0; --n-300:#cbd5e1;
          --n-400:#94a3b8; --n-500:#64748b; --n-600:#475569; --n-700:#334155; --n-800:#1e293b;
          --n-900:#0f172a; --n-950:#020617;
          /* Brand — professional blue + service green */
          --primary-900:#1e3a8a; --primary-700:#1e40af; --primary-600:#2563eb; --primary-500:#3b82f6;
          --primary-400:#60a5fa; --primary-300:#93c5fd; --primary-100:#dbeafe; --primary-50:#eff6ff;
          --green-800:#166534; --green-700:#15803d; --green-600:#16a34a; --green-500:#22c55e; --green-100:#dcfce7;
          /* Semantic surfaces */
          --bg-primary:#f3f6fb; --bg-elevated:#ffffff; --bg-surface:#e9eef6; --bg-overlay:rgba(15,23,42,.55);
          --surface-deep:#eef2f8; --surface-card:#ffffff; --surface-input:#ffffff; --surface-hover:#f1f5f9;
          /* Semantic text */
          --text-primary:#0f172a; --text-secondary:#475569; --text-muted:#5b6b82;
          --text-on-accent:#ffffff; --text-inverse:#ffffff; --overlay-ink:#0f172a;
          /* Borders & accent */
          --border-default:#cbd5e1; --border-subtle:#e2e8f0; --border-accent:#2563eb;
          --accent-primary:#1e40af; --accent-hover:#1e3a8a; --accent-secondary:#15803d; --accent-soft:#dbeafe;
          --link-color:#1d4ed8; --link-hover:#1e3a8a; --focus-ring:#2563eb;
          /* Status */
          --status-urgent:#b91c1c; --status-warning:#b45309; --status-info:#1d4ed8;
          --status-success:#15803d; --status-success-light:#16a34a; --status-muted:#64748b;
          /* Category accents (AA on white) */
          --cat-blue:#1d4ed8; --cat-purple:#6d28d9; --cat-pink:#be185d; --cat-cyan:#0e7490; --cat-orange:#c2410c;
          /* Elevation */
          --shadow-sm:0 1px 2px rgba(15,23,42,.05), 0 1px 3px rgba(15,23,42,.08);
          --shadow-md:0 4px 12px rgba(15,23,42,.08), 0 2px 4px rgba(15,23,42,.05);
          --shadow-lg:0 12px 32px rgba(15,23,42,.14), 0 4px 8px rgba(15,23,42,.06);
          /* Legacy aliases — kept so every existing rule re-skins automatically.
             The scale is luminance-ordered (950 = page background … 50 = strongest text). */
          --stone-950:#f3f6fb; --stone-900:#ffffff; --stone-800:#eef2f8; --stone-700:#cbd5e1;
          --stone-600:#5b6b82; --stone-500:#64748b; --stone-400:#475569; --stone-300:#334155;
          --stone-200:#1e293b; --stone-100:#0f172a; --stone-50:#0f172a;
          --copper-600:#1e3a8a; --copper-500:#1e40af; --copper-400:#2563eb; --copper-100:#dbeafe;
          --olive-700:#15803d; --olive-600:#16a34a; --olive-400:#15803d; --olive-100:#dcfce7;

          /* Motion tokens */
          --ease-out-expo: cubic-bezier(0.16, 1, 0.3, 1);
          --ease-out-quad: cubic-bezier(0.25, 0.46, 0.45, 0.94);
          --ease-in-out: cubic-bezier(0.65, 0, 0.35, 1);
          --duration-fast: 0.15s;
          --duration-normal: 0.3s;
          --duration-slow: 0.5s;
        }
        @media (prefers-color-scheme: dark) {
          :root:not([data-theme="light"]) {
          color-scheme: dark;
          --bg-primary:#0b1220; --bg-elevated:#111a2c; --bg-surface:#1a2538; --bg-overlay:rgba(2,6,23,.75);
          --surface-deep:#0d1526; --surface-card:#131c2e; --surface-input:#0f1728; --surface-hover:#1a2538;
          --text-primary:#e6edf7; --text-secondary:#a9b7cc; --text-muted:#8391a8;
          --text-on-accent:#0b1220; --text-inverse:#0b1220; --overlay-ink:#ffffff;
          --border-default:#263449; --border-subtle:rgba(38,52,73,.6); --border-accent:#60a5fa;
          --accent-primary:#60a5fa; --accent-hover:#93c5fd; --accent-secondary:#4ade80; --accent-soft:#1e3a8a;
          --link-color:#93c5fd; --link-hover:#bfdbfe; --focus-ring:#93c5fd;
          --status-urgent:#f87171; --status-warning:#fbbf24; --status-info:#60a5fa;
          --status-success:#4ade80; --status-success-light:#34d399; --status-muted:#8391a8;
          --cat-blue:#60a5fa; --cat-purple:#a78bfa; --cat-pink:#f472b6; --cat-cyan:#22d3ee; --cat-orange:#fb923c;
          --shadow-sm:0 1px 2px rgba(0,0,0,.3), 0 1px 3px rgba(0,0,0,.25);
          --shadow-md:0 4px 12px rgba(0,0,0,.35), 0 2px 4px rgba(0,0,0,.25);
          --shadow-lg:0 12px 32px rgba(0,0,0,.5), 0 4px 8px rgba(0,0,0,.3);
          --stone-950:#070d18; --stone-900:#0b1220; --stone-800:#131c2e; --stone-700:#263449;
          --stone-600:#8391a8; --stone-500:#64748b; --stone-400:#a9b7cc; --stone-300:#cbd5e1;
          --stone-200:#e6edf7; --stone-100:#f1f5f9; --stone-50:#f8fafc;
          --copper-600:#3b82f6; --copper-500:#60a5fa; --copper-400:#93c5fd; --copper-100:#1e3a8a;
          --olive-700:#22c55e; --olive-600:#4ade80; --olive-400:#86efac; --olive-100:#14532d;
          }
        }
        :root[data-theme="dark"] {
          color-scheme: dark;
          --bg-primary:#0b1220; --bg-elevated:#111a2c; --bg-surface:#1a2538; --bg-overlay:rgba(2,6,23,.75);
          --surface-deep:#0d1526; --surface-card:#131c2e; --surface-input:#0f1728; --surface-hover:#1a2538;
          --text-primary:#e6edf7; --text-secondary:#a9b7cc; --text-muted:#8391a8;
          --text-on-accent:#0b1220; --text-inverse:#0b1220; --overlay-ink:#ffffff;
          --border-default:#263449; --border-subtle:rgba(38,52,73,.6); --border-accent:#60a5fa;
          --accent-primary:#60a5fa; --accent-hover:#93c5fd; --accent-secondary:#4ade80; --accent-soft:#1e3a8a;
          --link-color:#93c5fd; --link-hover:#bfdbfe; --focus-ring:#93c5fd;
          --status-urgent:#f87171; --status-warning:#fbbf24; --status-info:#60a5fa;
          --status-success:#4ade80; --status-success-light:#34d399; --status-muted:#8391a8;
          --cat-blue:#60a5fa; --cat-purple:#a78bfa; --cat-pink:#f472b6; --cat-cyan:#22d3ee; --cat-orange:#fb923c;
          --shadow-sm:0 1px 2px rgba(0,0,0,.3), 0 1px 3px rgba(0,0,0,.25);
          --shadow-md:0 4px 12px rgba(0,0,0,.35), 0 2px 4px rgba(0,0,0,.25);
          --shadow-lg:0 12px 32px rgba(0,0,0,.5), 0 4px 8px rgba(0,0,0,.3);
          --stone-950:#070d18; --stone-900:#0b1220; --stone-800:#131c2e; --stone-700:#263449;
          --stone-600:#8391a8; --stone-500:#64748b; --stone-400:#a9b7cc; --stone-300:#cbd5e1;
          --stone-200:#e6edf7; --stone-100:#f1f5f9; --stone-50:#f8fafc;
          --copper-600:#3b82f6; --copper-500:#60a5fa; --copper-400:#93c5fd; --copper-100:#1e3a8a;
          --olive-700:#22c55e; --olive-600:#4ade80; --olive-400:#86efac; --olive-100:#14532d;
        }
        @media (prefers-reduced-motion: reduce) {
          *, *::before, *::after {
            animation-duration: 0.01ms !important;
            animation-iteration-count: 1 !important;
            transition-duration: 0.01ms !important;
            scroll-behavior: auto !important;
          }
        }
        *,*::before,*::after { box-sizing:border-box; margin:0; padding:0; }
        html { -webkit-text-size-adjust:100%; }
        body {
          background:var(--bg-primary); color:var(--text-primary);
          font-family:'Heebo',system-ui,sans-serif; font-size:16px; line-height:1.6;
          -webkit-font-smoothing:antialiased; text-rendering:optimizeLegibility;
        }
        button, input, select, textarea { font-family:inherit; }
        input[type=checkbox], input[type=radio] { width:18px; height:18px; accent-color:var(--accent-primary); cursor:pointer; }
        img, svg, video { max-width:100%; }
        ::selection { background:var(--accent-soft); color:var(--text-primary); }
        *:focus-visible { outline:3px solid var(--focus-ring); outline-offset:3px; border-radius:4px; }
        * { scrollbar-width:thin; scrollbar-color:var(--border-default) transparent; }
        *::-webkit-scrollbar { width:8px; height:8px; }
        *::-webkit-scrollbar-track { background:transparent; }
        *::-webkit-scrollbar-thumb { background:var(--border-default); border-radius:4px; }
        *::-webkit-scrollbar-thumb:hover { background:var(--stone-600); }

        /* ── Layout ── */
        .root { display:flex; min-height:100vh; }

        /* ── Sidebar (mini — icons only) ── */
        .sidebar {
          width:72px; flex-shrink:0; background:var(--bg-elevated); border-left:1px solid var(--border-default);
          display:flex; flex-direction:column; align-items:center; padding:20px 10px;
          position:sticky; top:0; height:100vh; overflow:visible; z-index:100;
        }
        .logo-mini { margin-bottom:20px; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:4px; }
        .logo-mini-text { font-size:9px; font-weight:700; color:var(--copper-600); letter-spacing:.5px; }
        .logo-icon-row { display:flex; align-items:center; gap:10px; }
        .logo-svg { flex-shrink:0; }
        .logo-stop-a { stop-color:var(--primary-500); }
        .logo-stop-b { stop-color:var(--primary-700); }
        .logo-main { font-size:30px; font-weight:900; color:var(--copper-600); letter-spacing:-1px; line-height:1; }
        .logo-en { font-size:11px; font-weight:700; color:var(--text-secondary); letter-spacing:.5px; margin-right:8px; vertical-align:middle; }
        .logo-sub { font-size:10.5px; color:var(--text-secondary); margin-top:6px; letter-spacing:.5px; }
        nav { display:flex; flex-direction:column; gap:4px; flex:1; align-items:center; }
        .nav-btn {
          position:relative; width:44px; height:44px; display:flex; align-items:center; justify-content:center;
          border-radius:10px; border:none; background:transparent; color:var(--text-secondary);
          font-family:'Heebo',sans-serif; font-size:14px; cursor:pointer; transition:all .2s ease;
        }
        .nav-btn:hover { background:color-mix(in srgb, var(--accent-primary) 10%, transparent); color:var(--text-primary); }
        .nav-btn.active { background:var(--accent-soft); color:var(--accent-primary); box-shadow:inset 0 0 0 1px color-mix(in srgb, var(--accent-primary) 35%, transparent); }
        .nav-icon { display:inline-flex; font-size:17px; opacity:.85; }
        .nav-icon svg { width:20px; height:20px; }
        .nav-btn.active .nav-icon { opacity:1; }
        .nav-lbl { display:none; }

        /* Tooltip for nav buttons (RTL — tooltip appears to the left, towards content) */
        .nav-btn::after {
          content:attr(data-tooltip); position:absolute; right:calc(100% + 10px); top:50%; transform:translateY(-50%);
          background:var(--text-primary); color:var(--bg-elevated); font-size:13px; font-weight:600; padding:6px 12px;
          border-radius:8px; white-space:nowrap; pointer-events:none; opacity:0; transition:opacity .15s ease;
          box-shadow:0 4px 12px rgba(0,0,0,.3); z-index:9999;
        }
        .nav-btn:hover::after { opacity:1; }

        /* Badge dot */
        .nav-badge-dot {
          position:absolute; top:6px; left:6px; width:6px; height:6px;
          background:var(--accent-primary); border-radius:50%;
          border:2px solid var(--stone-900);
        }
        /* Full badge (mobile menu) */
        .nav-badge { background:var(--accent-primary); color:var(--text-on-accent); font-size:10px; font-weight:700; padding:2px 7px; border-radius:3px; font-family:'IBM Plex Mono',monospace; }

        /* ── Fixed Avatar (top-left corner) ── */
        .fixed-avatar-wrap { position:fixed; top:28px; left:28px; z-index:9999; }

        /* ── Sidebar Avatar (mini) ── */
        .sb-avatar-wrap { position:relative; }
        .sb-mini-avatar {
          width:44px; height:44px; border-radius:50%;
          background:var(--copper-600);
          display:flex; align-items:center; justify-content:center; flex-shrink:0;
          font-weight:700; color:var(--text-on-accent); font-size:16px; overflow:hidden;
          border:2px solid transparent; cursor:pointer;
          transition:border-color var(--duration-fast) var(--ease-out-quad);
        }
        .sb-mini-avatar:hover { border-color:var(--copper-400); }
        .sb-mini-avatar img { width:100%; height:100%; object-fit:cover; border-radius:50%; }
        .sb-mini-avatar.anon {
          background:var(--surface-card);
          border:1.5px solid var(--stone-700); color:var(--text-secondary); font-size:16px;
        }
        .sb-mini-avatar.anon:hover { border-color:var(--accent-primary); }

        /* ── Sidebar Popup ── */
        .sb-popup {
          position:absolute; left:0; top:calc(100% + 10px);
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:10px;
          padding:20px; min-width:280px; z-index:9999;
          box-shadow:0 8px 32px rgba(0,0,0,.4); animation:fadeIn .15s ease;
        }
        .sb-popup-header { display:flex; align-items:center; gap:12px; margin-bottom:14px; padding-bottom:14px; border-bottom:1px solid var(--border-default); }
        .sb-popup-links { display:flex; flex-direction:column; gap:2px; margin-top:14px; border-top:1px solid var(--border-default); padding-top:12px; }
        .sb-popup-link {
          display:flex; align-items:center; gap:8px; padding:9px 10px; border-radius:8px; font-size:13px; color:var(--text-secondary);
          text-decoration:none; background:none; border:none; font-family:'Heebo',sans-serif;
          cursor:pointer; text-align:right; transition:all .15s ease; width:100%;
        }
        .sb-popup-link:hover { background:color-mix(in srgb, var(--accent-primary) 6%, transparent); color:var(--stone-300); }
        .sb-popup-link-icon { font-size:15px; opacity:.7; flex-shrink:0; width:20px; text-align:center; }
        .sb-popup-footer { margin-top:10px; border-top:1px solid var(--border-default); padding-top:12px; display:flex; flex-direction:column; gap:4px; }
        .sb-popup-footer-row { display:flex; align-items:center; justify-content:center; gap:8px; margin-top:4px; }
        .sb-popup-sep { color:var(--stone-600); font-size:12px; }
        .sb-terms-link { font-size:12px !important; padding:4px 6px !important; }
        .sb-upgrade-btn { color:var(--copper-500); font-weight:600; justify-content:center; }
        .sb-upgrade-btn:hover { background:color-mix(in srgb, var(--accent-primary) 10%, transparent); color:var(--copper-400); }
        .sb-agent-btn { color:var(--olive-700, var(--olive-700)); font-weight:600; }
        .sb-agent-btn:hover { background:color-mix(in srgb, var(--accent-secondary) 10%, transparent); color:var(--olive-400, var(--olive-400)); }

        /* ── Consent Banner ── */
        .consent-banner {
          position:fixed; bottom:0; left:0; right:0; z-index:9998;
          background:var(--stone-900); border-top:2px solid var(--copper-500);
          padding:16px 20px; box-shadow:0 -4px 20px rgba(0,0,0,0.5);
        }
        .consent-content {
          max-width:700px; margin:0 auto;
          display:flex; flex-direction:column; gap:12px;
          font-family:'Heebo',sans-serif; font-size:15px; line-height:1.6;
          color:var(--text-primary);
        }
        .consent-content p { margin:0; }
        .consent-actions { display:flex; gap:10px; flex-wrap:wrap; }
        .consent-accept {
          min-height:44px; padding:10px 24px; border-radius:10px; border:none;
          background:var(--accent-primary); color:var(--text-on-accent);
          font-family:'Heebo',sans-serif; font-weight:700; font-size:15px;
          cursor:pointer; transition:background .15s ease;
        }
        .consent-accept:hover { background:var(--copper-600); }
        .consent-terms {
          min-height:44px; padding:10px 24px; border-radius:10px;
          border:1px solid var(--border-default); background:transparent;
          color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:15px; cursor:pointer; transition:all .15s ease;
        }
        .consent-terms:hover { border-color:var(--copper-500); color:var(--text-primary); }

        /* ── Terms highlight ── */
        .terms-highlight {
          background:color-mix(in srgb, var(--status-urgent) 6%, transparent); border:1px solid color-mix(in srgb, var(--status-urgent) 20%, transparent);
          border-radius:8px; padding:16px !important;
        }

        .portal-overlay {
          position:fixed; inset:0; z-index:9999;
          background:color-mix(in srgb, var(--stone-950) 85%, transparent);
          display:flex; align-items:center; justify-content:center;
          padding:clamp(1rem,4vw,2rem);
        }
        .portal-container {
          width:100%; max-width:680px; max-height:90vh;
          overflow-y:auto; border-radius:8px;
          background:var(--bg-elevated,var(--stone-800));
          border:1px solid var(--border-default,var(--stone-700));
        }
        .sb-popup-detail { font-size:12px; color:var(--text-secondary); margin-top:2px; }
        .sb-popup-status { font-size:12.5px; color:var(--text-secondary); padding:6px 0; margin-bottom:4px; }
        .sb-popup-stats { display:flex; gap:8px; margin:8px 0 10px; }
        .sb-popup-stat { flex:1; text-align:center; background:var(--stone-950); border:1px solid var(--border-default); border-radius:8px; padding:10px 6px 8px; }
        .sb-popup-stat-num { display:block; font-size:20px; font-weight:900; color:var(--text-secondary); font-family:'IBM Plex Mono',monospace; }
        .sb-popup-stat-num.done { color:var(--status-success-light); }
        .sb-popup-stat-num.prog { color:var(--accent-primary); }
        .sb-popup-stat-label { font-size:11px; color:var(--text-muted); margin-top:2px; display:block; }

        /* ── Sidebar Profile ── */
        .sb-profile-zone { padding:14px 0; border-top:1px solid var(--border-default); border-bottom:1px solid var(--border-default); margin-bottom:10px; width:100%; }
        .connect-btn {
          width:100%; padding:12px; border-radius:10px; border:1px solid color-mix(in srgb, var(--accent-primary) 30%, transparent);
          background:color-mix(in srgb, var(--accent-primary) 8%, transparent); color:var(--accent-primary); font-family:'Heebo',sans-serif;
          font-size:13.5px; font-weight:600; cursor:pointer; transition:all .2s ease;
        }
        .connect-btn:hover { background:color-mix(in srgb, var(--accent-primary) 15%, transparent); border-color:var(--accent-primary); }
        .auth-providers { display:flex; flex-direction:column; gap:8px; }
        .auth-btn {
          width:100%; padding:10px 14px; border-radius:8px; border:1px solid var(--stone-700);
          background:var(--surface-input); color:var(--stone-300); font-family:'Heebo',sans-serif;
          font-size:13px; cursor:pointer; display:flex; align-items:center; gap:8px;
          justify-content:center; transition:all .2s ease;
        }
        .auth-btn:hover { background:var(--surface-hover); border-color:var(--stone-700); }
        .auth-btn.google { border-color:color-mix(in srgb, var(--status-info) 30%, transparent); }
        .auth-btn.google:hover { background:color-mix(in srgb, var(--status-info) 8%, transparent); }
        .auth-btn.apple { border-color:color-mix(in srgb, var(--overlay-ink) 15%, transparent); }
        .auth-close { background:transparent; border:none; color:var(--text-secondary); font-size:12px; font-family:'Heebo',sans-serif; cursor:pointer; padding:4px; }
        .profile-header { display:flex; align-items:center; gap:10px; }
        .profile-avatar {
          width:36px; height:36px; border-radius:50%; background:color-mix(in srgb, var(--accent-primary) 15%, transparent);
          display:flex; align-items:center; justify-content:center; flex-shrink:0;
          font-weight:700; color:var(--accent-primary); font-size:14px; overflow:hidden;
        }
        .profile-avatar img { width:100%; height:100%; object-fit:cover; border-radius:50%; }
        .profile-name { flex:1; font-size:13.5px; font-weight:600; color:var(--stone-300); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .profile-settings-btn {
          background:transparent; border:none; color:var(--text-secondary); font-size:16px; cursor:pointer;
          padding:4px 6px; border-radius:6px; transition:all .2s ease;
        }
        .profile-settings-btn:hover { color:var(--stone-300); background:color-mix(in srgb, var(--overlay-ink) 5%, transparent); }
        .progress-section { margin-top:10px; }
        .progress-label { font-size:11px; color:var(--text-secondary); margin-bottom:4px; }
        .progress-bar { height:6px; background:var(--border-default); border-radius:3px; overflow:hidden; }
        .progress-fill { height:100%; background:var(--accent-primary); border-radius:3px; transition:width .5s ease; }
        .nudge { font-size:11.5px; color:var(--accent-primary); margin-top:8px; }
        .nudge-btn {
          background:none; border:none; font-family:'Heebo',sans-serif; cursor:pointer;
          padding:0; text-decoration:underline; text-underline-offset:2px;
        }
        .nudge-btn:hover { color:var(--copper-600); }
        .signout-link {
          background:none; border:none; color:var(--stone-500); font-family:'Heebo',sans-serif;
          font-size:12px; cursor:pointer; padding:4px 6px;
        }
        .signout-link:hover { color:var(--status-urgent); }

        /* ── Settings Panel ── */
        .settings-overlay {
          position:fixed; inset:0; background:rgba(0,0,0,.6); z-index:1000;
          display:flex; align-items:center; justify-content:center;
          animation:fadeIn .2s ease;
        }
        @keyframes fadeIn { from{opacity:0} to{opacity:1} }
        .settings-panel {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px;
          padding:28px 32px; width:360px; max-width:90vw; max-height:80vh; overflow-y:auto;
        }
        .settings-panel h3 { font-size:18px; font-weight:700; color:var(--stone-50); margin-bottom:20px; }
        .settings-label { display:block; font-size:14px; color:var(--text-secondary); margin:12px 0 6px; font-weight:600; }
        .settings-select, .settings-input {
          width:100%; min-height:44px; padding:10px 14px; background:var(--stone-950); border:1px solid var(--border-default);
          border-radius:8px; color:var(--text-primary); font-family:'Heebo',sans-serif; font-size:14px;
          direction:rtl; outline:none;
        }
        .settings-select:focus, .settings-input:focus { border-color:var(--accent-primary); }
        .interest-chips { display:flex; flex-wrap:wrap; gap:7px; margin-top:4px; }
        .interest-chip {
          padding:6px 14px; border-radius:20px; border:1px solid var(--border-default);
          background:transparent; color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:12px; cursor:pointer; transition:all .2s ease;
        }
        .interest-chip:hover { border-color:color-mix(in srgb, var(--accent-primary) 40%, transparent); color:var(--stone-300); }
        .interest-chip.on { background:color-mix(in srgb, var(--accent-primary) 12%, transparent); border-color:var(--accent-primary); color:var(--accent-primary); font-weight:700; }
        .settings-actions { display:flex; gap:10px; margin-top:20px; }
        .save-btn {
          flex:1; padding:11px; border-radius:6px; border:none;
          background:var(--accent-primary); color:var(--text-on-accent);
          font-family:'Heebo',sans-serif; font-size:14px; font-weight:700; cursor:pointer;
          transition:background var(--duration-fast) var(--ease-out-quad);
        }
        .save-btn:hover:not(:disabled) { background:var(--accent-hover); }
        .save-btn:disabled { opacity:.6; cursor:not-allowed; }
        .signout-btn {
          padding:11px 20px; border-radius:8px; border:1px solid var(--stone-700);
          background:transparent; color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:13px; cursor:pointer; transition:all .2s ease;
        }
        .signout-btn:hover { color:var(--status-urgent); border-color:var(--status-urgent); }

        /* Feedback */
        .feedback-btn { cursor:pointer; border:none; text-align:right; font-family:'Heebo',sans-serif; width:100%; }
        .feedback-textarea {
          width:100%; padding:12px 14px; background:var(--stone-950); border:1px solid var(--border-default);
          border-radius:8px; color:var(--text-primary); font-family:'Heebo',sans-serif; font-size:14px;
          direction:rtl; outline:none; resize:vertical; min-height:80px; line-height:1.6;
        }
        .feedback-textarea:focus { border-color:var(--accent-primary); }
        .feedback-textarea::placeholder { color:var(--text-muted); }
        .feedback-contact { display:flex; gap:8px; margin-top:10px; }
        .feedback-input { flex:1; padding:8px 12px !important; font-size:13px !important; }

        /* User top avatar */
        .user-top-btn {
          position:fixed; top:40px; left:40px; z-index:60;
          background:none; border:none; cursor:pointer; padding:0;
        }
        .user-top-avatar {
          width:40px; height:40px; border-radius:50%;
          background:var(--copper-600);
          display:flex; align-items:center; justify-content:center;
          font-weight:700; color:var(--text-on-accent); font-size:16px; overflow:hidden;
          transition:border-color var(--duration-fast) var(--ease-out-quad);
          border:2px solid transparent;
        }
        .user-top-btn:hover .user-top-avatar { border-color:var(--copper-400); }
        .user-top-avatar.anon {
          background:var(--surface-card);
          border:1.5px solid var(--stone-700);
          font-size:16px;
        }
        .user-top-btn:hover .user-top-avatar.anon { border-color:var(--accent-primary); }
        .user-top-avatar img { width:40px; height:40px; min-width:40px; min-height:40px; object-fit:cover; border-radius:50%; display:block; }

        /* Profile view */
        .profile-card {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px;
          padding:24px 28px; margin-bottom:20px;
        }
        .profile-card-header { display:flex; align-items:center; gap:16px; }
        .profile-big-avatar {
          width:56px; height:56px; border-radius:50%; flex-shrink:0;
          background:var(--copper-600);
          display:flex; align-items:center; justify-content:center;
          font-weight:700; color:var(--text-on-accent); font-size:22px; overflow:hidden;
        }
        .profile-big-avatar img { width:100%; height:100%; object-fit:cover; border-radius:50%; }
        .profile-card-name { font-size:20px; font-weight:700; color:var(--stone-50); }
        .profile-card-detail { font-size:13px; color:var(--text-secondary); margin-top:4px; }
        .profile-edit-btn {
          margin-inline-start:auto; padding:8px 16px; border-radius:8px;
          border:1px solid var(--border-default); background:transparent; color:var(--text-secondary);
          font-family:'Heebo',sans-serif; font-size:13px; cursor:pointer;
          transition:all .2s ease;
        }
        .profile-edit-btn:hover { border-color:var(--accent-primary); color:var(--accent-primary); }
        .profile-section { margin-bottom:24px; }
        .profile-section-title { font-size:16px; font-weight:700; color:var(--stone-50); margin-bottom:12px; }
        .profile-section-sub { font-size:13px; color:var(--text-secondary); margin-bottom:10px; }
        .profile-stats { display:flex; gap:16px; margin-bottom:8px; }
        .profile-stat { text-align:center; flex:1; background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px; padding:16px; }
        .profile-stat-num { font-size:28px; font-weight:900; color:var(--text-secondary); }
        .profile-stat-num.done { color:var(--status-success-light); }
        .profile-stat-num.prog { color:var(--accent-primary); }
        .profile-stat-label { font-size:12px; color:var(--text-secondary); margin-top:4px; }
        .profile-right-item {
          display:flex; align-items:center; gap:10px; padding:12px 16px;
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:10px;
          font-size:14px; color:var(--text-primary);
        }
        .profile-right-item.clickable { cursor:pointer; transition:all .2s ease; }
        .profile-right-item.clickable:hover { border-color:color-mix(in srgb, var(--accent-primary) 30%, transparent); background:var(--surface-hover); transform:translateX(-2px); }
        .profile-right-item.prog { border-inline-start:3px solid var(--accent-primary); }
        .profile-right-item.done { border-inline-start:3px solid var(--status-success-light); }
        .profile-right-arrow { margin-inline-start:auto; color:var(--accent-primary); font-size:16px; opacity:.6; }
        .profile-right-item.clickable:hover .profile-right-arrow { opacity:1; }
        .profile-check { margin-inline-start:auto; color:var(--status-success-light); font-weight:700; }
        .profile-more { font-size:13px; color:var(--text-secondary); margin-top:8px; }
        .profile-more-btn {
          background:none; border:1px solid color-mix(in srgb, var(--accent-primary) 20%, transparent); border-radius:10px;
          padding:12px 16px; color:var(--accent-primary); font-family:'Heebo',sans-serif;
          font-size:13.5px; font-weight:600; cursor:pointer; width:100%;
          text-align:center; transition:all .2s ease;
        }
        .profile-more-btn:hover { background:color-mix(in srgb, var(--accent-primary) 6%, transparent); border-color:var(--accent-primary); }

        .sb-footer { border-top:1px solid var(--border-default); padding-top:12px; display:flex; flex-direction:column; align-items:center; gap:6px; }

        /* Mini footer icons */
        .sb-footer-icon {
          position:relative; width:40px; height:40px; display:flex; align-items:center; justify-content:center;
          border-radius:8px; background:var(--surface-input); border:none; font-size:10px; font-weight:700;
          color:var(--text-secondary); text-decoration:none; cursor:pointer; transition:all .2s ease;
          font-family:'IBM Plex Mono','Heebo',sans-serif; letter-spacing:-0.5px;
        }
        .sb-footer-icon:hover { background:var(--surface-hover); color:var(--text-primary); }
        .sb-footer-icon.red { color:var(--status-urgent); }
        .sb-footer-icon.red:hover { background:color-mix(in srgb, var(--status-urgent) 10%, transparent); }
        .sb-footer-icon.green { color:var(--status-success); }
        .sb-footer-icon.green:hover { background:color-mix(in srgb, var(--status-success) 10%, transparent); }
        .sb-footer-icon.amber { color:var(--accent-primary); }
        .sb-footer-icon.amber:hover { background:color-mix(in srgb, var(--accent-primary) 10%, transparent); }
        .sb-footer-icon.whatsapp { color:#25D366; }
        .sb-footer-icon.whatsapp:hover { background:color-mix(in srgb, var(--status-success) 10%, transparent); }
        .sb-footer-icon::after {
          content:attr(data-tooltip); position:absolute; right:calc(100% + 10px); top:50%; transform:translateY(-50%);
          background:var(--border-default); color:var(--text-primary); font-size:12.5px; font-weight:600; padding:6px 12px;
          border-radius:8px; white-space:nowrap; pointer-events:none; opacity:0; transition:opacity .15s ease;
          box-shadow:0 4px 12px rgba(0,0,0,.3); z-index:9999;
        }
        .sb-footer-icon:hover::after { opacity:1; }

        /* Mobile menu hotlines (kept full) */
        .hotline {
          font-size:12px; padding:10px 12px; border-radius:8px; background:var(--surface-input);
          color:var(--text-secondary); text-decoration:none; display:block; transition:all .2s ease;
        }
        .hotline:hover { color:var(--text-primary); background:var(--surface-hover); transform:translateX(-2px); }
        .hotline.red { color:var(--copper-600); }
        .hotline.personal-area { color:var(--link-color); border:1px solid color-mix(in srgb, var(--link-color) 15%, transparent); background:color-mix(in srgb, var(--link-color) 6%, transparent); }
        .hotline.personal-area:hover { color:var(--link-hover); background:color-mix(in srgb, var(--link-color) 12%, transparent); }
        .terms-link { cursor:pointer; border:none; text-align:right; font-family:'Heebo',sans-serif; width:100%; color:var(--text-secondary) !important; }
        .terms-link:hover { color:var(--text-secondary) !important; }

        /* ── Main ── */
        .main { flex:1; padding:clamp(20px,4vw,48px) clamp(16px,4vw,48px); max-width:980px; overflow-y:auto; }
        .pg-hdr { margin-bottom:28px; }
        .pg-hdr h1 { font-size:clamp(26px,3vw,34px); font-weight:800; letter-spacing:-0.02em; color:var(--text-primary); line-height:1.15; }
        .pg-hdr p { font-size:15px; color:var(--text-secondary); margin-top:8px; line-height:1.6; letter-spacing:0.01em; }

        /* ── Filter banner ── */
        .filter-banner {
          display:flex; align-items:center; gap:12px; padding:10px 16px;
          background:color-mix(in srgb, var(--accent-primary) 8%, transparent); border:1px solid color-mix(in srgb, var(--accent-primary) 20%, transparent);
          border-radius:10px; margin-bottom:16px; font-size:13.5px; color:var(--accent-primary);
        }
        .filter-banner-clear {
          margin-right:auto; background:none; border:1px solid color-mix(in srgb, var(--accent-primary) 30%, transparent);
          border-radius:8px; color:var(--accent-primary); font-family:'Heebo',sans-serif;
          font-size:12px; padding:4px 12px; cursor:pointer; transition:all .2s ease;
        }
        .filter-banner-clear:hover { background:color-mix(in srgb, var(--accent-primary) 15%, transparent); }

        /* ── Filters ── */
        .filters { margin-bottom:24px; }
        .srch {
          width:100%; max-width:380px; min-height:44px; padding:10px 16px; background:var(--surface-input);
          border:1px solid var(--border-default); border-radius:10px; color:var(--text-primary);
          font-family:'Heebo',sans-serif; font-size:16px; direction:rtl; outline:none;
          margin-bottom:12px; transition:border-color var(--duration-fast) var(--ease-out-quad);
        }
        .srch:focus { border-color:var(--border-accent); box-shadow:0 0 0 3px var(--accent-soft); }
        .srch::placeholder { color:var(--text-muted); }
        .chips { display:flex; flex-wrap:wrap; gap:8px; }
        .chip {
          min-height:40px; padding:6px 16px; border-radius:999px; border:1px solid var(--border-default);
          background:var(--bg-elevated); color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:14px; font-weight:500; cursor:pointer; transition:all var(--duration-fast) var(--ease-out-quad);
        }
        .chip:hover { border-color:var(--stone-600); color:var(--stone-300); }
        .chip.on { background:color-mix(in srgb, var(--accent-primary) 10%, transparent); border-color:var(--accent-primary); color:var(--accent-primary); font-weight:700; }
        .past-toggle { font-size:14px; min-height:44px; color:var(--text-secondary); margin-top:12px; display:flex; align-items:center; gap:7px; cursor:pointer; }

        /* ── Organizer legend ── */
        .org-legend { display:flex; flex-wrap:wrap; gap:8px; margin-bottom:16px; }
        .org-chip {
          display:flex; align-items:center; gap:7px; min-height:40px; padding:6px 14px; border-radius:999px;
          border:1px solid var(--border-default); background:var(--bg-elevated); color:var(--text-secondary);
          font-family:'Heebo',sans-serif; font-size:14px; cursor:pointer; transition:all .2s ease;
        }
        .org-chip:hover { border-color:var(--stone-700); color:var(--stone-300); }
        .org-chip.on { font-weight:700; }
        .org-dot { width:8px; height:8px; border-radius:50%; flex-shrink:0; }
        .org-count { background:var(--border-default); color:var(--text-secondary); font-size:10px; padding:2px 7px; border-radius:10px; }

        /* ── Badges ── */
        .badge { font-size:11.5px; font-weight:700; padding:4px 10px; border-radius:6px; white-space:nowrap; letter-spacing:0.04em; }
        .cat-badge { background:var(--surface-deep); color:var(--text-secondary); border:1px solid var(--border-subtle); }
        .cat-badge[data-cat="כספי"] { background: color-mix(in srgb, var(--accent-primary) 12%, transparent); color: var(--accent-primary); border-color: transparent; }
        .cat-badge[data-cat="בריאות"] { background: color-mix(in srgb, var(--status-success) 12%, transparent); color: var(--status-success); border-color: transparent; }
        .cat-badge[data-cat="משפטי"] { background: color-mix(in srgb, var(--status-info) 12%, transparent); color: var(--status-info); border-color: transparent; }
        .cat-badge[data-cat="לימודים"] { background: color-mix(in srgb, var(--cat-purple) 12%, transparent); color: var(--cat-purple); border-color: transparent; }
        .cat-badge[data-cat="תעסוקה"] { background: color-mix(in srgb, var(--accent-hover) 12%, transparent); color: var(--accent-hover); border-color: transparent; }
        .cat-badge[data-cat="מיסים"] { background: color-mix(in srgb, var(--status-warning) 12%, transparent); color: var(--status-warning); border-color: transparent; }
        .cat-badge[data-cat="פנאי"] { background: color-mix(in srgb, var(--cat-cyan) 12%, transparent); color: var(--cat-cyan); border-color: transparent; }
        .urg-badge { }
        .free-badge { background:color-mix(in srgb, var(--status-success) 12%, transparent); color:var(--status-success); }
        .soon-badge { background:color-mix(in srgb, var(--accent-primary) 12%, transparent); color:var(--accent-primary); animation:pulse 2.5s ease-in-out infinite; }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:.65} }
        .org-badge { }
        .ext-link { display:inline-block; margin-top:12px; font-size:15px; text-decoration:underline; text-underline-offset:3px; color:var(--link-color); text-decoration:none; font-weight:600; transition:color var(--duration-fast) var(--ease-out-quad); }
        .ext-link:hover { color:var(--link-hover); }

        /* ── Rights cards ── */
        .stack { display:flex; flex-direction:column; gap:12px; }
        .card {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:12px;
          padding:22px 26px; cursor:pointer; position:relative; box-shadow:var(--shadow-sm);
          transition:border-color var(--duration-fast) var(--ease-out-quad), box-shadow var(--duration-fast) var(--ease-out-quad);
        }
        .card:hover { border-color:var(--border-accent); box-shadow:var(--shadow-md); }
        .card.open { border-color:var(--border-accent); background:var(--surface-hover); }
        .card-row { display:flex; gap:8px; margin-bottom:10px; flex-wrap:wrap; }
        .card-h { font-size:18px; font-weight:700; margin-bottom:6px; line-height:1.4; color:var(--text-primary); letter-spacing:-0.02em; }
        .card-sub { font-size:15px; color:var(--text-secondary); line-height:1.65; }
        .card-body { margin-top:16px; padding-top:16px; border-top:1px solid var(--border-default); font-size:15.5px; color:var(--text-primary); line-height:1.75; }
        .tip-box {
          margin-top:14px; background:color-mix(in srgb, var(--accent-primary) 6%, transparent); border:1px solid color-mix(in srgb, var(--accent-primary) 15%, transparent);
          border-radius:10px; padding:14px 16px; font-size:15px; line-height:1.65; color:var(--text-primary);
        }
        .chev { position:absolute; left:22px; top:24px; font-size:9px; color:var(--text-muted); transition:transform .25s ease; }
        .card.open .chev { transform:rotate(180deg); }

        /* ── Right status buttons ── */
        .right-status { display:flex; align-items:center; gap:8px; margin-top:14px; flex-wrap:wrap; }
        .right-status-label { font-size:13.5px; color:var(--text-secondary); font-weight:600; }
        .status-btn {
          min-height:40px; padding:6px 14px; border-radius:999px; border:1px solid var(--border-default);
          background:var(--bg-elevated); color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:14px; cursor:pointer; transition:all .2s ease;
        }
        .status-btn:hover { border-color:var(--stone-700); color:var(--stone-300); }
        .status-btn.active { background:color-mix(in srgb, var(--accent-primary) 12%, transparent); border-color:var(--accent-primary); color:var(--accent-primary); font-weight:700; }
        .status-btn.in-prog.active { background:color-mix(in srgb, var(--status-success) 10%, transparent); border-color:var(--status-success); color:var(--status-success); }
        .status-btn.done.active { background:color-mix(in srgb, var(--status-success-light) 12%, transparent); border-color:var(--status-success-light); color:var(--status-success-light); }

        /* ── Event cards ── */
        .ev-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(300px,1fr)); gap:14px; }
        .ev-card {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:12px;
          padding:22px 24px; box-shadow:var(--shadow-sm);
          transition:border-color var(--duration-fast) var(--ease-out-quad), box-shadow var(--duration-fast) var(--ease-out-quad);
        }
        .ev-card:hover { border-color:var(--border-accent); box-shadow:var(--shadow-md); }
        .ev-top { display:flex; gap:7px; margin-bottom:12px; flex-wrap:wrap; }
        .ev-h { font-size:17px; font-weight:700; margin-bottom:8px; line-height:1.4; color:var(--text-primary); letter-spacing:-0.01em; }
        .ev-meta { font-size:14px; color:var(--text-secondary); margin-bottom:12px; display:flex; flex-direction:column; gap:5px; }
        .ev-desc { font-size:15px; color:var(--text-secondary); line-height:1.65; }
        .ev-foot { margin-top:14px; display:flex; align-items:center; justify-content:space-between; gap:8px; flex-wrap:wrap; }
        .ev-reg { font-size:14px; color:var(--text-secondary); }

        /* ── Updates ── */
        .update-card {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:12px;
          padding:22px 26px; box-shadow:var(--shadow-sm);
          transition:border-color var(--duration-fast) var(--ease-out-quad), box-shadow var(--duration-fast) var(--ease-out-quad);
        }
        .update-card:hover { border-color:var(--border-accent); box-shadow:var(--shadow-md); }
        .upd-top { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; }
        .upd-date { font-size:13px; color:var(--text-secondary); font-weight:600; }
        .update-card h3 { font-size:18px; font-weight:700; margin-bottom:8px; color:var(--text-primary); }
        .update-card p { font-size:15px; color:var(--text-secondary); line-height:1.65; }
        .update-card.high { border-inline-start:3px solid var(--copper-600); }
        .update-card.medium { border-inline-start:3px solid var(--accent-primary); }

        /* ── Empty ── */
        .empty { color:var(--text-secondary); padding:48px; text-align:center; font-size:14.5px; line-height:1.6; }
        .empty-state { text-align:center; padding:80px 20px; color:var(--text-secondary); }
        .empty-icon { font-size:48px; opacity:.4; color: var(--copper-400); margin-bottom:16px; }

        /* ── Knowledge ── */
        .knowledge-explainer {
          display:flex; gap:14px; align-items:flex-start;
          background:color-mix(in srgb, var(--accent-primary) 6%, transparent); border:1px solid color-mix(in srgb, var(--accent-primary) 15%, transparent);
          border-radius:8px; padding:18px 22px; margin-bottom:20px;
        }
        .knowledge-explainer-icon { font-size:28px; flex-shrink:0; }
        .knowledge-explainer-text { font-size:14px; color:var(--text-secondary); line-height:1.7; }
        .knowledge-explainer-text strong { color:var(--stone-50); }
        .knowledge-login-hint {
          color:var(--text-secondary); font-size:13px; margin-bottom:16px;
          padding:10px 16px; background:color-mix(in srgb, var(--stone-50) 3%, transparent); border-radius:10px;
        }
        .knowledge-form-label {
          display:block; font-size:13px; color:var(--text-secondary); margin-bottom:4px; font-weight:500;
        }
        .knowledge-share-btn {
          padding:10px 22px; border-radius:20px; border:1px solid color-mix(in srgb, var(--accent-primary) 30%, transparent);
          background:color-mix(in srgb, var(--accent-primary) 8%, transparent); color:var(--accent-primary); font-family:'Heebo',sans-serif;
          font-size:14px; font-weight:600; cursor:pointer; transition:all .2s ease;
        }
        .knowledge-share-btn:hover { background:color-mix(in srgb, var(--accent-primary) 15%, transparent); }
        .knowledge-form {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px;
          padding:20px 24px; margin-bottom:16px;
        }
        .knowledge-card {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px;
          padding:22px 26px; transition:border-color var(--duration-fast) var(--ease-out-quad);
        }
        .knowledge-card:hover { border-color:var(--border-accent); }
        .knowledge-top { display:flex; align-items:center; justify-content:space-between; margin-bottom:10px; }
        .knowledge-date { font-size:11.5px; color:var(--text-secondary); }
        .knowledge-title { font-size:16px; font-weight:700; color:var(--stone-50); margin-bottom:8px; }
        .knowledge-content { font-size:14px; color:var(--text-secondary); line-height:1.75; }
        .knowledge-foot { margin-top:12px; display:flex; align-items:center; }
        .knowledge-vote-btn {
          padding:6px 14px; border-radius:20px; border:1px solid var(--border-default);
          background:transparent; color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:13px; cursor:pointer; transition:all .2s ease;
        }
        .knowledge-vote-btn:hover:not(:disabled) { border-color:var(--accent-primary); color:var(--accent-primary); }
        .knowledge-vote-btn.voted { background:color-mix(in srgb, var(--accent-primary) 12%, transparent); border-color:var(--accent-primary); color:var(--accent-primary); font-weight:700; }
        .knowledge-vote-btn:disabled { cursor:default; opacity:.6; }

        /* Featured expandable cards */
        .featured-expandable { position:relative; }
        .featured-chevron {
          font-size:11px; color:var(--text-secondary); transition:color var(--duration-fast) var(--ease-out-quad);
        }
        .featured-expandable:hover .featured-chevron { color:var(--accent-primary); }
        .featured-expanded-content {
          margin-top:12px; padding-top:12px; border-top:1px solid var(--border-subtle);
          font-size:14px; color:var(--stone-300); line-height:1.8; white-space:pre-wrap;
        }
        .featured-ask-btn {
          margin-top:12px; padding:6px 14px; border-radius:8px;
          border:1px solid color-mix(in srgb, var(--accent-primary) 20%, transparent); background:color-mix(in srgb, var(--accent-primary) 6%, transparent);
          color:var(--accent-primary); font-family:'Heebo',sans-serif; font-size:12.5px;
          font-weight:600; cursor:pointer; transition:all .2s ease;
        }
        .featured-ask-btn:hover { background:color-mix(in srgb, var(--accent-primary) 12%, transparent); }

        /* ── Tips ── */
        .tips-grid { display:grid; grid-template-columns:repeat(auto-fill,minmax(280px,1fr)); gap:14px; }
        .tip-card {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px;
          padding:24px 24px 20px; position:relative; transition:all .25s ease;
        }
        .tip-card:hover { border-color:var(--border-accent); }
        .tip-card-num {
          position:absolute; top:16px; left:16px; width:28px; height:28px;
          background:color-mix(in srgb, var(--accent-primary) 12%, transparent); border-radius:50%; display:flex;
          align-items:center; justify-content:center; font-size:13px;
          font-weight:900; color:var(--accent-primary);
        }
        .tip-card-title { font-size:15.5px; font-weight:700; color:var(--stone-50); margin-bottom:10px; line-height:1.4; letter-spacing:-0.01em; }
        .tip-card-content { font-size:13.5px; color:var(--text-secondary); line-height:1.75; }
        .tip-card-action {
          margin-top:12px; padding:8px 14px; background:color-mix(in srgb, var(--link-color) 6%, transparent);
          border:1px solid color-mix(in srgb, var(--link-color) 15%, transparent); border-radius:8px;
          font-size:13px; color:var(--link-color); direction:ltr; text-align:left;
        }

        /* ── Terms ── */
        .terms-content { display:flex; flex-direction:column; gap:16px; }
        .terms-section {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px;
          padding:22px 26px;
        }
        .terms-section h3 { font-size:16px; font-weight:700; color:var(--stone-50); margin-bottom:10px; }
        .terms-section p { font-size:14px; color:var(--text-secondary); line-height:1.8; margin-bottom:8px; }
        .terms-section p:last-child { margin-bottom:0; }
        .terms-section strong { color:var(--accent-primary); }

        /* ── Privacy actions ── */
        .privacy-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:4px; }
        .privacy-btn {
          padding:8px 14px; border-radius:8px; border:1px solid color-mix(in srgb, var(--status-urgent) 20%, transparent);
          background:color-mix(in srgb, var(--status-urgent) 6%, transparent); color:var(--status-urgent); font-family:'Heebo',sans-serif;
          font-size:12px; cursor:pointer; transition:all .2s ease;
        }
        .privacy-btn:hover { background:color-mix(in srgb, var(--status-urgent) 12%, transparent); border-color:var(--status-urgent); }
        .privacy-btn-danger {
          margin-top:12px; width:100%; background:color-mix(in srgb, var(--status-urgent) 10%, transparent);
          border-color:color-mix(in srgb, var(--status-urgent) 40%, transparent); font-weight:600;
        }
        .privacy-btn-danger:hover { background:color-mix(in srgb, var(--status-urgent) 20%, transparent); }

        /* ── Chat outer ── */
        .chat-outer { display:flex; flex-direction:column; gap:16px; }
        .chat-with-tasks { display:flex; flex-direction:row-reverse; gap:0; }
        .chat-with-tasks .chat-wrap { flex:1; min-width:0; }

        /* Privacy banner — with fade out */
        .privacy-banner {
          display:flex; align-items:center; gap:14px;
          background:color-mix(in srgb, var(--status-success) 6%, transparent); border:1px solid color-mix(in srgb, var(--status-success) 15%, transparent);
          border-radius:10px; padding:14px 18px; font-size:15px; color:var(--text-secondary); line-height:1.6;
          overflow:hidden;
          animation:bannerFade 18s ease-in-out forwards;
        }
        @keyframes bannerFade {
          0%,70% { opacity:1; max-height:100px; padding:14px 18px; margin-bottom:0; }
          85% { opacity:0; max-height:100px; padding:14px 18px; }
          100% { opacity:0; max-height:0; padding:0 18px; margin-bottom:0; border-width:0; pointer-events:none; }
        }
        .prv-icon { font-size:10px; flex-shrink:0; color:var(--status-success); }
        .prv-close { margin-right:auto; background:transparent; border:none; color:var(--text-secondary); cursor:pointer; font-size:16px; padding:2px 6px; transition:.2s; }
        .prv-close:hover { color:var(--text-primary); }

        /* ── Welcome Screen ── */
        .welcome-screen {
          display:flex; flex-direction:column;
          padding:20px 0 20px; min-height:50vh;
        }
        .welcome-header { margin-bottom:32px; }
        .welcome-title {
          font-size:clamp(28px,3.4vw,36px); font-weight:800; letter-spacing:-0.02em; color:var(--text-primary); margin-bottom:6px;
        }
        .welcome-subtitle {
          font-size:16px; color:var(--text-secondary); margin-bottom:36px;
        }

        /* Featured magen card */
        .welcome-card-featured {
          display:flex; align-items:center; gap:20px;
          background:var(--surface-card); border:2px solid var(--border-accent);
          border-radius:14px; padding:28px 24px; box-shadow:var(--shadow-md); cursor:pointer;
          font-family:Heebo,sans-serif; text-align:right; width:100%; max-width:560px;
          animation:welcomeCardIn var(--duration-slow) var(--ease-out-expo) both;
          transition:all 0.4s ease; position:relative;
        }
        .welcome-card-featured:hover {
          border-color:var(--accent-hover); transform:translateY(-2px);
          background:color-mix(in srgb, var(--accent-primary) 4%, transparent);
        }
        .welcome-card-featured:active { transform:scale(0.99); }
        .wcf-icon-wrap {
          width:56px; height:56px; border-radius:50%; display:flex; flex-shrink:0;
          align-items:center; justify-content:center; font-size:28px;
          background:color-mix(in srgb, var(--accent-primary) 12%, transparent); border:2px solid color-mix(in srgb, var(--accent-primary) 25%, transparent);
        }
        .wcf-content { flex:1; min-width:0; }
        .wcf-name { font-size:22px; font-weight:800; color:var(--accent-primary); margin-bottom:4px; letter-spacing:-0.02em; }
        .wcf-role { font-size:15px; color:var(--text-primary); margin-bottom:6px; font-weight:600; }
        .wcf-desc { font-size:15px; color:var(--text-secondary); line-height:1.6; }
        .wcf-arrow {
          font-size:20px; color:var(--accent-primary); flex-shrink:0; opacity:0.6;
          transition:opacity 0.2s ease, transform 0.2s ease;
        }
        .welcome-card-featured:hover .wcf-arrow { opacity:1; transform:translateX(-4px); }

        /* Specialist compact row */
        .welcome-specialists {
          display:flex; flex-direction:column; align-items:center; gap:10px;
          margin-top:28px; max-width:560px; width:100%;
        }
        .specialists-label {
          font-size:14px; color:var(--text-secondary); font-weight:500;
          letter-spacing:0.03em;
        }
        .specialists-row {
          display:flex; gap:8px; flex-wrap:wrap; justify-content:center;
        }
        .specialist-chip {
          display:flex; align-items:center; gap:6px;
          background:var(--surface-card); border:1px solid var(--border-default);
          border-radius:999px; min-height:44px; padding:8px 16px; cursor:pointer;
          font-family:Heebo,sans-serif; font-size:15px; color:var(--text-secondary);
          transition:all 0.15s ease;
        }
        .specialist-chip:hover {
          border-color:var(--copper-500); color:var(--text-primary);
          background:color-mix(in srgb, var(--accent-primary) 6%, transparent);
        }
        .specialist-emoji { font-size:15px; }
        .specialist-name { font-weight:500; }
        .welcome-card {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:12px;
          padding:18px 14px; cursor:pointer; text-align:center; box-shadow:var(--shadow-sm);
          font-family:Heebo,sans-serif;
          animation:welcomeCardIn var(--duration-slow) var(--ease-out-expo) both;
          transition:all 0.4s ease;
        }
        .welcome-card-secondary {
          padding:16px 12px;
        }
        .welcome-card:hover {
          border-color:color-mix(in srgb, var(--accent-primary) 35%, transparent); transform:translateY(-2px);
        }
        .welcome-card:active { transform:scale(0.98); }
        .wc-icon-wrap {
          width:40px; height:40px; border-radius:50%; display:inline-flex;
          align-items:center; justify-content:center; font-size:18px;
          background:color-mix(in srgb, var(--accent-primary) 8%, transparent); margin-bottom:8px;
        }
        .wc-name { font-size:15px; font-weight:700; color:var(--text-primary); margin-bottom:2px; }
        .wc-role { font-size:11px; color:var(--accent-primary); margin-bottom:0; }
        .wc-desc { font-size:12.5px; color:var(--text-secondary); line-height:1.6; }

        @keyframes welcomeCardIn {
          from { opacity:0; transform:translateY(16px); }
          to   { opacity:1; transform:translateY(0); }
        }
        @media (prefers-reduced-motion: reduce) {
          .welcome-card, .welcome-card-featured { animation:none; opacity:1; }
        }

        /* Floating tip */
        .floating-tip {
          margin-top:32px; padding:12px 20px; border-radius:8px;
          background:var(--surface-deep); border:1px solid var(--border-subtle);
          font-size:15px; color:var(--text-secondary); text-align:center;
          transition:opacity 0.8s ease; max-width:520px;
          border-inline-start:3px solid var(--accent-primary);
        }
        .tip-visible { opacity:1; }
        .tip-hidden { opacity:0; }

        /* Back to welcome */
        .back-welcome-btn {
          background:transparent; border:1px solid var(--border-subtle); border-radius:8px;
          color:var(--text-secondary); font-size:16px; cursor:pointer; padding:4px 10px;
          transition:all .2s; font-family:Heebo,sans-serif;
        }
        .back-welcome-btn:hover { border-color:var(--accent-primary); color:var(--stone-50); }

        @media (max-width:700px) {
          .welcome-grid { grid-template-columns:repeat(2, 1fr); }
          .welcome-card:last-child:nth-child(odd) { grid-column:1 / -1; max-width:220px; justify-self:center; }
        }
        @media (max-width:400px) {
          .welcome-grid { grid-template-columns:1fr 1fr; gap:8px; }
          .welcome-card-featured { padding:20px 16px; gap:14px; }
          .wcf-icon-wrap { width:44px; height:44px; font-size:22px; }
          .wcf-name { font-size:18px; }
        }

        /* Hat selector */
        .hat-row { display:flex; align-items:center; gap:10px; flex-wrap:wrap; transition:all .3s ease; }
        .hat-row-mini {
          position:fixed; bottom:20px; left:20px; z-index:50;
          background:var(--stone-900); border:1px solid var(--border-default); border-radius:8px;
          padding:8px 12px; gap:6px; box-shadow:0 4px 24px rgba(0,0,0,.4);
        }
        .hat-row-mini .hat-name { display:none; }
        .hat-row-mini .hat-btn { padding:8px 10px; }
        .hat-label { font-size:13.5px; color:var(--text-secondary); font-weight:600; }
        .hat-btn {
          display:flex; align-items:center; gap:8px; padding:10px 18px; border-radius:8px;
          border:1px solid var(--border-default); background:var(--surface-card); color:var(--text-secondary);
          font-family:'Heebo',sans-serif; font-size:14px; cursor:pointer; transition:all .25s ease;
        }
        .hat-btn:hover { border-color:color-mix(in srgb, var(--accent-primary) 30%, transparent); color:var(--stone-300); background:var(--surface-hover); }
        .hat-btn.active { border-color:var(--accent-primary); background:color-mix(in srgb, var(--accent-primary) 8%, transparent); color:var(--accent-primary); font-weight:700; }
        .hat-icon { font-size:18px; }
        .hat-name { font-weight:600; }

        /* City selector */
        .city-row { display:flex; gap:8px; flex-wrap:wrap; }
        .city-btn {
          padding:7px 16px; border-radius:20px; border:1px solid var(--border-default);
          background:transparent; color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:12.5px; cursor:pointer; transition:all .2s ease;
        }
        .city-btn:hover { border-color:color-mix(in srgb, var(--status-success-light) 40%, transparent); color:var(--stone-300); background:color-mix(in srgb, var(--status-success-light) 5%, transparent); }
        .city-btn.active { background:color-mix(in srgb, var(--status-success-light) 12%, transparent); border-color:var(--status-success-light); color:var(--status-success-light); font-weight:700; }

        /* Magen hat accent — primary copper */
        .hat-btn.hat-magen { border-color:color-mix(in srgb, var(--accent-primary) 30%, transparent); position:relative; }
        .hat-btn.hat-magen .hat-name { font-weight:700; }
        .hat-btn.active.hat-magen { border-color:var(--accent-primary); background:color-mix(in srgb, var(--accent-primary) 12%, transparent); color:var(--accent-primary); border-width:2px; }

        .magen-tip-balloon {
          position:absolute; top:calc(100% + 8px); right:50%; transform:translateX(50%);
          background:var(--stone-800); color:var(--stone-100); font-size:0.72rem; font-weight:400;
          padding:6px 10px; border-radius:6px; white-space:nowrap; z-index:100;
          animation:tipFadeIn 0.3s ease-out, tipFadeOut 0.5s ease-in 7.5s forwards;
          pointer-events:auto; cursor:pointer; line-height:1.4;
        }
        .magen-tip-balloon::before {
          content:""; position:absolute; bottom:100%; right:50%; transform:translateX(50%);
          border:5px solid transparent; border-bottom-color:var(--stone-800);
        }
        @keyframes tipFadeIn { from { opacity:0; transform:translateX(50%) translateY(4px); } to { opacity:1; transform:translateX(50%) translateY(0); } }
        @keyframes tipFadeOut { from { opacity:1; } to { opacity:0; } }
        @media (prefers-reduced-motion: reduce) {
          .magen-tip-balloon { animation:none; }
        }

        /* Events hat accent */
        .hat-btn.active.hat-events { border-color:var(--status-success-light); background:color-mix(in srgb, var(--status-success-light) 8%, transparent); color:var(--status-success-light); }

        /* Chat window */
        .chat-wrap {
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:8px; overflow:hidden;
          display:flex; flex-direction:column; height:calc(100vh - 340px); max-height:580px;
        }
        /* Psycho mode — fullscreen chat */
        .psycho-mode .chat-wrap-full {
          height:calc(100vh - 200px); max-height:none;
        }
        .chat-hdr { display:flex; flex-direction:column; border-bottom:1px solid var(--border-default); }
        .chat-hdr-top { display:flex; align-items:center; gap:14px; padding:16px 20px; }
        .chat-hdr-info { flex:1; min-width:0; }
        .chat-ava {
          width:40px; height:40px; background:color-mix(in srgb, var(--accent-primary) 8%, transparent); border:1px solid color-mix(in srgb, var(--accent-primary) 20%, transparent);
          border-radius:50%; display:flex; align-items:center; justify-content:center;
          font-size:16px; font-weight:700; color:var(--accent-primary); flex-shrink:0;
        }
        .chat-name { font-size:15px; font-weight:700; color:var(--stone-50); letter-spacing:-0.01em; }
        .chat-sub { font-size:11px; color:var(--text-secondary); letter-spacing:0.02em; }
        .chat-online { font-size:11px; color:var(--status-success); }
        .login-hint-toast {
          position:fixed; top:90px; left:40px; z-index:61;
          background:var(--surface-card); border:1px solid color-mix(in srgb, var(--accent-primary) 25%, transparent); border-radius:10px;
          padding:10px 16px; font-size:13px; color:var(--stone-300);
          animation: hintFadeInOut 6s ease forwards;
          box-shadow:0 4px 16px rgba(0,0,0,.3);
        }
        @keyframes hintFadeInOut {
          0% { opacity:0; transform:translateY(-8px); }
          8% { opacity:1; transform:translateY(0); }
          75% { opacity:1; }
          100% { opacity:0; transform:translateY(-8px); }
        }
        .chat-history-btn {
          width:32px; height:32px; border-radius:8px; border:1px solid var(--border-default);
          background:transparent; color:var(--text-secondary); font-size:14px; cursor:pointer;
          display:flex; align-items:center; justify-content:center; transition:all .2s ease;
        }
        .chat-history-btn:hover { border-color:var(--stone-700); color:var(--stone-300); background:color-mix(in srgb, var(--stone-50) 3%, transparent); }

        /* ── Chat History Drawer ── */
        .chat-history {
          border-bottom:1px solid var(--border-default); padding:12px 16px; background:var(--stone-900);
          max-height:200px; overflow-y:auto;
        }
        .history-header {
          display:flex; align-items:center; justify-content:space-between; margin-bottom:8px;
          font-size:13px; font-weight:600; color:var(--text-secondary);
        }
        .history-new-btn {
          padding:4px 12px; border-radius:6px; border:1px solid color-mix(in srgb, var(--accent-primary) 30%, transparent);
          background:color-mix(in srgb, var(--accent-primary) 8%, transparent); color:var(--accent-primary); font-family:'Heebo',sans-serif;
          font-size:11.5px; cursor:pointer; transition:all .2s ease;
        }
        .history-new-btn:hover { background:color-mix(in srgb, var(--accent-primary) 15%, transparent); }
        .history-empty { font-size:12.5px; color:var(--text-muted); text-align:center; padding:8px; }
        .history-list { display:flex; flex-direction:column; gap:4px; }
        .history-item {
          display:flex; align-items:center; gap:6px; border-radius:8px;
          transition:all .15s ease;
        }
        .history-item.active { background:color-mix(in srgb, var(--accent-primary) 8%, transparent); }
        .history-item-btn {
          flex:1; display:flex; align-items:center; justify-content:space-between;
          padding:8px 12px; border:none; background:transparent; cursor:pointer;
          font-family:'Heebo',sans-serif; text-align:right; border-radius:8px;
        }
        .history-item-btn:hover { background:color-mix(in srgb, var(--stone-50) 3%, transparent); }
        .history-title { font-size:13px; color:var(--text-primary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; max-width:180px; }
        .history-date { font-size:11px; color:var(--text-muted); flex-shrink:0; }
        .history-delete {
          width:24px; height:24px; border:none; background:transparent;
          color:var(--text-muted); cursor:pointer; font-size:12px; border-radius:4px;
          display:flex; align-items:center; justify-content:center;
        }
        .history-delete:hover { color:var(--status-urgent); background:color-mix(in srgb, var(--status-urgent) 8%, transparent); }
        .chat-msgs { flex:1; overflow-y:auto; padding:20px 24px; display:flex; flex-direction:column; gap:18px; transition:border-color .15s ease,background .15s ease; border:2px solid transparent; }
        .chat-msgs-dragover { border-color:var(--copper-500); background:color-mix(in srgb, var(--accent-primary) 4%, transparent); }
        .msg { display:flex; gap:10px; align-items:flex-start; animation:msgIn .3s ease; }
        .msg.user { flex-direction:row-reverse; }
        @keyframes msgIn { from{opacity:0;transform:translateY(6px)} to{opacity:1;transform:translateY(0)} }
        .msg-ava { width:30px; height:30px; background:var(--surface-card); border:1px solid var(--border-subtle); border-radius:50%; display:flex; align-items:center; justify-content:center; font-size:12px; font-weight:700; color:var(--accent-primary); flex-shrink:0; }
        .bubble { max-width:78%; padding:14px 18px; border-radius:8px; font-size:14px; line-height:1.85; white-space:pre-wrap; }
        .msg.user .bubble { background:color-mix(in srgb, var(--accent-primary) 8%, transparent); color:var(--text-primary); border-inline-end:2px solid var(--accent-primary); }
        .msg.assistant .bubble { background:var(--surface-card); border:1px solid var(--border-default); color:var(--text-primary); }

        /* Deep Answer button + badge */
        .deep-answer-btn {
          display:inline-flex; align-items:center; gap:6px;
          margin:6px 0 0 40px; padding:6px 14px;
          background:transparent; border:1px solid var(--border-subtle);
          border-radius:6px; cursor:pointer;
          font-family:'Heebo',sans-serif; font-size:12px; font-weight:600;
          color:var(--copper-500); letter-spacing:0.02em;
          transition:all var(--duration-fast) var(--ease-out-quad);
        }
        .deep-answer-btn:hover { border-color:var(--copper-500); background:color-mix(in srgb, var(--accent-primary) 6%, transparent); }
        .deep-answer-icon { font-size:14px; }
        .deep-answer-badge {
          display:inline-block; margin:4px 0 0 40px;
          padding:3px 10px; border-radius:4px;
          font-size:11px; font-weight:600; letter-spacing:0.03em;
          color:var(--copper-400); background:color-mix(in srgb, var(--accent-primary) 8%, transparent);
          border:1px solid color-mix(in srgb, var(--accent-primary) 15%, transparent);
        }

        /* Nusach (prepared text) block */
        .nusach-block {
          margin:10px 0; padding:12px 14px; background:color-mix(in srgb, var(--status-success) 8%, transparent); border:1px solid color-mix(in srgb, var(--status-success) 25%, transparent);
          border-radius:10px; position:relative;
        }
        .nusach-text { font-size:14px; line-height:1.7; color:var(--stone-50); white-space:pre-wrap; }
        .nusach-copy {
          display:inline-flex; align-items:center; gap:6px; margin-top:10px;
          padding:7px 16px; border-radius:8px; border:1px solid color-mix(in srgb, var(--status-success) 30%, transparent);
          background:color-mix(in srgb, var(--status-success) 12%, transparent); color:var(--status-success); font-size:13px; font-weight:600;
          cursor:pointer; transition:all .2s;
        }
        .nusach-copy:hover { background:color-mix(in srgb, var(--status-success) 22%, transparent); }
        .nusach-copy.copied { background:color-mix(in srgb, var(--status-success) 25%, transparent); color:var(--text-on-accent); }

        /* Bookmarklet block */
        .bookmarklet-block {
          margin:10px 0; padding:14px; background:color-mix(in srgb, var(--accent-primary) 8%, transparent);
          border:1px solid color-mix(in srgb, var(--accent-primary) 25%, transparent); border-radius:10px;
        }
        .bookmarklet-header { font-weight:700; color:var(--accent-primary); margin-bottom:6px; }
        .bookmarklet-desc { font-size:13px; color:var(--text-muted); margin-bottom:10px; }
        .bookmarklet-btn {
          display:inline-block; padding:10px 20px; background:var(--copper-600);
          color:var(--text-on-accent); border-radius:8px; text-decoration:none; font-weight:600;
          font-size:14px; cursor:grab;
        }
        .bookmarklet-btn:hover { background:var(--accent-hover); }
        .bookmarklet-steps { margin-top:12px; font-size:13px; color:var(--text-muted); }
        .bookmarklet-steps ol { padding-right:20px; margin:6px 0 0; }
        .bookmarklet-steps li { margin:4px 0; }
        .bookmarklet-steps a { color:var(--copper-600); }
        @media (max-width:760px) {
          .bookmarklet-block { display:none; }
        }

        /* Typing cursor */
        .typing-cursor { animation:blink 1s infinite; color:var(--accent-primary); font-weight:300; }
        @keyframes blink { 0%,100%{opacity:1} 50%{opacity:0} }

        .typing { display:flex !important; gap:6px; align-items:center; padding:16px 20px !important; }
        .typing span { width:7px; height:7px; background:var(--accent-primary); border-radius:50%; animation:bop 1.2s infinite; }
        .typing span:nth-child(2) { animation-delay:.2s; }
        .typing span:nth-child(3) { animation-delay:.4s; }
        @keyframes bop { 0%,60%,100%{transform:translateY(0)} 30%{transform:translateY(-6px)} }

        /* Attachment preview above input */
        .attachment-preview {
          display:flex; align-items:center; gap:10px; padding:8px 18px;
          border-top:1px solid var(--border-default); background:var(--stone-900);
        }
        .attach-thumb { width:48px; height:48px; border-radius:8px; object-fit:cover; }
        .attach-file-name { font-size:12.5px; color:var(--text-secondary); }
        .attach-remove {
          margin-right:auto; background:transparent; border:none; color:var(--text-secondary);
          cursor:pointer; font-size:14px; padding:4px 8px; border-radius:4px;
        }
        .attach-remove:hover { color:var(--status-urgent); }

        /* Message attachments */
        .msg-attachment { margin-bottom:8px; }
        .msg-attach-img { max-width:200px; max-height:150px; border-radius:10px; }
        .msg-attach-file { font-size:12px; color:var(--text-secondary); background:var(--surface-hover); padding:6px 10px; border-radius:6px; }

        /* Chat input row */
        .chat-inp-row { display:flex; gap:8px; padding:14px 18px; border-top:1px solid var(--border-default); align-items:flex-end; }
        .attach-btn, .camera-btn, .voice-btn {
          width:36px; height:36px; border-radius:8px; border:1px solid var(--border-default);
          background:var(--stone-950); color:var(--text-secondary); font-size:16px; cursor:pointer;
          display:flex; align-items:center; justify-content:center; flex-shrink:0;
          transition:all .2s ease;
        }
        .attach-btn:hover, .camera-btn:hover, .voice-btn:hover { border-color:var(--stone-700); color:var(--stone-300); }
        .camera-btn { display:none; } /* shown only on mobile */
        .voice-btn.recording { background:color-mix(in srgb, var(--status-urgent) 15%, transparent); border-color:var(--status-urgent); color:var(--status-urgent); animation:pulse 1.5s infinite; }

        .chat-inp {
          flex:1; padding:9px 16px; background:var(--surface-input); border:1px solid var(--border-default); border-radius:8px;
          color:var(--text-primary); font-family:'Heebo',sans-serif; font-size:14px; direction:rtl; outline:none;
          transition:border-color var(--duration-fast) var(--ease-out-quad); resize:none; min-height:36px; max-height:80px; line-height:1.5;
        }
        .chat-inp-multi { max-height:120px; }
        .chat-inp:focus { border-color:var(--accent-primary); }
        .chat-inp::placeholder { color:var(--text-muted); }
        .chat-send {
          width:42px; height:36px; background:var(--accent-primary);
          border:none; border-radius:6px; color:var(--text-on-accent); font-size:17px; font-weight:700; cursor:pointer;
          transition:background var(--duration-fast) var(--ease-out-quad); flex-shrink:0;
        }
        .chat-send:hover:not(:disabled) { background:var(--accent-hover); }
        .chat-send:disabled { background:var(--border-default); cursor:not-allowed; color:var(--text-muted); }
        .chat-disclaimer { font-size:11.5px; color:var(--stone-400); text-align:center; padding:4px 8px; border-top:1px solid var(--border-subtle); }

        /* ── Token Badge ── */
        .token-badge {
          display:inline-flex; align-items:center; gap:4px;
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:4px;
          padding:4px 10px; font-size:11px; color:var(--stone-50); cursor:pointer;
          transition:all .2s; margin-inline-start:auto;
          font-family:'IBM Plex Mono',monospace; font-weight:600; letter-spacing:-0.02em;
        }
        .token-badge:hover { border-color:var(--accent-primary); }
        .tb-green { color:var(--status-success); border-color:color-mix(in srgb, var(--status-success) 30%, transparent); }
        .tb-yellow { color:var(--accent-primary); border-color:color-mix(in srgb, var(--accent-primary) 30%, transparent); }
        .tb-red { color:var(--status-urgent); border-color:color-mix(in srgb, var(--status-urgent) 30%, transparent); }

        /* ── Token Expand (inline in sub row) ── */
        .chat-sub-row {
          display:flex; align-items:center; gap:10px; margin-top:2px;
        }
        .token-expand {
          display:inline-flex; align-items:center; gap:4px;
          background:none; border:none; cursor:pointer; padding:0;
          font-family:'IBM Plex Mono',monospace;
        }
        .token-expand-sum {
          font-size:11px; font-weight:600; color:var(--stone-400);
          letter-spacing:-0.02em;
        }
        .token-expand-unit {
          font-size:9.5px; font-weight:400; color:var(--text-muted);
          font-family:Heebo,sans-serif; letter-spacing:0.02em;
        }
        .token-expand-caret {
          display:inline-block; width:0; height:0;
          border-inline-start:3.5px solid transparent;
          border-inline-end:3.5px solid transparent;
          border-top:4px solid var(--stone-600);
          transition:transform var(--duration-fast) var(--ease-out-quad);
        }
        .token-expand-caret.open { transform:rotate(180deg); }
        .token-expand:hover .token-expand-sum { color:var(--stone-300); }
        .token-expand:hover .token-expand-caret { border-top-color:var(--stone-400); }

        /* ── Feature Ledger ── */
        .feature-ledger {
          border-top:1px solid var(--border-subtle);
          padding:0 20px;
          animation:fadeIn .12s;
        }
        .ledger-row {
          display:grid; grid-template-columns:3px 1fr 48px 42px;
          gap:0 10px; align-items:center;
          padding:7px 0;
          border-bottom:1px solid color-mix(in srgb, var(--overlay-ink) 3%, transparent);
        }
        .ledger-row:last-of-type { border-bottom:none; }
        .ledger-indicator {
          width:3px; height:14px; border-radius:1px;
          background:var(--stone-700); transition:background var(--duration-fast);
        }
        .ledger-on .ledger-indicator { background:var(--olive-400); }
        .ledger-locked .ledger-indicator { background:var(--stone-800); }
        .ledger-name {
          font-size:12px; font-weight:500; color:var(--text-secondary);
          letter-spacing:-0.01em;
        }
        .ledger-on .ledger-name { color:var(--stone-300); }
        .ledger-locked .ledger-name { color:var(--stone-600); }
        .ledger-cost {
          font-size:10.5px; font-family:'IBM Plex Mono',monospace;
          font-weight:500; color:var(--stone-500); text-align:left;
          letter-spacing:-0.02em;
        }
        .ledger-on .ledger-cost { color:var(--stone-400); }
        .ledger-status {
          font-size:9.5px; font-weight:600; letter-spacing:0.03em;
          text-align:center; font-family:Heebo,sans-serif;
        }
        .ledger-fixed {
          color:var(--olive-400); opacity:.7;
        }
        .ledger-upgrade {
          color:var(--accent-primary); background:none; border:none;
          cursor:pointer; padding:0; font-family:Heebo,sans-serif;
          font-size:9.5px; font-weight:600;
        }
        .ledger-upgrade:hover { text-decoration:underline; }
        .ledger-toggle {
          color:var(--stone-600); background:none; border:none;
          cursor:pointer; padding:2px 0; font-family:Heebo,sans-serif;
          font-size:9.5px; font-weight:600;
          transition:color var(--duration-fast);
        }
        .ledger-toggle:hover { color:var(--stone-400); }
        .ledger-toggle-on { color:var(--olive-400); }
        .ledger-toggle-on:hover { color:var(--status-urgent); }
        .ledger-total {
          display:grid; grid-template-columns:3px 1fr 48px 42px;
          gap:0 10px; align-items:center;
          padding:6px 0 8px;
          border-top:1px solid var(--border-subtle);
        }
        .ledger-total-label {
          grid-column:2; font-size:11px; font-weight:600;
          color:var(--stone-400); letter-spacing:0.02em;
        }
        .ledger-total-value {
          font-size:11px; font-family:'IBM Plex Mono',monospace;
          font-weight:700; color:var(--stone-200); letter-spacing:-0.02em;
        }
        .feature-switch-sm {
          position:relative; width:28px; height:16px; display:inline-block;
        }
        .feature-switch-sm input { opacity:0; width:0; height:0; }
        .feature-slider-sm {
          position:absolute; inset:0; background:var(--stone-700); border-radius:8px;
          cursor:pointer; transition:background .15s;
        }
        .feature-slider-sm::before {
          content:""; position:absolute; width:12px; height:12px; border-radius:50%;
          background:#fff; top:2px; left:2px; transition:transform .15s;
        }
        .feature-switch-sm input:checked + .feature-slider-sm { background:var(--status-success); }
        .feature-switch-sm input:checked + .feature-slider-sm::before { transform:translateX(12px); }
        .feature-panel-title {
          font-size:12px; font-weight:700; color:var(--stone-50); margin-bottom:10px;
        }
        .feature-beta {
          font-size:10px; color:var(--status-success); background:color-mix(in srgb, var(--status-success) 10%, transparent);
          padding:2px 8px; border-radius:6px; margin-right:8px; font-weight:400;
        }
        .feature-row {
          display:flex; align-items:center; gap:8px; padding:7px 0;
          border-bottom:1px solid color-mix(in srgb, var(--overlay-ink) 4%, transparent);
        }
        .feature-row:last-of-type { border-bottom:none; }
        .feature-locked { opacity:.45; }
        .feature-icon { font-size:16px; flex-shrink:0; width:24px; text-align:center; }
        .feature-info { flex:1; min-width:0; }
        .feature-label { font-size:12px; color:var(--stone-50); font-weight:600; display:block; }
        .feature-desc { font-size:10px; color:var(--text-muted); }
        .feature-cost { font-size:10px; color:var(--text-muted); flex-shrink:0; font-family:Heebo,sans-serif; }
        .feature-always {
          font-size:9px; color:var(--status-success); background:color-mix(in srgb, var(--status-success) 10%, transparent);
          padding:2px 6px; border-radius:6px; flex-shrink:0;
        }
        .feature-upgrade {
          font-size:10px; color:var(--accent-primary); background:color-mix(in srgb, var(--accent-primary) 10%, transparent);
          border:1px solid color-mix(in srgb, var(--accent-primary) 30%, transparent); border-radius:6px;
          padding:2px 8px; cursor:pointer; flex-shrink:0;
        }
        .feature-upgrade:hover { background:color-mix(in srgb, var(--accent-primary) 20%, transparent); }
        .feature-total {
          margin-top:8px; padding-top:8px; border-top:1px solid color-mix(in srgb, var(--overlay-ink) 6%, transparent);
          font-size:11px; color:var(--text-secondary); text-align:center;
        }
        .feature-total strong { color:var(--stone-50); }

        /* Feature toggle switch */
        .feature-switch {
          position:relative; width:34px; height:18px; flex-shrink:0;
        }
        .feature-switch input { opacity:0; width:0; height:0; position:absolute; }
        .feature-slider {
          position:absolute; inset:0; background:var(--border-subtle); border-radius:9px;
          cursor:pointer; transition:all .2s;
        }
        .feature-slider::before {
          content:""; position:absolute; width:14px; height:14px;
          border-radius:50%; background:var(--text-secondary);
          bottom:2px; right:2px; transition:all .2s;
        }
        .feature-switch input:checked + .feature-slider { background:color-mix(in srgb, var(--status-success) 20%, transparent); }
        .feature-switch input:checked + .feature-slider::before {
          background:var(--status-success); transform:translateX(-16px);
        }

        /* ── Pricing Modal ── */
        .pricing-overlay {
          position:fixed; top:0; left:0; right:0; bottom:0;
          background:rgba(0,0,0,.7); z-index:1000;
          display:flex; align-items:center; justify-content:center;
          padding:20px;
        }
        .pricing-modal {
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:8px;
          padding:32px 24px; max-width:760px; width:100%; position:relative;
          max-height:85vh; overflow-y:auto;
        }
        @media(max-width:640px){
          .pricing-overlay { padding:0; align-items:flex-end; }
          .pricing-modal { max-width:100%; border-radius:16px 16px 0 0; max-height:90vh; padding:24px 16px; }
        }
        .pricing-close {
          position:absolute; top:12px; left:12px; background:none; border:none;
          color:var(--text-muted); font-size:18px; cursor:pointer;
        }
        .pricing-close:hover { color:var(--stone-50); }
        .pricing-title {
          text-align:center; color:var(--stone-50); font-size:22px; margin-bottom:24px;
        }
        .phone-prompt { text-align:center; padding:20px 0; }
        .phone-prompt-desc {
          color:var(--text-secondary); font-size:14px; line-height:1.7;
          margin-bottom:20px; max-width:320px; margin-inline:auto;
        }
        .phone-prompt-input {
          display:block; width:100%; max-width:280px; margin:0 auto 20px;
          padding:12px 16px; font-size:18px; font-family:'Heebo',sans-serif;
          background:var(--stone-800); border:1px solid var(--border-default);
          border-radius:8px; color:var(--text-primary); text-align:center;
          letter-spacing:1px;
        }
        .phone-prompt-input:focus { border-color:var(--accent-primary); outline:none; }
        .phone-prompt-actions { display:flex; flex-direction:column; align-items:center; gap:12px; }
        .phone-prompt-back {
          background:none; border:none; color:var(--text-secondary); font-size:13px;
          cursor:pointer; font-family:'Heebo',sans-serif;
        }
        .phone-prompt-back:hover { color:var(--text-primary); }

        /* ── Payment Success ── */
        .payment-success-overlay {
          position:fixed; inset:0; background:rgba(0,0,0,.75); z-index:9999;
          display:flex; align-items:center; justify-content:center;
          animation:fadeIn .3s;
        }
        .payment-success-card {
          background:var(--stone-900); border:1px solid var(--status-success);
          border-radius:8px; padding:40px 32px; max-width:400px; width:90vw;
          text-align:center;
        }
        .payment-success-icon {
          width:56px; height:56px; border-radius:50%;
          background:color-mix(in srgb, var(--status-success) 15%, transparent); color:var(--status-success);
          font-size:28px; font-weight:700; display:flex; align-items:center;
          justify-content:center; margin:0 auto 20px;
        }
        .payment-success-card h3 {
          color:var(--stone-50); font-size:20px; font-weight:700; margin-bottom:12px;
        }
        .payment-success-card p {
          color:var(--text-secondary); font-size:14px; line-height:1.7; margin-bottom:8px;
        }
        .payment-success-sub {
          font-size:12.5px; color:var(--text-muted); margin-bottom:24px;
        }
        .payment-success-btn {
          background:var(--status-success); color:var(--text-on-accent); border:none; border-radius:6px;
          padding:12px 32px; font-size:15px; font-weight:700; cursor:pointer;
          font-family:'Heebo',sans-serif; transition:background .15s;
        }
        .payment-success-btn:hover { background:var(--status-success); }
        .pricing-grid {
          display:grid; grid-template-columns:repeat(4, 1fr);
          gap:12px;
        }
        @media(max-width:640px){
          .pricing-grid { grid-template-columns:repeat(2, 1fr); }
        }
        @media(max-width:380px){
          .pricing-grid { grid-template-columns:1fr; }
        }
        .plan-card {
          background:var(--stone-950); border:1px solid var(--border-subtle); border-radius:8px;
          padding:20px 16px; text-align:center; transition:border-color .2s;
          display:flex; flex-direction:column; justify-content:space-between;
        }
        .plan-card:hover { border-color:var(--accent-primary); }
        .plan-featured { border-color:var(--accent-primary); box-shadow:0 0 20px color-mix(in srgb, var(--accent-primary) 10%, transparent); }
        .plan-icon { font-size:22px; margin-bottom:8px; color:var(--accent-primary); }
        .plan-name { color:var(--stone-50); font-weight:600; font-size:16px; margin-bottom:4px; }
        .plan-price { color:var(--accent-primary); font-size:22px; font-weight:700; margin-bottom:4px; }
        .plan-period { font-size:13px; color:var(--text-secondary); font-weight:400; }
        .plan-desc { color:var(--text-secondary); font-size:12.5px; margin-bottom:14px; min-height:36px; }
        .plan-btn {
          width:100%; padding:8px; border-radius:8px; border:1px solid var(--border-subtle);
          background:var(--border-default); color:var(--stone-50); font-size:14px; cursor:pointer;
          font-family:Heebo,sans-serif; transition:all .2s;
        }
        .plan-btn:hover:not(:disabled) { background:var(--accent-primary); color:var(--text-on-accent); border-color:var(--accent-primary); }
        .plan-btn:disabled { opacity:.5; cursor:not-allowed; }
        .plan-btn-current { background:transparent; border-color:var(--status-success); color:var(--status-success); }
        .plan-btn-premium { background:linear-gradient(135deg,var(--accent-primary),var(--copper-600)); color:var(--text-on-accent); border:none; font-weight:600; }
        .plan-btn-premium:hover:not(:disabled) { box-shadow:0 4px 16px color-mix(in srgb, var(--accent-primary) 40%, transparent); }
        .checkout-loading-overlay {
          position:fixed; inset:0; z-index:1001;
          background:color-mix(in srgb, var(--stone-950) 85%, transparent);
          display:flex; align-items:center; justify-content:center;
          animation:fadeIn .2s ease;
        }
        @keyframes fadeIn { from{opacity:0} to{opacity:1} }
        .checkout-loading-box { text-align:center; }
        .checkout-loading-spinner {
          width:40px; height:40px; border:3px solid var(--stone-700);
          border-top-color:var(--accent-primary); border-radius:50%;
          margin:0 auto 20px; animation:spin .8s linear infinite;
        }
        @keyframes spin { to{transform:rotate(360deg)} }
        .checkout-loading-box p { color:var(--stone-300); font-size:15px; font-weight:500; font-family:Heebo,sans-serif; }

        /* ── Mobile Header (hidden on desktop) ── */
        .mobile-header { display:none; }
        .mobile-overlay { display:none; }
        .mobile-menu { display:none; }

        /* ── Legal Case ── */
        .case-section { max-width:800px; }
        .case-login-prompt {
          text-align:center; padding:60px 20px; background:var(--surface-deep); border:1px solid var(--border-subtle);
          border-radius:8px; margin-top:20px;
        }
        .case-login-icon { font-size:48px; margin-bottom:16px; }
        .case-login-prompt p { color:var(--text-secondary); margin-bottom:20px; font-size:15px; }
        .case-login-prompt .auth-btn { max-width:280px; margin:0 auto; }

        /* Stage Timeline */
        .stage-timeline {
          display:flex; gap:8px; overflow-x:auto; padding:16px 4px; margin-bottom:20px;
          scrollbar-width:thin; scrollbar-color:var(--border-default) transparent;
        }
        .stage-node {
          display:flex; flex-direction:column; align-items:center; gap:6px;
          min-width:72px; flex-shrink:0;
        }
        .stage-circle {
          width:40px; height:40px; border-radius:50%; background:var(--surface-card); border:2px solid var(--stone-700);
          display:flex; align-items:center; justify-content:center; font-size:16px;
          transition:all .3s ease;
        }
        .stage-node.done .stage-circle { background:color-mix(in srgb, var(--status-success) 15%, transparent); border-color:var(--status-success); }
        .stage-node.active .stage-circle {
          background:color-mix(in srgb, var(--status-urgent) 15%, transparent); border-color:var(--status-urgent);
          box-shadow:0 0 12px color-mix(in srgb, var(--status-urgent) 30%, transparent);
        }
        .stage-label { font-size:10.5px; color:var(--text-secondary); text-align:center; white-space:nowrap; }
        .stage-node.active .stage-label { color:var(--status-urgent); font-weight:700; }
        .stage-node.done .stage-label { color:var(--status-success); }

        /* Case Card */
        .case-card {
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:8px;
          padding:20px 24px; margin-bottom:16px;
        }
        .case-card-header { display:flex; align-items:center; gap:14px; margin-bottom:12px; }
        .case-card-icon { font-size:28px; }
        .case-card-header h3 { font-size:17px; font-weight:700; color:var(--stone-50); margin:0; }
        .case-card-desc { font-size:13.5px; color:var(--text-secondary); margin-top:2px; }
        .case-next-action {
          background:color-mix(in srgb, var(--accent-primary) 6%, transparent); border:1px solid color-mix(in srgb, var(--accent-primary) 15%, transparent);
          border-radius:10px; padding:12px 16px; font-size:13.5px; color:var(--stone-300);
        }
        .case-next-action strong { color:var(--accent-primary); }

        /* Countdown */
        .countdown-card {
          background:linear-gradient(135deg, color-mix(in srgb, var(--status-urgent) 10%, transparent), color-mix(in srgb, var(--accent-primary) 8%, transparent));
          border:1px solid color-mix(in srgb, var(--status-urgent) 25%, transparent); border-radius:8px;
          padding:28px; text-align:center; margin-bottom:16px;
        }
        .countdown-number {
          font-size:64px; font-weight:900; color:var(--status-urgent);
          line-height:1; margin-bottom:4px;
          text-shadow:0 0 20px color-mix(in srgb, var(--status-urgent) 30%, transparent);
        }
        .countdown-text { font-size:18px; font-weight:700; color:var(--stone-300); }
        .countdown-date { font-size:13px; color:var(--text-secondary); margin-top:4px; }
        .countdown-past { border-color:color-mix(in srgb, var(--status-success) 25%, transparent); background:linear-gradient(135deg, color-mix(in srgb, var(--status-success) 8%, transparent), color-mix(in srgb, var(--status-success-light) 5%, transparent)); }
        .countdown-past .countdown-number { color:var(--status-success); text-shadow:0 0 20px color-mix(in srgb, var(--status-success) 30%, transparent); }

        /* Prep Section */
        .prep-section {
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:8px;
          padding:20px 24px; margin-bottom:16px;
        }
        .prep-title { font-size:16px; font-weight:700; color:var(--accent-primary); margin-bottom:6px; }
        .prep-desc { font-size:13px; color:var(--text-secondary); margin-bottom:16px; }
        .prep-tasks { display:flex; flex-direction:column; gap:12px; }
        .prep-task {
          background:var(--surface-input); border:1px solid var(--border-default); border-radius:10px;
          padding:14px 16px; transition:all .2s ease;
        }
        .prep-task.checked { border-color:color-mix(in srgb, var(--status-success) 30%, transparent); background:color-mix(in srgb, var(--status-success) 5%, transparent); }
        .prep-check-label {
          display:flex; align-items:center; gap:10px; cursor:pointer;
          font-size:14.5px; font-weight:600; color:var(--stone-300);
        }
        .prep-check-label input[type="checkbox"] {
          width:18px; height:18px; accent-color:var(--status-success); cursor:pointer;
        }
        .prep-task.checked .prep-task-title { text-decoration:line-through; color:var(--text-secondary); }
        .prep-task-desc { font-size:12.5px; color:var(--text-secondary); margin:6px 0 8px 28px; line-height:1.5; }
        .prep-ask-btn {
          margin-right:28px; padding:6px 14px; border-radius:8px;
          border:1px solid color-mix(in srgb, var(--accent-primary) 20%, transparent); background:color-mix(in srgb, var(--accent-primary) 6%, transparent);
          color:var(--accent-primary); font-family:'Heebo',sans-serif; font-size:12.5px;
          font-weight:600; cursor:pointer; transition:all .2s ease;
        }
        .prep-ask-btn:hover { background:color-mix(in srgb, var(--accent-primary) 12%, transparent); }

        /* Injury Tips */
        .injury-tips { margin-bottom:16px; }
        .injury-tips h3 { font-size:16px; font-weight:700; color:var(--stone-50); margin-bottom:14px; }
        .tip-boxes { display:grid; grid-template-columns:repeat(auto-fill, minmax(260px, 1fr)); gap:12px; }
        .tip-box {
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:8px;
          padding:16px 18px;
        }
        .tip-box h4 { font-size:13.5px; font-weight:700; color:var(--stone-300); margin-bottom:10px; }
        .tip-box ul { list-style:none; padding:0; }
        .tip-box li { font-size:12.5px; color:var(--text-secondary); line-height:1.7; padding:2px 0; }
        .tip-box li::before { content:"• "; color:var(--accent-primary); }
        .tip-box-warn { border-color:color-mix(in srgb, var(--status-urgent) 20%, transparent); }
        .tip-box-warn h4 { color:var(--status-urgent); }
        .tip-box-warn li::before { color:var(--status-urgent); }

        /* Case Reminders */
        .case-reminders { margin-bottom:16px; }
        .case-reminders h3 { font-size:16px; font-weight:700; color:var(--stone-50); margin-bottom:12px; }
        .reminder-card {
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:10px;
          padding:14px 16px; margin-bottom:8px;
        }
        .reminder-header { display:flex; align-items:center; gap:8px; margin-bottom:6px; }
        .reminder-type { font-size:16px; }
        .reminder-header strong { flex:1; font-size:14px; color:var(--stone-300); }
        .reminder-dismiss {
          background:none; border:none; color:var(--text-secondary); font-size:14px;
          cursor:pointer; padding:2px 6px;
        }
        .reminder-card p { font-size:13px; color:var(--text-secondary); margin:0; }

        /* Next Step Card */
        .next-step-card {
          background: var(--bg-elevated);
          border: 1px solid var(--border-default);
          border-inline-start: 3px solid var(--copper-500);
          border-radius: 8px;
          padding: 20px 24px;
          margin-bottom: 24px;
        }
        .next-step-label {
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.1em;
          color: var(--copper-500);
          margin-bottom: 8px;
        }
        .next-step-text {
          font-size: 15px;
          color: var(--text-primary);
          line-height: 1.7;
          margin-bottom: 12px;
        }
        .next-step-btn {
          background: var(--copper-500);
          color: var(--text-inverse);
          font-weight: 700;
          font-size: 14px;
          padding: 8px 20px;
          border: none;
          border-radius: 6px;
          cursor: pointer;
          font-family: 'Heebo', sans-serif;
          transition: background 0.15s ease;
        }
        .next-step-btn:hover { background: var(--copper-600); }

        /* Medical Embed in Case */
        .case-medical-embed {
          margin: 24px 0;
          border: 1px solid var(--border-default);
          border-radius: 8px;
          overflow: hidden;
          max-height: 400px;
          overflow-y: auto;
        }
        .case-section-label {
          font-size: 12px;
          font-weight: 700;
          letter-spacing: 0.1em;
          color: var(--copper-500);
          padding: 16px 20px 8px;
        }

        /* Case Edit Button */
        .case-edit-btn {
          display:block; width:100%; padding:12px; border-radius:10px;
          border:1px solid var(--border-default); background:var(--surface-input); color:var(--text-secondary);
          font-family:'Heebo',sans-serif; font-size:14px; cursor:pointer;
          transition:all .2s ease; margin-bottom:16px;
        }
        .case-edit-btn:hover { border-color:var(--stone-700); color:var(--stone-300); }

        /* Case Modal */
        .case-modal-overlay {
          position:fixed; inset:0; background:rgba(0,0,0,.6); z-index:300;
          display:flex; align-items:center; justify-content:center; padding:16px;
        }
        .case-modal {
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:8px;
          padding:28px; max-width:500px; width:100%; max-height:85vh; overflow-y:auto;
        }
        .case-modal h3 { font-size:18px; font-weight:700; color:var(--stone-50); margin-bottom:20px; }

        /* Wizard */
        .case-wizard {
          background:var(--surface-deep); border:1px solid var(--border-subtle); border-radius:8px;
          padding:28px; margin-top:20px;
        }
        .wizard-step h3 { font-size:17px; font-weight:700; color:var(--stone-50); margin-bottom:18px; }
        .wizard-options { display:grid; grid-template-columns:repeat(3, 1fr); gap:10px; margin-bottom:20px; }
        .wizard-opt {
          display:flex; flex-direction:column; align-items:center; gap:8px;
          padding:16px 10px; border-radius:8px; border:1px solid var(--border-default);
          background:var(--surface-input); color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:13px; cursor:pointer; transition:all .2s ease;
        }
        .wizard-opt:hover { border-color:var(--stone-700); }
        .wizard-opt.selected { border-color:var(--status-urgent); background:color-mix(in srgb, var(--status-urgent) 8%, transparent); color:var(--stone-300); }
        .wizard-opt-icon { font-size:24px; }
        .wizard-stages { display:flex; flex-direction:column; gap:8px; margin-bottom:20px; max-height:360px; overflow-y:auto; }
        .wizard-stage {
          display:flex; align-items:center; gap:12px; padding:12px 16px;
          border-radius:10px; border:1px solid var(--border-default); background:var(--surface-input);
          color:var(--text-secondary); font-family:'Heebo',sans-serif; cursor:pointer;
          text-align:right; transition:all .2s ease;
        }
        .wizard-stage:hover { border-color:var(--stone-700); }
        .wizard-stage.selected { border-color:var(--status-urgent); background:color-mix(in srgb, var(--status-urgent) 8%, transparent); }
        .wizard-stage-icon { font-size:20px; flex-shrink:0; }
        .wizard-stage-label { font-size:14px; font-weight:600; color:var(--stone-300); }
        .wizard-stage-desc { font-size:11.5px; color:var(--text-secondary); margin-top:2px; }
        .wizard-field {
          display:block; margin-bottom:14px;
        }
        .wizard-field span {
          display:block; font-size:13px; color:var(--text-secondary); margin-bottom:4px; font-weight:500;
        }
        .wizard-field input, .wizard-field select, .wizard-field textarea {
          width:100%; padding:10px 14px; border-radius:8px; border:1px solid var(--border-default);
          background:var(--surface-input); color:var(--stone-300); font-family:'Heebo',sans-serif;
          font-size:14px; direction:rtl;
        }
        .wizard-field input:focus, .wizard-field select:focus, .wizard-field textarea:focus {
          outline:none; border-color:var(--status-urgent);
        }
        .wizard-nav { display:flex; gap:10px; justify-content:space-between; margin-top:20px; }
        .wizard-back {
          padding:10px 20px; border-radius:8px; border:1px solid var(--border-default);
          background:transparent; color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:14px; cursor:pointer;
        }
        .wizard-next {
          padding:10px 24px; border-radius:8px; border:none;
          background:linear-gradient(135deg,var(--copper-600),var(--status-urgent)); color:var(--text-on-accent);
          font-family:'Heebo',sans-serif; font-size:14px; font-weight:600;
          cursor:pointer; transition:all .2s ease;
        }
        .wizard-next:disabled { opacity:.4; cursor:default; }
        .wizard-submit { background:linear-gradient(135deg,var(--status-success),var(--status-success-light)); }

        /* Edit injury grid */
        .edit-injury-grid {
          display:grid; grid-template-columns:repeat(2, 1fr); gap:6px; margin-top:4px;
        }
        .edit-injury-opt {
          display:flex; align-items:center; gap:8px; padding:8px 12px;
          border-radius:8px; border:1px solid var(--border-default); background:var(--surface-input);
          color:var(--text-secondary); font-size:13px; cursor:pointer; transition:all .2s ease;
        }
        .edit-injury-opt.selected { border-color:var(--status-urgent); background:color-mix(in srgb, var(--status-urgent) 8%, transparent); color:var(--stone-300); }
        .edit-injury-opt input[type="checkbox"] { accent-color:var(--status-urgent); }

        /* Stage Toast */
        .stage-toast {
          position:fixed; bottom:24px; left:50%; transform:translateX(-50%);
          z-index:400; animation:slideUp .3s ease;
        }
        .stage-toast-content {
          background:var(--surface-card); border:1px solid color-mix(in srgb, var(--accent-primary) 30%, transparent);
          border-radius:8px; padding:14px 20px; display:flex;
          align-items:center; gap:14px; box-shadow:0 8px 32px rgba(0,0,0,.4);
          font-size:14px; color:var(--stone-300);
        }
        .stage-toast-btns { display:flex; gap:8px; }
        .stage-toast-yes {
          padding:6px 16px; border-radius:8px; border:none;
          background:var(--status-success); color:var(--text-on-accent); font-family:'Heebo',sans-serif;
          font-size:13px; font-weight:600; cursor:pointer;
        }
        .stage-toast-no {
          padding:6px 16px; border-radius:8px; border:1px solid var(--stone-700);
          background:transparent; color:var(--text-secondary); font-family:'Heebo',sans-serif;
          font-size:13px; cursor:pointer;
        }
        @keyframes slideUp {
          from { transform:translateX(-50%) translateY(20px); opacity:0; }
          to { transform:translateX(-50%) translateY(0); opacity:1; }
        }


        /* ══════════════ Phase 2 — structure ══════════════ */

        /* ── Wide sidebar (labels + groups) ── */
        .sidebar {
          width:264px; padding:20px 14px 16px; align-items:stretch; gap:0;
          border-left:1px solid var(--border-default); background:var(--bg-elevated);
        }
        .sb-brand { display:flex; align-items:center; gap:12px; padding:4px 8px 18px; border-bottom:1px solid var(--border-subtle); margin-bottom:14px; }
        .sb-brand-name { font-size:20px; font-weight:800; color:var(--text-primary); letter-spacing:-0.02em; line-height:1.1; }
        .sb-brand-tag { font-size:12.5px; color:var(--text-secondary); margin-top:3px; }
        .sidebar nav { align-items:stretch; gap:14px; flex:1; }
        .nav-group { display:flex; flex-direction:column; gap:2px; }
        .nav-group-label { font-size:11.5px; font-weight:700; color:var(--text-muted); letter-spacing:.06em; padding:0 12px 6px; text-transform:uppercase; }
        .sidebar .nav-btn {
          width:100%; height:auto; min-height:44px; justify-content:flex-start; gap:12px; padding:9px 12px;
          font-size:15px; font-weight:500; color:var(--text-secondary); text-align:right;
        }
        .sidebar .nav-btn:hover { color:var(--text-primary); }
        .sidebar .nav-btn.active { font-weight:700; }
        .sidebar .nav-lbl { display:inline; flex:1; }
        .sidebar .nav-btn::after { display:none; }
        .sidebar .nav-badge { display:inline-block; background:var(--accent-primary); color:var(--text-on-accent); font-size:11px; font-weight:700; padding:2px 8px; border-radius:999px; font-family:'IBM Plex Mono',monospace; }
        .sidebar .nav-badge-dot { display:none; }

        .sb-help { display:flex; flex-direction:column; gap:2px; border-top:1px solid var(--border-subtle); padding-top:12px; margin-top:12px; }
        .sb-help-row {
          position:relative; display:flex; align-items:center; gap:12px; min-height:40px; padding:6px 12px; border-radius:10px;
          background:transparent; border:none; color:var(--text-secondary); font-family:'Heebo',sans-serif; font-size:14px;
          text-decoration:none; cursor:pointer; text-align:right; width:100%; transition:background var(--duration-fast) var(--ease-out-quad), color var(--duration-fast) var(--ease-out-quad);
        }
        .sb-help-row:hover { background:var(--surface-hover); color:var(--text-primary); }
        .sb-help-row strong { font-family:'IBM Plex Mono',monospace; font-weight:600; letter-spacing:-0.02em; }
        .sb-help-icon { display:inline-flex; width:20px; justify-content:center; flex-shrink:0; }
        .sb-help-row.green .sb-help-icon { color:var(--status-success); }
        .sb-help-row.red .sb-help-icon { color:var(--status-urgent); }
        .sb-help-row.whatsapp .sb-help-icon { color:#25D366; }
        .sb-help-row::after {
          content:attr(data-tooltip); position:absolute; right:calc(100% + 10px); top:50%; transform:translateY(-50%);
          background:var(--text-primary); color:var(--bg-elevated); font-size:13px; font-weight:600; padding:6px 12px;
          border-radius:8px; white-space:nowrap; pointer-events:none; opacity:0; transition:opacity .15s ease; display:none; z-index:9999;
        }

        .sb-user { border-top:1px solid var(--border-subtle); padding-top:12px; margin-top:10px; }
        .sb-user-btn {
          position:relative; display:flex; align-items:center; gap:10px; width:100%; min-height:52px; padding:6px 8px; border-radius:12px;
          background:transparent; border:1px solid transparent; cursor:pointer; text-align:right; font-family:'Heebo',sans-serif;
          transition:background var(--duration-fast) var(--ease-out-quad), border-color var(--duration-fast) var(--ease-out-quad);
        }
        .sb-user-btn:hover, .sb-user-btn[aria-expanded="true"] { background:var(--surface-hover); border-color:var(--border-default); }
        .sb-user-btn .sb-mini-avatar { width:40px; height:40px; font-size:15px; border:none; background:var(--accent-primary); color:var(--text-on-accent); }
        .sb-user-meta { flex:1; min-width:0; display:flex; flex-direction:column; }
        .sb-user-name { font-size:14.5px; font-weight:700; color:var(--text-primary); white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
        .sb-user-sub { font-size:12.5px; color:var(--text-secondary); }
        .sb-user-chev { color:var(--text-muted); flex-shrink:0; }
        .sb-user .sb-popup { top:auto; bottom:0; left:auto; right:calc(100% + 12px); box-shadow:var(--shadow-lg); border-radius:14px; }

        /* ── Auth button ── */
        .auth-box { display:flex; flex-direction:column; gap:8px; }
        .auth-google-btn {
          display:flex; align-items:center; justify-content:center; gap:10px; width:100%; min-height:46px; padding:10px 16px;
          border-radius:10px; border:1px solid var(--border-default); background:var(--surface-card); color:var(--text-primary);
          font-family:'Heebo',sans-serif; font-size:15px; font-weight:700; cursor:pointer; position:relative;
          box-shadow:var(--shadow-sm); transition:border-color var(--duration-fast) var(--ease-out-quad), box-shadow var(--duration-fast) var(--ease-out-quad), transform var(--duration-fast) var(--ease-out-quad);
        }
        .auth-google-btn:hover:not(:disabled) { border-color:var(--border-accent); box-shadow:var(--shadow-md); transform:translateY(-1px); }
        .auth-google-btn:active:not(:disabled) { transform:translateY(0); }
        .auth-google-btn:disabled { opacity:.7; cursor:progress; }
        .auth-google-btn::after { display:none; }
        .google-g { flex-shrink:0; background:#fff; border-radius:50%; padding:2px; box-sizing:content-box; }
        .auth-spinner { width:18px; height:18px; border-radius:50%; border:2px solid var(--border-default); border-top-color:var(--accent-primary); animation:spin .8s linear infinite; flex-shrink:0; }
        @keyframes spin { to { transform:rotate(360deg); } }
        .auth-hint { font-size:12.5px; color:var(--text-muted); line-height:1.5; padding:0 4px; }
        .auth-inline-error { font-size:12.5px; color:var(--status-urgent); font-weight:600; padding:0 4px; }

        /* ── Auth toast ── */
        .auth-toast {
          position:fixed; bottom:clamp(16px,4vw,28px); left:50%; transform:translateX(-50%); z-index:10000;
          display:flex; gap:14px; align-items:flex-start; width:min(560px, calc(100vw - 32px));
          background:var(--bg-elevated); border:1px solid var(--border-default); border-inline-start:4px solid var(--status-urgent);
          border-radius:14px; padding:16px 18px; box-shadow:var(--shadow-lg); animation:toastIn .3s var(--ease-out-expo) both;
        }
        @keyframes toastIn { from { opacity:0; transform:translate(-50%, 12px); } to { opacity:1; transform:translate(-50%, 0); } }
        .auth-toast-icon { color:var(--status-urgent); flex-shrink:0; margin-top:2px; }
        .auth-toast-body { flex:1; min-width:0; }
        .auth-toast-body strong { display:block; font-size:16px; color:var(--text-primary); margin-bottom:4px; }
        .auth-toast-body p { font-size:14.5px; color:var(--text-secondary); line-height:1.55; }
        .auth-toast-actions { display:flex; flex-wrap:wrap; gap:8px; align-items:center; margin-top:12px; }
        .auth-toast-retry, .auth-toast-guest {
          min-height:38px; padding:6px 16px; border-radius:999px; font-family:'Heebo',sans-serif; font-size:14px; font-weight:700; cursor:pointer;
          transition:background var(--duration-fast) var(--ease-out-quad), color var(--duration-fast) var(--ease-out-quad);
        }
        .auth-toast-retry { background:var(--accent-primary); color:var(--text-on-accent); border:none; }
        .auth-toast-retry:hover { background:var(--accent-hover); }
        .auth-toast-guest { background:transparent; color:var(--text-primary); border:1px solid var(--border-default); }
        .auth-toast-guest:hover { background:var(--surface-hover); }
        .auth-toast-help { font-size:13.5px; color:var(--link-color); text-decoration:underline; text-underline-offset:3px; margin-inline-start:auto; }
        .auth-toast-close { background:transparent; border:none; color:var(--text-muted); font-size:16px; cursor:pointer; padding:4px 6px; border-radius:6px; flex-shrink:0; }
        .auth-toast-close:hover { color:var(--text-primary); background:var(--surface-hover); }

        /* ── Welcome hero ── */
        .welcome-screen { padding:8px 0 20px; }
        .welcome-hero { margin-bottom:28px; max-width:640px; }
        .welcome-eyebrow { display:inline-block; font-size:13px; font-weight:700; color:var(--accent-primary); background:var(--accent-soft); padding:4px 12px; border-radius:999px; margin-bottom:14px; }
        .welcome-title { font-size:clamp(28px,3.6vw,40px); font-weight:800; letter-spacing:-0.02em; line-height:1.15; color:var(--text-primary); margin-bottom:10px; }
        .welcome-subtitle { font-size:17px; color:var(--text-secondary); line-height:1.6; margin-bottom:0; }
        .welcome-card-featured { max-width:none; }
        .welcome-paths { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:14px; margin-top:16px; }
        .path-card {
          position:relative; display:flex; flex-direction:column; align-items:flex-start; gap:8px; text-align:right;
          background:var(--surface-card); border:1px solid var(--border-default); border-radius:14px; padding:20px 18px 18px;
          font-family:'Heebo',sans-serif; cursor:pointer; box-shadow:var(--shadow-sm); min-height:150px;
          animation:welcomeCardIn var(--duration-slow) var(--ease-out-expo) both;
          transition:border-color var(--duration-fast) var(--ease-out-quad), box-shadow var(--duration-fast) var(--ease-out-quad), transform var(--duration-fast) var(--ease-out-quad);
        }
        .path-card:hover { border-color:var(--border-accent); box-shadow:var(--shadow-md); transform:translateY(-2px); }
        .path-icon { display:inline-flex; width:42px; height:42px; align-items:center; justify-content:center; border-radius:12px; background:var(--accent-soft); color:var(--accent-primary); margin-bottom:2px; }
        .path-title { font-size:17px; font-weight:700; color:var(--text-primary); line-height:1.3; }
        .path-desc { font-size:14px; color:var(--text-secondary); line-height:1.55; }
        .path-cta { position:absolute; left:16px; top:20px; width:34px; height:34px; display:inline-flex; align-items:center; justify-content:center; border-radius:50%; background:var(--surface-deep); color:var(--accent-primary); font-size:18px; opacity:.7; transition:opacity .2s, transform .2s, background .2s; }
        .path-card:hover .path-cta { opacity:1; transform:translateX(-3px); background:var(--accent-soft); }
        .welcome-specialists { align-items:flex-start; max-width:none; margin-top:26px; }
        .specialists-row { justify-content:flex-start; }
        .trust-strip { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:10px; margin-top:28px; }
        .trust-item {
          display:flex; align-items:center; gap:12px; padding:12px 14px; border-radius:12px; text-decoration:none;
          background:var(--surface-deep); border:1px solid var(--border-subtle); color:inherit;
          transition:border-color var(--duration-fast) var(--ease-out-quad), background var(--duration-fast) var(--ease-out-quad);
        }
        a.trust-item:hover { border-color:var(--border-default); background:var(--surface-hover); }
        .trust-icon { display:inline-flex; width:34px; height:34px; align-items:center; justify-content:center; border-radius:10px; flex-shrink:0; background:var(--bg-elevated); border:1px solid var(--border-subtle); }
        .trust-icon.green { color:var(--status-success); }
        .trust-icon.red { color:var(--status-urgent); }
        .trust-icon.blue { color:var(--accent-primary); }
        .trust-text { display:flex; flex-direction:column; min-width:0; }
        .trust-text strong { font-size:14px; color:var(--text-primary); }
        .trust-text span { font-size:12.5px; color:var(--text-secondary); }
        .floating-tip { max-width:none; }

        /* ── Cards: category accent ── */
        .card { border-inline-start:4px solid var(--border-default); }
        .card[data-cat="כספי"]   { border-inline-start-color:var(--status-warning); }
        .card[data-cat="בריאות"] { border-inline-start-color:var(--status-success); }
        .card[data-cat="משפטי"]  { border-inline-start-color:var(--cat-blue); }
        .card[data-cat="לימודים"]{ border-inline-start-color:var(--cat-purple); }
        .card[data-cat="תעסוקה"] { border-inline-start-color:var(--cat-orange); }
        .card[data-cat="מיסים"]  { border-inline-start-color:var(--status-warning); }
        .card[data-cat="פנאי"]   { border-inline-start-color:var(--cat-cyan); }
        .chev { top:22px; left:18px; font-size:0; color:var(--text-muted); display:inline-flex; width:32px; height:32px; align-items:center; justify-content:center; border-radius:8px; background:var(--surface-deep); }
        .card:hover .chev { color:var(--text-primary); }
        .cat-badge[data-cat="כספי"]  { color:var(--status-warning); background:color-mix(in srgb, var(--status-warning) 14%, transparent); }
        .cat-badge[data-cat="בריאות"]{ color:var(--status-success); background:color-mix(in srgb, var(--status-success) 12%, transparent); }
        .cat-badge[data-cat="משפטי"] { color:var(--cat-blue); background:color-mix(in srgb, var(--cat-blue) 12%, transparent); }
        .cat-badge[data-cat="לימודים"]{ color:var(--cat-purple); background:color-mix(in srgb, var(--cat-purple) 12%, transparent); }
        .cat-badge[data-cat="תעסוקה"]{ color:var(--cat-orange); background:color-mix(in srgb, var(--cat-orange) 12%, transparent); }
        .cat-badge[data-cat="מיסים"] { color:var(--status-warning); background:color-mix(in srgb, var(--status-warning) 14%, transparent); }
        .cat-badge[data-cat="פנאי"]  { color:var(--cat-cyan); background:color-mix(in srgb, var(--cat-cyan) 12%, transparent); }

        /* ── Page header accent ── */
        .pg-hdr { padding-bottom:18px; border-bottom:1px solid var(--border-subtle); }
        .pg-hdr h1::before { content:""; display:block; width:44px; height:4px; border-radius:2px; background:var(--accent-primary); margin-bottom:14px; }

        /* ── Collapsed sidebar (tablet / small desktop) ── */
        @media (min-width:761px) and (max-width:1120px) {
          .sidebar { width:76px; padding:16px 10px 12px; align-items:center; }
          .sb-brand { padding:0 0 14px; justify-content:center; }
          .sb-brand-text, .nav-group-label, .sidebar .nav-lbl, .sidebar .nav-badge, .sb-help-text, .sb-user-meta, .sb-user-chev, .auth-google-lbl, .auth-hint, .auth-inline-error { display:none; }
          .sidebar .nav-btn { width:44px; min-height:44px; padding:0; justify-content:center; }
          .sidebar .nav-btn::after, .sb-help-row::after, .auth-google-btn::after, .sb-user-btn::after { display:block; }
          .sidebar .nav-btn:hover::after, .sb-help-row:hover::after, .auth-google-btn:hover::after, .sb-user-btn:hover::after { opacity:1; }
          .sidebar .nav-badge-dot { display:block; }
          .nav-group { align-items:center; }
          .sb-help { align-self:stretch; align-items:center; }
          .sb-help-row { width:44px; min-height:44px; justify-content:center; padding:0; }
          .sb-user { align-self:stretch; display:flex; justify-content:center; }
          .sb-user-btn { width:52px; justify-content:center; padding:4px; }
          .auth-google-btn { width:46px; padding:0; }
          .auth-google-btn::after, .sb-user-btn::after {
            content:attr(data-tooltip); position:absolute; right:calc(100% + 10px); top:50%; transform:translateY(-50%);
            background:var(--text-primary); color:var(--bg-elevated); font-size:13px; font-weight:600; padding:6px 12px;
            border-radius:8px; white-space:nowrap; pointer-events:none; opacity:0; transition:opacity .15s ease; z-index:9999;
          }
          .sb-user .sb-popup { bottom:0; right:calc(100% + 14px); }
        }
        @media (max-width:1000px) {
          .welcome-paths, .trust-strip { grid-template-columns:1fr; }
        }
        /* ── Mobile ── */
        @media (max-width:760px) {
          .root { flex-direction:column; }
          .sidebar { display:none; }
          .fixed-avatar-wrap { display:none; }

          /* Mobile header */
          .mobile-header {
            display:flex; align-items:center; justify-content:space-between;
            padding:10px 16px; background:var(--bg-elevated); border-bottom:1px solid var(--border-default);
            position:sticky; top:0; z-index:90; box-shadow:var(--shadow-sm);
          }
          .mobile-header .logo-icon-row { gap:8px; }
          .mobile-header .logo-main { font-size:22px; }

          /* Hamburger button */
          .hamburger-btn {
            display:flex; flex-direction:column; justify-content:center; gap:5px;
            width:44px; height:44px; padding:10px 10px; border:1px solid var(--border-default);
            border-radius:10px; background:transparent; cursor:pointer;
          }
          .hamburger-btn span {
            display:block; height:2px; background:var(--text-secondary); border-radius:2px;
            transition:all .2s ease;
          }
          .hamburger-btn:hover span { background:var(--stone-300); }

          /* Overlay */
          .mobile-overlay {
            display:block; position:fixed; inset:0; background:rgba(0,0,0,.55);
            z-index:200; animation:fadeIn .2s ease;
          }

          /* Side menu */
          .mobile-menu {
            display:flex; flex-direction:column; position:fixed; top:0; right:0;
            width:300px; max-width:85vw; height:100vh; background:var(--bg-elevated);
            border-left:1px solid var(--border-default); z-index:210; padding:24px 16px;
            transform:translateX(100%); transition:transform .3s ease;
            overflow-y:auto;
          }
          .mobile-menu.open { transform:translateX(0); }

          .mobile-menu-close {
            align-self:flex-start; background:transparent; border:none;
            color:var(--text-secondary); font-size:22px; cursor:pointer; padding:4px 8px;
            margin-bottom:16px; border-radius:6px; transition:all .2s ease;
          }
          .mobile-menu-close:hover { color:var(--text-primary); background:color-mix(in srgb, var(--overlay-ink) 5%, transparent); }

          .mobile-nav { display:flex; flex-direction:column; gap:4px; margin-bottom:16px; direction:rtl; }
          .mobile-nav .nav-btn { font-size:16px; padding:12px 14px; min-height:48px; width:100%; height:auto; justify-content:flex-start; gap:10px; }
          .mobile-nav .nav-lbl { display:inline; }
          .mobile-nav .nav-btn::after { display:none; }
          .mobile-nav .nav-badge-dot { display:none; }
          .mobile-nav .nav-badge { display:inline; }

          .mobile-menu-profile { border-top:1px solid var(--border-default); padding-top:14px; margin-bottom:14px; }
          .auth-google-btn { min-height:48px; font-size:16px; }
          .auth-toast { bottom:12px; }
          .welcome-hero { margin-bottom:20px; }
          .path-card { min-height:0; }
          .mobile-menu-footer {
            border-top:1px solid var(--border-default); padding-top:14px; margin-top:auto;
            display:flex; flex-direction:column; gap:6px;
          }

          .main { padding:20px 16px; }
          .pg-hdr h1 { font-size:24px; }
          .ev-grid { grid-template-columns:1fr; }
          .hat-row { gap:6px; }
          .hat-btn { padding:7px 10px; font-size:12.5px; gap:5px; border-radius:10px; }
          .hat-icon { font-size:15px; }
          .hat-label { font-size:12px; }
          .chat-wrap { height:calc(100vh - 300px); max-height:none; }
          .psycho-mode .chat-wrap-full { height:calc(100vh - 160px); }
          .camera-btn { display:flex; }
          .card:hover,.ev-card:hover,.update-card:hover { transform:none; }
          .wizard-options { grid-template-columns:repeat(2, 1fr); }
          .tip-boxes { grid-template-columns:1fr; }
          .countdown-number { font-size:48px; }
          .stage-toast-content { flex-direction:column; text-align:center; }
          .hotline:hover { transform:none; }
          .hat-row-mini { bottom:12px; left:12px; padding:6px 10px; }
        }
      `}</style>
      <WhatsAppButton />
      <AccessibilityWidget />
      {showConsent && (
        <div className="consent-banner" dir="rtl">
          <div className="consent-content">
            <p>השימוש ב<strong>מגן</strong> הוא לצרכי מידע כללי בלבד ואינו מהווה ייעוץ מקצועי. <strong>האחריות על השימוש במידע היא שלך.</strong></p>
            <div className="consent-actions">
              <button className="consent-accept" onClick={() => { try { localStorage.setItem("magen-consent", "1"); } catch {} setShowConsent(false); }}>מסכים, בואו נתחיל</button>
              <button className="consent-terms" onClick={() => { setView("terms"); setShowConsent(false); try { localStorage.setItem("magen-consent", "1"); } catch {} }}>קרא תנאי שימוש</button>
            </div>
          </div>
        </div>
      )}
      {showPricingGlobal && <PricingModal onClose={() => setShowPricingGlobal(false)} onSuccess={() => setShowPricingGlobal(false)} />}
      {showPortalAgent && <div className="portal-overlay" onClick={(e) => { if (e.target === e.currentTarget) setShowPortalAgent(false); }}>
        <div className="portal-container">
          <PortalAgent onClose={() => setShowPortalAgent(false)} onSaveReference={(ref) => console.log("Reference saved:", ref)} />
        </div>
      </div>}
      {showTour && <WalkthroughTour onComplete={() => setShowTour(false)} />}
      {showAgentChoice && <AgentChoiceModal onClose={() => setShowAgentChoice(false)} onChooseAgent={(task) => { setBrowserAgentTask(task); setShowBrowserAgent(true); }} />}
      {showBrowserAgent && <BrowserAgentView initialTask={browserAgentTask} onClose={() => { setShowBrowserAgent(false); setBrowserAgentTask(""); }} />}
    </>
  );
}

export async function getStaticProps() {
  const fs   = require("fs");
  const path = require("path");
  const read = f => JSON.parse(fs.readFileSync(path.join(process.cwd(),"data",f),"utf-8"));
  return {
    props: {
      rights:read("rights.json"), updates:read("updates.json"), events:read("events.json"),
      legalStages:read("legal-stages.json"), committeePrepData:read("committee-prep.json"), injuryProfiles:read("injury-profiles.json"),
    },
    revalidate: 1800,
  };
}
