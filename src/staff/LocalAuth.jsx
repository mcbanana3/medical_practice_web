import ActionDialog from "../components/ActionDialog.jsx";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { WorkspaceIcon } from "./WorkspaceShell.jsx";
import { practice } from "../content.js";
import { post, publicPost, params } from "./client.js";
import {
  useStaff, useResource, Resource, Problem, Confirm, Value
} from "./ui.jsx";

const authPaths = new Set([
  "/staff/login", "/staff/forgot-password", "/staff/reset-password",
  "/staff/activate", "/staff/recover", "/staff/verify-email"
]);
export const isLocalAuthPath = path => authPaths.has(path.replace(/^\/admin(?=\/)/,"/staff"));

function Password({ name = "password", label = "New password", current = false }) {
  const id = useId();
  const [visible,setVisible] = useState(false);
  return <div className="staff-password-field"><label htmlFor={id}>{label}</label><div className="staff-password-control">
    <input id={id} data-staff-password="" name={name} type={visible ? "text" : "password"} required minLength={current ? undefined : 8} maxLength={current ? 1024 : 256} autoComplete={current ? "current-password" : "new-password"}/>
    <button type="button" aria-label={(visible?"Hide ":"Show ")+label.toLowerCase()} aria-pressed={visible} onClick={()=>setVisible(value=>!value)}>{visible?"Hide":"Show"}</button>
  </div></div>;
}

