import ActionDialog from "../components/ActionDialog.jsx";
import BookingCalendar from "./BookingCalendar.jsx";
import {WorkspacePageHeader} from "./WorkspaceShell.jsx";
import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { post, params } from "./client.js";
import {
  useStaff, useResource, Resource, Problem,
  PairSelect, pairKey, clinicDate, addDays,
  dateTime, recordUrl, AppointmentTable
} from "./ui.jsx";

const statuses = [
  "pending", "approved", "declined", "cancelled",
  "completed", "no_show", "expired"
];

export function Queue({ calendar = false }) {
  const { options, basePath } = useStaff();
  const zone = options.clinicTimeZone;
  const today = clinicDate(new Date(), zone);
  const search = new URLSearchParams(useLocation().search);
  const initial = {
    from: calendar ? today : search.get("from") || "",
    to: calendar ? addDays(today, 6) : search.get("to") || "",
    status: calendar ? "approved" : search.get("status") || "pending",
    upcoming: !calendar && search.get("upcoming") === "1" ? "1" : "",
    locationId: "", providerId: "", q: ""
  };

  const [draft, setDraft] = useState(initial);
  const [filters, setFilters] = useState(initial);
  const [offsets, setOffsets] = useState([0]);
  const [error, setError] = useState(null);
  const [actionMessage,setActionMessage]=useState("");

  const state = useResource("/requests?" + params({
    ...filters, ...(calendar ? {status:"approved"} : {}), offset: offsets.at(-1)
  }), {allPages:calendar});


  useEffect(() => {
    const timer = window.setInterval(()=>{if (!document.hidden) state.reload();},30000);
    return ()=>window.clearInterval(timer);
  },[state.reload]);

  function apply(next) {
    const value = calendar
      ? { ...next, status:"approved", from:next.from || today, to:next.to || addDays(today,6) }
      : { ...next };

    if (JSON.stringify(value) === JSON.stringify(filters)) {
      state.reload();
    }
    setDraft(value);
    setFilters(value);
    setOffsets([0]);
    setError(null);
  }

  function change(key, value) {
    setDraft(current => ({
      ...current,
      [key]: value,
      ...(key === "locationId" ? { providerId: "" } : {})
    }));
  }

  return (
    <section className={`staff-queue${calendar ? " staff-calendar-page" : ""}`}>
      <WorkspacePageHeader title={calendar ? "Appointment calendar" : "Appointment request queue"} eyebrow="Scheduling workspace" icon={calendar?"calendar":"appointments"} description={calendar ? "Only approved appointments are shown. Choose a custom date range of up to 93 days. The default is today and the following six days." : "Every request, thoughtfully managed. Review patient details, confirm appointments, and keep the day running smoothly."}><span className="workspace-page-note">Clinic time · {zone}{!calendar&&" · All dates shown by default"}</span></WorkspacePageHeader>

      <form className="staff-grid staff-queue-filters" onSubmit={event => {
        event.preventDefault();
        if (
          draft.q &&
          !/^[a-f0-9]{32}$/.test(draft.q) &&
          !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(draft.q)
        ) {
          setError(new Error(
            "Enter the full request reference or exact patient email."
          ));
          return;
        }
        if (Boolean(draft.from) !== Boolean(draft.to)) {
          setError(new Error(calendar ? "Choose both dates or clear both to return to the default seven-day range." : "Choose both dates or clear both to show all requests."));
          return;
        }
        if (draft.from && (draft.to < draft.from || (Date.parse(draft.to)-Date.parse(draft.from))/86400000 > 92)) {
          setError(new Error("Choose an end date on or after the start date, within 93 inclusive days."));
          return;
        }
        apply(draft);
      }}>
        <label>
          From
          <input type="date" required={Boolean(draft.to)} value={draft.from}
            onChange={e => change("from", e.target.value)} />
        </label>
        <label>
          Through
          <input type="date" required={Boolean(draft.from)} min={draft.from} max={draft.from ? addDays(draft.from,92) : undefined}
            value={draft.to}
            onChange={e => change("to", e.target.value)} />
        </label>
        {!calendar && <label>
          Status
          <select value={draft.status}
            onChange={e => change("status", e.target.value)}>
            <option value="">All statuses</option>
            <option value="pending,approved">
              Reserved — pending and approved
            </option>
            {statuses.map(status => (
              <option key={status} value={status}>
                {status.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>}
        <label>
          Exact reference / patient email
          <input type="search" autoComplete="off" maxLength={254}
            value={draft.q}
            onChange={e => change("q", e.target.value.trim())} />
        </label>
        <div className="staff-filter-buttons"><button>Apply filters</button><button type="button" onClick={()=>apply({from:calendar?today:"",to:calendar?addDays(today,6):"",status:calendar?"approved":"pending",upcoming:"",locationId:"",providerId:"",q:""})}>Reset filters</button><button type="button" onClick={state.reload}>Refresh</button></div>
      </form>

      <Problem error={error} />
      <p>
        <Link to={calendar ? basePath + "/appointments" : basePath + "/calendar"}>
          {calendar ? "Open queue" : "Open calendar"}
        </Link>
      </p>

      <Resource state={state}>{data => (
        <>
          <p className="staff-help">
            {data.total} matching {calendar ? "approved " : ""}{data.total === 1 ? "appointment" : "appointments"} · {filters.from ? "Selected date range" : filters.upcoming ? "Upcoming only" : "All dates"}.{!calendar && " Status counts below use the same date and search filters."}
          </p>
          {!calendar && <div className="staff-counts">
            {Object.entries(data.counts).map(([status, count]) => (
              <button key={status} aria-pressed={filters.status === status}
                onClick={() => apply({ ...filters, status })}>
                <span>{status.replaceAll("_", " ")}</span>
                <strong>{count}</strong>
              </button>
            ))}
          </div>}

          {calendar && (
            <>
              <AppointmentCalendar key={`${filters.from}:${filters.to}:${filters.q}`} items={data.items} from={filters.from} to={filters.to} zone={zone} basePath={basePath}/>
              <h2>Approved patient appointments</h2>
            </>
          )}

          <p role="status" className="staff-queue-action-message">{actionMessage}</p>
          <AppointmentTable items={calendar ? data.items.filter(item=>item.status === "approved") : data.items} zone={zone} onActionSaved={result=>{setActionMessage(result.message||"Appointment updated.");state.reload();}} />
          {!calendar && <div className="staff-actions">
            <button disabled={offsets.length === 1}
              onClick={() => setOffsets(value => value.slice(0, -1))}>
              Previous page
            </button>
            <span>Page {offsets.length}</span>
            <button disabled={data.nextOffset == null}
              onClick={() => setOffsets(value => [
                ...value, data.nextOffset
              ])}>
              Next page
            </button>
          </div>}
        </>
      )}</Resource>
    </section>
  );
}

export function AppointmentCalendar({items,from,to,zone,basePath}) {
 const days=Array.from({length:(Date.parse(to)-Date.parse(from))/86400000+1},(_,n)=>addDays(from,n));
 return <div className="staff-calendar-board">
  <div className="staff-calendar-board-heading"><div><h2>Doctor’s schedule</h2><p>{from} – {to}</p></div><span className="staff-status staff-status--approved">Approved only</span></div>
  <div className="staff-calendar-track" role="region" aria-label="Approved appointment calendar, scroll horizontally to see more dates" tabIndex={0}>
   {days.map(day=>{
    const appointments=items.filter(item=>item.status==="approved"&&clinicDate(item.startsAt,zone)===day);
    const date=new Date(day+"T12:00:00Z");
    return <section className="staff-calendar-day" key={day} aria-label={day}>
     <header><div><span>{new Intl.DateTimeFormat("en-US",{weekday:"short",timeZone:"UTC"}).format(date)}</span><h3>{new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",timeZone:"UTC"}).format(date)}</h3></div><span className="staff-calendar-day-count">{appointments.length}</span></header>
     {!appointments.length&&<p className="staff-calendar-empty">No approved appointments</p>}
     {appointments.map(item=><Link className="staff-calendar-booking" key={item.reference} to={recordUrl(item.reference,basePath)}><time>{new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:zone}).format(new Date(item.startsAt))} – {new Intl.DateTimeFormat("en-US",{hour:"numeric",minute:"2-digit",timeZone:zone}).format(new Date(item.endsAt))}</time><strong>{item.patient?.name||"Patient"}</strong><span>{item.patient?.phone||item.patient?.email}</span><small>View request →</small></Link>)}
    </section>;
   })}
  </div>
 </div>;
}

export function Availability() {
 return <><BookingCalendar/><details className="staff-panel doctor-advanced-hours"><summary>Change your regular weekly hours</summary><AdvancedAvailability/></details></>;
}

function AdvancedAvailability() {
  const { options, pairsFor, basePath } = useStaff();
  const pairs = pairsFor("availability");
  const [pair, setPair] = useState(pairs[0] ? pairKey(pairs[0]) : "");
  const from = options.minDate;
  const to = addDays(options.minDate,29)<options.maxDate?addDays(options.minDate,29):options.maxDate;
  const [message, setMessage] = useState("");

  const selected = pairs.find(p => pairKey(p) === pair);
  const scope = selected && from && to && from <= to ? {
    locationId: Number(selected.locationId),
    providerId: Number(selected.providerId), from, to
  } : null;

  const state = useResource(
    scope ? "/availability?" + params(scope) : null
  );

  return (
    <section>
      <p className="staff-eyebrow">Scheduling controls</p>
      <h2>Regular weekly hours</h2>
      <p>
        Update the hours you usually see patients. Use the calendar above for individual days and appointment times. Existing appointments are never automatically cancelled or moved.
      </p>
      <div className="staff-grid">
        {pairs.length > 1 && <PairSelect pairs={pairs} value={pair} onChange={setPair} />}

      </div>
      {!scope && <p role="alert">Choose a valid date range.</p>}
      <p role="status">{message}</p>
      <Resource state={state}>{data => (
        <AvailabilityEditor
          key={JSON.stringify(scope)}
          data={data} scope={scope} reload={state.reload}
          saved={text => {
            setMessage(text);
            state.reload();
          }}
        />
      )}</Resource>
    </section>
  );
}

function AvailabilityEditor({ data, scope, reload, saved }) {
  const { options, basePath } = useStaff();
  const [weekly, setWeekly] = useState(data.weekly);
  const [exceptions, setExceptions] = useState(data.exceptions);
  const [preview, setPreview] = useState(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  const days = [
    [1, "Monday"], [2, "Tuesday"], [3, "Wednesday"],
    [4, "Thursday"], [5, "Friday"], [6, "Saturday"], [7, "Sunday"]
  ];

  function resetPreview() {
    setPreview(null);
    setAcknowledged(false);
  }

  function edit(kind, index, patch) {
    resetPreview();
    (kind === "weekly" ? setWeekly : setExceptions)(rows =>
      rows.map((row, n) => n === index ? { ...row, ...patch } : row)
    );
  }

  function remove(kind, index) {
    resetPreview();
    (kind === "weekly" ? setWeekly : setExceptions)(rows =>
      rows.filter((_, n) => n !== index)
    );
  }

  function add(kind) {
    resetPreview();
    (kind === "weekly" ? setWeekly : setExceptions)(rows => [
      ...rows,
      kind === "weekly"
        ? { weekday: 1, open: "", close: "" }
        : { date: scope.from, closed: true, open: null, close: null }
    ]);
  }

  async function makePreview(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    resetPreview();
    try {
      if (new Set(exceptions.map(item => item.date)).size !== exceptions.length) {
        throw new Error("Use only one override per date.");
      }
      setPreview(await post("/availability/preview", {
        ...scope,
        weekly: weekly.map(row => ({
          weekday: Number(row.weekday), open: row.open, close: row.close
        })),
        exceptions: exceptions.map(row => row.closed
          ? { date: row.date, closed: true }
          : {
            date: row.date, closed: false,
            open: row.open, close: row.close
          })
      }));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  }

  function timeFields(kind, row, index) {
    return (
      <>
        <label>
          Open
          <input type="time" required disabled={Boolean(row.closed)}
            value={row.open || ""}
            onChange={e => edit(kind, index, { open: e.target.value })} />
        </label>
        <label>
          Close
          <input type="time" required disabled={Boolean(row.closed)}
            value={row.close || ""}
            onChange={e => edit(kind, index, { close: e.target.value })} />
        </label>
        <button type="button" onClick={() => remove(kind, index)}>
          Remove row {index + 1}
        </button>
      </>
    );
  }

  return (
    <>
      <form onSubmit={makePreview}>
        <fieldset disabled={busy}>
          <legend>Your regular working hours</legend>
          <p className="staff-help">
            Add each day and the hours you see patients. Days without working hours are closed. Opening and closing times must fall on the same day.
          </p>
          {weekly.map((row, index) => (
            <div className="staff-edit-row" key={index}>
              <label>
                Weekday
                <select value={row.weekday}
                  onChange={e => edit("weekly", index, {
                    weekday: Number(e.target.value)
                  })}>
                  {days.map(([number, name]) => (
                    <option key={number} value={number}>{name}</option>
                  ))}
                </select>
              </label>
              {timeFields("weekly", row, index)}
            </div>
          ))}
          <button type="button" onClick={() => add("weekly")}>
            Add working hours
          </button>
        </fieldset>


        <button disabled={busy}>
          {busy ? "Preparing preview…" : "Preview changes"}
        </button>
      </form>

      <Problem error={error} reload={reload} />

      {preview && (
        <ActionDialog title="Review working hours changes" onClose={()=>setPreview(null)} busy={busy} size="wide"><section className="staff-panel">
          <h2>Review scheduling impact</h2>
          <p>
            Preview expires{" "}
            {dateTime(preview.expiresAt, options.clinicTimeZone)}.
            New bookings or schedule changes invalidate it.
          </p>

          {!preview.conflicts.length
            ? <p>No existing reservation conflicts were found.</p>
            : (
              <ul>
                {preview.conflicts.map(item => (
                  <li key={item.reference}>
                    <Link to={recordUrl(item.reference, basePath)}>
                      {item.reference}
                    </Link>
                    {" · "}{item.status}
                    {" · "}{dateTime(item.startsAt, options.clinicTimeZone)}
                    {" – "}{dateTime(item.endsAt, options.clinicTimeZone)}
                  </li>
                ))}
              </ul>
            )}

          <form onSubmit={async event => {
            event.preventDefault();
            if (busy || !acknowledged) return;
            setBusy(true);
            setError(null);
            try {
              const result = await post("/availability/save", {
                previewId: preview.previewId,
                acknowledgeConflicts: true
              });
              saved(result.message);
            } catch (failure) {
              setError(failure);
            } finally {
              setBusy(false);
            }
          }}>
            <fieldset disabled={busy}>
              <legend>Confirm reviewed impact</legend>
              <label className="staff-check">
                <input type="checkbox" required checked={acknowledged}
                  onChange={e => setAcknowledged(e.target.checked)} />
                <span>
                  I reviewed the changes and conflicts. Saving changes
                  availability. Newly affected patients will receive a reschedule-request email. Existing appointments stay reserved until rescheduled or cancelled.
                </span>
              </label>
              <button disabled={!acknowledged || busy}>
                {busy ? "Saving…" : "Save reviewed availability"}
              </button>
            </fieldset>
          </form><Problem error={error} reload={reload}/>
        </section></ActionDialog>
      )}
    </>
  );
}