export function LocalAuthPage({ onLogin, signedIn, home = "/staff" }) {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const adminPortal=pathname.startsWith("/admin/");
  const authBase=adminPortal?"/admin":"/staff";
  const tokenRef = useRef(null);
  if (tokenRef.current === null) {
    tokenRef.current = new URLSearchParams(typeof window === "undefined" ? "" : window.location.hash.slice(1))
      .get("token") || "";
  }
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState("");
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(
        window.history.state, "", window.location.pathname + window.location.search
      );
    }
  }, []);
  useEffect(() => {
    if (pathname.endsWith("/login") && signedIn) navigate(home, { replace: true });
  }, [pathname, signedIn, navigate, home]);

  const mode = pathname.split("/").at(-1);
  const titles = {
    login: "Practice team sign in",
    "forgot-password": "Reset your password",
    "reset-password": "Choose a new password",
    activate: "Set up your staff password",
    recover: "Use an offline recovery code",
    "verify-email": "Verify your new email"
  };
  const endpoint = {
    login: "/auth/login",
    "forgot-password": "/auth/forgot",
    "reset-password": "/auth/reset",
    activate: "/auth/activate",
    recover: "/auth/recover",
    "verify-email": "/auth/verify-email"
  }[mode];
  const needsToken = ["reset-password", "activate", "verify-email"].includes(mode);
  const changesPassword = ["reset-password", "activate", "recover"].includes(mode);

  return (
    <div className={"staff-auth-scene"+(adminPortal?" staff-auth-scene--admin":"")}><header className="staff-auth-header"><Link to="/" className="workspace-brand"><img className="workspace-practice-logo" src="/favicon.svg" alt="" aria-hidden="true" width="46" height="46"/><span>Harika Thummala<small>Internal Medicine</small></span></Link><Link to="/" className="staff-auth-return">Back to practice website <span aria-hidden="true">↗</span></Link></header>
    <div className="staff-auth-shell"><aside className="staff-auth-story"><div><span className="staff-auth-story-icon"><WorkspaceIcon name="access"/></span><p className="staff-auth-overline">{adminPortal?"Doctor & administrator access":"Your practice. Your people."}</p><h2>{adminPortal?<>Your practice.<br/>A complete view.</>:<>A calmer start<br/>to your workday.</>}</h2><p className="staff-auth-description">A thoughtful space to organise appointments, support patients, and keep the day moving.</p>
      <ul>{[["appointments","Appointments, in focus","Requests, schedules, and follow-up in one place."],["reviews","Every experience matters","Stay connected to patient feedback."],["access","Access that fits your role","Your account opens the tools assigned to you."]].map(([icon,title,text])=><li key={title}><WorkspaceIcon name={icon}/><div><strong>{title}</strong><p>{text}</p></div></li>)}</ul></div><div className="staff-auth-story-footer"><span>{practice.clinician}</span><span>Internal Medicine · Odessa, Texas</span></div></aside>
    <section className="staff-login staff-auth-card" aria-labelledby="staff-auth-title"><div className="staff-auth-card-top"><span className="staff-auth-badge"><WorkspaceIcon name="access"/>Private team access</span><span>{adminPortal?"Admin portal":"Staff portal"}</span></div>
      <h1 id="staff-auth-title">{mode === "login" ? (adminPortal?"Administrator sign in.":"Welcome back.") : titles[mode]}</h1>
      {mode === "login" && <p>Sign in with your practice email to continue. Doctors and administrators can use the same account in both portals.</p>}
      {mode === "forgot-password" && <p>Enter your staff email to request a single-use reset link.</p>}
      {mode === "recover" && (
        <p>Use one of your saved offline codes. Successful recovery revokes all old codes and sessions.</p>
      )}
      {needsToken && !tokenRef.current && (
        <p role="alert">Open the complete link from your email. Reloading after the link is opened removes its token from this screen.</p>
      )}
      <Problem error={error} />
      <p role="status">{message}</p>

      {!finished && (
        <form aria-busy={busy} onSubmit={async event => {
          event.preventDefault();
          const form = event.currentTarget;
          const data = Object.fromEntries(new FormData(form));
          if (changesPassword && data.password !== data.confirmation) {
            setError(new Error("The two passwords do not match."));
            return;
          }
          delete data.confirmation;
          if(mode === "login") data.portal=adminPortal?"admin":"staff";
          if (needsToken) data.token = tokenRef.current;
          setBusy(true);
          setError(null);
          try {
            const result = await publicPost(endpoint, data);
            form.reset();
            if (mode === "login") {
              await onLogin();
              // The selected portal chooses the destination; saved grants authorize access.
            } else {
              tokenRef.current = "";
              setFinished(true);
              setMessage(result.message);
            }
          } catch (failure) {
            setError(failure);
            form.querySelectorAll('[data-staff-password]').forEach(input => {
              input.value = "";
            });
          } finally {
            setBusy(false);
          }
        }}>
          <fieldset disabled={busy || (needsToken && !tokenRef.current)}>
            <legend>Account verification</legend>
            {["login", "forgot-password", "recover"].includes(mode) && (
              <label>
                Practice email
                <input name="email" type="email" required maxLength={254}
                  autoComplete={mode === "login" ? "username" : "email"} />
              </label>
            )}
            {mode === "login" && <Password current label="Password" />}
            {mode === "recover" && (
              <label>
                Backup recovery code
                <input name="code" required maxLength={100} autoComplete="off" spellCheck={false} />
              </label>
            )}
            {changesPassword && (
              <>
                <Password />
                <Password name="confirmation" label="Confirm new password" />
                <p className="staff-help">Use 8–128 characters. A longer, unique password is recommended.</p>
              </>
            )}
            <button>
              {busy ? "Working…" : mode === "login" ? "Sign in"
                : mode === "forgot-password" ? "Send reset instructions"
                  : mode === "verify-email" ? "Verify email" : "Save password"}
            </button>
          </fieldset>
        </form>
      )}

      <div className="staff-actions">
        {mode !== "login" && <Link to={authBase+"/login"}>Back to sign in</Link>}
        {mode === "login" && <Link to={authBase+"/forgot-password"}>Forgot password?</Link>}
        {["login", "forgot-password"].includes(mode) && (
          <Link to={authBase+"/recover"}>Use a backup code</Link>
        )}
      </div>
      {mode === "login" && <p className="staff-help"><Link to={adminPortal?"/staff/login":"/admin/login"}>{adminPortal?"Staff sign in":"Administrator sign in"}</Link></p>}
      <div className="staff-auth-invite-note"><WorkspaceIcon name="info"/><p>Team access is by invitation. Contact your practice administrator if you need an account.</p></div>
    </section></div><footer className="staff-auth-footer"><span>{practice.name}</span><span>{adminPortal?"Doctor and administrator workspace.":"Practice staff workspace."}</span></footer></div>
  );
}

function MutationForm({ title, path, children, button, confirmPassword, onDone, initiallyOpen=false }) {
  const [open,setOpen]=useState(initiallyOpen);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState("");

  return (
    <section className="staff-panel staff-account-action"><h2>{title}</h2>{message&&<p role="status">{message}</p>}<button type="button" onClick={()=>{setError(null);setOpen(true);}}>{title}</button>{open&&<ActionDialog title={title} onClose={()=>setOpen(false)} busy={busy}><form className="staff-panel" aria-busy={busy} onSubmit={async event => {
      event.preventDefault();
      const form = event.currentTarget;
      const body = Object.fromEntries(new FormData(form));
      if (confirmPassword && body.password !== body.confirmation) {
        setError(new Error("The two passwords do not match."));
        return;
      }
      delete body.confirmation;
      setBusy(true);
      setError(null);
      setMessage("");
      try {
        const result = await post(path, body);
        form.reset();
        setMessage(result.message || "Saved.");
        onDone?.(result);
      } catch (failure) {
        setError(failure);
        form.querySelectorAll('[data-staff-password]').forEach(input => {
          input.value = "";
        });
      } finally {
        setBusy(false);
      }
    }}>
      <Problem error={error} />
      <p role="status">{message}</p>
      <fieldset disabled={busy}>
        <legend>{title}</legend>
        {children}
        <button>{busy ? "Working…" : button || "Save"}</button>
      </fieldset>
    </form></ActionDialog>}</section>
  );
}

export function LocalAccount() {
  const {search}=useLocation();
  const state = useResource("/account");
  const [codes, setCodes] = useState([]);

  return (
    <section className="staff-account-settings">
      <Resource state={state}>{data => (
        <div className="staff-panel">
          <h2>Local staff profile</h2>
          <Value value={{
            Name: data.displayName, Email: data.email,
            "Doctor designation": data.isDoctor ? "Assigned" : "Not assigned"
          }} />
        </div>
      )}</Resource>

      <MutationForm title="Confirm identity" path="/auth/reauth" initiallyOpen={new URLSearchParams(search).get("fresh")==="1"}
        button="Confirm for sensitive changes">
        <p>Required before access-management changes if your last password confirmation was over five minutes ago.</p>
        <Password current name="currentPassword" label="Current password" />
      </MutationForm>

      <MutationForm title="Edit your display name" path="/account/name"
        onDone={() => state.reload()}>
        <label>
          Display name
          <input name="displayName" required maxLength={100} autoComplete="name" />
        </label>
      </MutationForm>

      <MutationForm title="Change password" path="/auth/change-password"
        confirmPassword button="Change password and sign out">
        <Password current name="currentPassword" label="Current password" />
        <Password />
        <Password name="confirmation" label="Confirm new password" />
        <p>All sessions and existing backup codes will be revoked.</p>
      </MutationForm>

      <MutationForm title="Change sign-in email" path="/auth/change-email">
        <Password current name="currentPassword" label="Current password" />
        <label>
          New email
          <input name="email" type="email" required maxLength={254} autoComplete="email" />
        </label>
        <p>The old address remains active until the new address is verified.</p>
      </MutationForm>

      <MutationForm title="Replace backup recovery codes" path="/auth/recovery-codes"
        button="Generate new backup codes"
        onDone={result => setCodes(result.codes || [])}>
        <Password current name="currentPassword" label="Current password" />
        <p>This immediately invalidates your previous backup codes.</p>
      </MutationForm>

      {codes.length > 0 && (
        <section className="staff-private-code" aria-label="New backup recovery codes">
          <h2>Save these codes offline now</h2>
          <p>They are shown only in this response. Hiding or leaving this screen removes them from view.</p>
          <ol>{codes.map(code => (
            <li key={code} style={{ overflowWrap: "anywhere" }}><code>{code}</code></li>
          ))}</ol>
          <button onClick={() => setCodes([])}>Hide codes</button>
        </section>
      )}
    </section>
  );
}

export function LocalAccess() {
  const { pairsFor, session, endSession, basePath } = useStaff();
  const pairs = pairsFor("access");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [offset,setOffset]=useState(0);
  const state = useResource("/access?" + params({ q: query || undefined, offset }));
  const [inviting,setInviting]=useState(false);
  const [inviteRoles, setInviteRoles] = useState(["scheduler"]);
  const [pending, setPending] = useState(null);
  const [message, setMessage] = useState("");
  const selectedPair = pairs[0];

  function roleFields(value, update, doctor=false) {
    return (
      <fieldset>
        <legend>Account access</legend>
        {["scheduler", "administrator"].map(role => (
          <label className="staff-check" key={role}>
            <input type="checkbox" disabled={doctor} checked={value.includes(role)}
              onChange={event => update(current => event.target.checked
                ? [role] : [])} />
            <span>{role === "administrator" ? "Admin — full practice access" : "Staff — appointments and reviews"}</span>
          </label>
        ))}
      </fieldset>
    );
  }

  function review(path, body, title) {
    setPending({ path, body, title });
  }

  return (
    <section className="team-access-page">
      <p className="staff-eyebrow">Explicit staff access</p>
      <h1>Staff accounts</h1>
      {state.data && <p className="staff-help">Administrator accounts: {state.data.adminCount}. You can invite additional administrators. The doctor retains admin access.</p>}
      <p>
        Accounts use local passwords. Disable access instead of deleting audit history.
        Admins have full practice access, including patient-reported medical information. Staff can manage appointments and reviews.
      </p>
      <p className="staff-help">Confirm sensitive actions with your own password directly in the action window.</p>
      <p role="status">{message}</p>

      <form className="staff-actions" onSubmit={event => {
        event.preventDefault();
        setOffset(0);
        if (query === search.trim()) state.reload();
        else setQuery(search.trim());
      }}>
        <label>
          Staff name — optional
          <input type="search" value={search} maxLength={100}
            onChange={e => setSearch(e.target.value)} />
        </label>
        <button>Filter staff</button>
        <button type="button" onClick={() => {
          setSearch(""); setQuery(""); setOffset(0);
          state.reload();
        }}>Clear</button>
      </form>

      <Resource state={state}>{data => (
        <>
          {!data.items.length && <p>No accounts are visible within your access scope.</p>}
          <div className="team-account-grid">{data.items.map(item => (
            <article className="staff-panel team-account-card" key={item.subject}>
              <header className="team-account-heading"><h2>{item.displayName}</h2><span className={"team-account-status "+(item.enabled?"team-account-status--enabled":"team-account-status--disabled")}>{item.enabled?"Enabled":"Disabled"}</span></header>
              <p className="team-account-email">{item.email}</p>
              <p className="team-account-role">{item.isDoctor ? "Doctor administrator" : item.grants.some(g=>g.role==="administrator") ? "Administrator" : "Staff"}</p>
              <p className="team-account-setup">{item.pending?"Password setup pending":"Password configured"}</p>
              <div className="staff-actions">
                <button type="button" className={item.enabled?"staff-button--danger":"team-enable-button"} disabled={!item.manageable || item.isDoctor&&item.enabled} title={item.isDoctor&&item.enabled?"The doctor administrator cannot be disabled.":undefined} onClick={() => review("/access/"+(item.enabled?"disable":"enable"), {subject:item.subject}, item.enabled?"Disable staff access":"Enable staff access")}>{item.enabled ? "Disable" : "Enable"}</button>
              </div>
              {!item.manageable && (
                <p className="staff-help">This account also has resource ownership outside your management scope.</p>
              )}
            </article>
          ))}</div>
          <nav className="staff-actions" aria-label="Staff account pages"><button type="button" disabled={offset===0} onClick={()=>setOffset(value=>Math.max(0,value-200))}>Previous</button><span>Page {Math.floor(offset/200)+1}</span><button type="button" disabled={data.nextOffset==null} onClick={()=>setOffset(data.nextOffset)}>Next</button></nav>
        </>
      )}</Resource>

      {selectedPair && <div className="staff-actions"><button type="button" onClick={()=>setInviting(true)}>Invite team member</button></div>}
      {selectedPair && inviting && (
        <ActionDialog title="Invite a team member" onClose={()=>setInviting(false)}><form className="staff-panel" onSubmit={event => {
          event.preventDefault();
          if (!inviteRoles.length) return;
          const body = Object.fromEntries(new FormData(event.currentTarget));
          review("/access/invite", {
            ...body,
            locationId: Number(selectedPair.locationId),
            providerId: Number(selectedPair.providerId),
            roles: [...inviteRoles]
          }, "Create staff invitation");
        }}>
          <h2>Invite staff</h2>
          <label>Display name<input name="displayName" required maxLength={100} /></label>
          <label>Email<input name="email" type="email" required maxLength={254} /></label>
          {roleFields(inviteRoles, setInviteRoles)}
          <p>The staff member sets their own password using a single-use email link.</p>
          <button disabled={!inviteRoles.length}>Review invitation</button>
        </form></ActionDialog>
      )}

      {pending && (
        <Confirm title={pending.title}
          acknowledgement="I reviewed the selected identity, permissions, and account impact."
          reload={state.reload}
          onCancel={() => setPending(null)}
          onConfirm={async form => {
            const currentPassword=String(form.get("currentPassword")||"");
            form.delete("currentPassword");
            // Verify identity before attempting the action; the server still enforces fresh auth.
            await post("/auth/reauth",{currentPassword});
            const result = await post(pending.path, {
              ...pending.body, impactConfirmed: true
            });
            setMessage(result.message);
            setInviting(false);
            state.reload();
            if (result.signedOut || (
              pending.body.subject === session.subject &&
              ["/access", "/access/disable", "/access/enable"].includes(pending.path)
            )) endSession();
          }}>
          <Value value={{
            Action: pending.title,
            Account: pending.body.email ||
              state.data?.items.find(i => i.subject === pending.body.subject)?.email,
            Name: pending.body.displayName,
            Roles: pending.body.roles
          }} />
          <div className="team-action-password"><Password current name="currentPassword" label="Your administrator password"/><p className="staff-help">Use your own password to authorize this action. It is not the staff member’s password.</p></div>
          <p>Account access and notification changes are committed together. Email is delivered afterward.</p>
        </Confirm>
      )}
    </section>
  );
}
