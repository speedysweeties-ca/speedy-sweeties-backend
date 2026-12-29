import { useEffect, useRef, useState } from "react";
import { API_V1_BASE_URL } from "./apiConfig";
import { useReleaseBlocker } from "./useReleaseBlocker";
import { defaultShiftEnd, localInput, monday, monthStart, moveDay, scheduleDay, scheduleZone, shiftOverlapsRequest, shiftTouchesDay } from "./scheduling";

type Driver = { id: string; firstName: string | null; lastName: string | null; isActive: boolean };
type Shift = { id: string; driverId: string; startsAt: string; endsAt: string; note: string; version: number };
type TimeOff = { id: string; driverId: string; startDate: string; endDate: string; status: string; note?: string; reviewNote?: string; version?: number };
type Schedule = { success: boolean; canManage: boolean; startDate: string; endDate: string; drivers: Driver[]; shifts: Shift[]; requests: TimeOff[] };
type Draft = { id?: string; version?: number; driverId: string; startLocal: string; endLocal: string; note: string };
const button = "rounded-lg bg-zinc-700 px-3 py-2 disabled:opacity-40";
const input = "mt-1 block w-full rounded-lg border border-zinc-600 bg-zinc-950 p-2 text-white";
const name = (driver: Driver) => [driver.firstName, driver.lastName].filter(Boolean).join(" ") || "Unnamed driver";
const stamp = (instant: string) => new Date(instant).toLocaleString("en-CA", { timeZone: scheduleZone, month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const shortDay = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-CA", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" });

export function DriverScheduling({ token, visible, isAdmin }: { token: string; visible: boolean; isAdmin: boolean }) {
  const [viewDay, setViewDay] = useState(() => scheduleDay());
  const week = monday(viewDay);
  const [data, setData] = useState<Schedule | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const mounted = useRef(true);
  const saveLock = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  useReleaseBlocker(Boolean(draft) || saving || Object.values(reviewNotes).some(Boolean));
  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController(); let active = true;
    void (async () => {
      await Promise.resolve();
      if (!active) return;
      setLoading(true); setError("");
      try {
        const params = new URLSearchParams({ startDate: week, endDate: moveDay(week, 6) });
        const response = await fetch(`${API_V1_BASE_URL}/driver-scheduling?${params}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
        });
        const body = await response.json();
        if (!response.ok || !body.success) throw new Error(body.message || "Could not load the schedule.");
        if (active) setData(body as Schedule);
      } catch (failure) {
        if (active) { setData(null); setError(failure instanceof Error ? failure.message : "Could not load the schedule."); }
      } finally { if (active) setLoading(false); }
    })();
    return () => { active = false; controller.abort(); };
  }, [token, week, refresh, visible]);

  async function mutate(path: string, body: object, method = "POST"): Promise<boolean> {
    if (saveLock.current) return false;
    saveLock.current = true; setSaving(true); setError(""); setMessage("");
    try {
      const response = await fetch(`${API_V1_BASE_URL}/driver-scheduling/${path}`, {
        method, headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(body), signal: AbortSignal.timeout(20000)
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || "Could not save this change.");
      if (mounted.current) { setRefresh(value => value + 1); setMessage("Saved."); }
      return true;
    } catch (failure) {
      if (mounted.current) setError(`${failure instanceof Error ? failure.message : "Could not confirm the save."} Refresh to check the current schedule before retrying.`);
      return false;
    } finally { saveLock.current = false; if (mounted.current) setSaving(false); }
  }
  const canManage = isAdmin && data?.canManage === true;
  const current = data?.startDate === week ? data : null;
  const days = Array.from({ length: 7 }, (_, index) => moveDay(week, index));
  const driverName = (id: string) => { const driver = data?.drivers.find(item => item.id === id); return driver ? name(driver) : "Driver"; };
  function changeWeek(next: string) { setViewDay(next); setMessage(""); }
  function addShift(driverId = "", day = viewDay < scheduleDay() ? scheduleDay() : viewDay) {
    setDraft({ driverId, startLocal: `${day}T09:30`, endLocal: defaultShiftEnd(day), note: "" });
    setMessage("");
  }
  function edit(shift: Shift) { setDraft({ id: shift.id, version: shift.version, driverId: shift.driverId, startLocal: localInput(shift.startsAt), endLocal: localInput(shift.endsAt), note: shift.note }); }

  return <section aria-label="Driver Scheduling" className="space-y-5 rounded-2xl border border-zinc-700 bg-zinc-900 p-4 sm:p-6">
    <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="text-2xl font-bold">Scheduling</h2><p className="mt-1 text-zinc-300">Driver shifts · Guelph time (America/Toronto)</p></div>{!isAdmin && <span className="rounded-full bg-zinc-800 px-3 py-1 text-sm">View only</span>}</div>
    <div className="flex flex-wrap items-center gap-3" aria-label="Month navigation">
      <button className={button} disabled={saving || Boolean(draft)} onClick={() => changeWeek(monthStart(viewDay, -1))}>Previous month</button>
      <label>Month<input type="month" className={input} value={viewDay.slice(0, 7)} disabled={saving || Boolean(draft)} onChange={event => { if (event.target.value) changeWeek(`${event.target.value}-01`); }} /></label>
      <button className={button} disabled={saving || Boolean(draft)} onClick={() => changeWeek(monthStart(viewDay, 1))}>Next month</button>
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <button className={button} disabled={saving || Boolean(draft)} onClick={() => changeWeek(moveDay(week, -7))}>Previous week</button>
      <button className={button} disabled={saving || Boolean(draft)} onClick={() => changeWeek(scheduleDay())}>This week</button>
      <button className={button} disabled={saving || Boolean(draft)} onClick={() => changeWeek(moveDay(week, 7))}>Next week</button>
      <label>Week of<input type="date" className={input} value={week} disabled={saving || Boolean(draft)} onChange={event => { if (event.target.value) changeWeek(event.target.value); }} /></label>
      <button className={button} disabled={loading || saving} onClick={() => setRefresh(value => value + 1)}>Refresh schedule</button>
      {canManage && <button className="rounded-lg bg-red-600 px-4 py-2 font-semibold disabled:opacity-40" disabled={saving || Boolean(draft)} onClick={() => addShift()}>Add shift</button>}
    </div>
    {canManage && <p className="text-sm text-zinc-300">Click a driver’s day box to add hours. Previous month and Next month open the week containing that month’s first day.</p>}
    {error && <p role="alert" className="rounded-lg bg-amber-950 p-3 text-amber-100">{error}</p>}
    {message && <p role="status" className="text-emerald-300">{message}</p>}
    {draft && isAdmin && <form className="rounded-xl border border-red-700 p-4" onSubmit={event => {
      event.preventDefault(); const { id, ...body } = draft;
      void mutate(id ? `shifts/${id}` : "shifts", body, id ? "PUT" : "POST").then(saved => { if (saved && mounted.current) setDraft(null); });
    }}>
      <h3 className="mb-3 text-lg font-semibold">{draft.id ? "Edit shift" : "Add shift"}</h3>
      <fieldset disabled={saving} className="grid gap-4 sm:grid-cols-2">
        <label>Driver<select required autoFocus={!draft.driverId} className={input} value={draft.driverId} disabled={Boolean(draft.id)} onChange={event => setDraft({ ...draft, driverId: event.target.value })}>
          <option value="">Choose a driver</option>{data?.drivers.filter(driver => driver.isActive || driver.id === draft.driverId).map(driver => <option key={driver.id} value={driver.id}>{name(driver)}{!driver.isActive ? " (inactive)" : ""}</option>)}
        </select></label>
        <label>Note for driver<input maxLength={500} className={input} value={draft.note} onChange={event => setDraft({ ...draft, note: event.target.value })} /></label>
        <label>Start — Guelph time<input required autoFocus={Boolean(draft.driverId)} type="datetime-local" className={input} value={draft.startLocal} onChange={event => setDraft({ ...draft, startLocal: event.target.value })} /></label>
        <label>End — Guelph time<input aria-describedby={draft.id ? undefined : "shift-end-default"} required type="datetime-local" className={input} value={draft.endLocal} onChange={event => setDraft({ ...draft, endLocal: event.target.value })} /></label>
        {!draft.id && <p id="shift-end-default" className="text-sm text-zinc-300 sm:col-span-2">Defaults to regular closing time: 9 p.m. Monday–Saturday, 6 p.m. Sunday. Adjust for holiday hours or an earlier finish.</p>}
        <div className="flex gap-3"><button className="rounded-lg bg-red-600 px-4 py-2">{saving ? "Saving…" : "Save shift"}</button><button type="button" className={button} onClick={() => setDraft(null)}>Discard draft</button></div>
      </fieldset>
    </form>}
    {loading && <p role="status">Loading schedule…</p>}
    {current && <>
      <div className="overflow-x-auto"><table className="w-full min-w-[1050px] table-fixed text-left text-sm">
        <caption className="mb-3 text-left text-lg font-semibold">{shortDay(week)} – {shortDay(moveDay(week, 6))}</caption>
        <thead><tr><th scope="col" className="w-36 border-b border-zinc-600 p-2">Driver</th>{days.map(day => <th scope="col" key={day} className={`border-b border-zinc-600 p-2 ${day === scheduleDay() ? "text-red-300" : ""}`}>{shortDay(day)}</th>)}</tr></thead>
        <tbody>{current.drivers.filter(driver => driver.isActive || current.shifts.some(shift => shift.driverId === driver.id)).map(driver => <tr key={driver.id}>
          <th scope="row" className="border-b border-zinc-800 p-2 align-top">{name(driver)}{!driver.isActive && <span className="block text-xs text-zinc-400">Inactive</span>}</th>
          {days.map(day => {
            const approvedTimeOff = current.requests.some(request => request.driverId === driver.id && request.status === "APPROVED" && request.startDate <= day && request.endDate >= day);
            const canAddHours = canManage && driver.isActive && day >= scheduleDay() && !approvedTimeOff;
            return <td key={day} className="relative border-b border-l border-zinc-800 align-top">
            <div className={`min-h-28 p-2 ${canAddHours ? "pb-10" : ""}`}>
            {canAddHours && <button type="button" aria-label={`Add hours for ${name(driver)} on ${day}`} disabled={loading || saving || Boolean(draft)} onClick={() => addShift(driver.id, day)}
              className="absolute inset-0 flex w-full items-end justify-center rounded-lg p-2 text-red-300 transition hover:bg-red-950/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-red-400 disabled:cursor-not-allowed disabled:opacity-40">
              <span className="text-xs font-semibold">+ Add hours</span>
            </button>}
            {approvedTimeOff && <div className="relative mb-2 rounded bg-emerald-950 p-2 text-emerald-200">Approved time off</div>}
            {current.shifts.filter(shift => shift.driverId === driver.id && shiftTouchesDay(shift, day)).map(shift => <div key={shift.id} className="relative mb-2 rounded-lg bg-zinc-800 p-2">
              <p className="font-semibold">{stamp(shift.startsAt)}<br />to {stamp(shift.endsAt)}</p>{shift.note && <p className="mt-1 whitespace-pre-wrap break-words text-zinc-300">{shift.note}</p>}
              {current.requests.some(request => request.status === "PENDING" && shiftOverlapsRequest(shift, request)) && <p className="mt-1 text-amber-200">Time off requested</p>}
              {canManage && <div className="mt-2 flex flex-wrap gap-2"><button className="underline" disabled={saving || Boolean(draft)} onClick={() => edit(shift)}>Edit</button><button className="text-red-300 underline" disabled={saving || Boolean(draft)} onClick={() => {
                if (window.confirm(`Cancel ${driverName(shift.driverId)}'s shift from ${stamp(shift.startsAt)} to ${stamp(shift.endsAt)}?`)) void mutate(`shifts/${shift.id}/cancel`, { version: shift.version });
              }}>Cancel shift</button></div>}
            </div>)}
            </div>
          </td>; })}
        </tr>)}</tbody>
      </table></div>
      {!current.shifts.length && <p className="text-zinc-300">No shifts scheduled for this week.</p>}
      {isAdmin && <div className="space-y-3"><h3 className="text-xl font-bold">Time-off requests</h3><p className="text-sm text-zinc-300">All pending requests, plus decisions covering this week. Dates include the whole day. Move or cancel conflicting shifts before approving.</p>
        {!current.requests.length && <p>No time-off requests to show.</p>}
        {current.requests.map(request => <article key={request.id} className="rounded-xl border border-zinc-700 p-4">
          <div className="flex flex-wrap justify-between gap-2"><strong>{driverName(request.driverId)} · {request.startDate} to {request.endDate}</strong><span className={request.status === "PENDING" ? "text-amber-200" : "text-zinc-300"}>{request.status}</span></div>
          {request.note && <p className="mt-2 whitespace-pre-wrap break-words">{request.note}</p>}{request.reviewNote && <p className="mt-2 text-zinc-300">Your response: {request.reviewNote}</p>}
          {request.status === "APPROVED" && canManage && <button className={`${button} mt-3`} disabled={saving || Boolean(draft)} onClick={() => {
            if (window.confirm(`Revoke ${driverName(request.driverId)}'s approved time off for ${request.startDate} to ${request.endDate}? This will not restore any cancelled shifts.`)) void mutate(`requests/${request.id}/revoke`, { version: request.version });
          }}>Revoke approval</button>}
          {request.status === "PENDING" && canManage && <div className="mt-3 space-y-2">
            {current.shifts.some(shift => shiftOverlapsRequest(shift, request)) && <p className="text-amber-200">Overlaps a shift in this week. Review the calendar before approving.</p>}
            <label className="block">Response to driver (optional)<input maxLength={500} className={input} value={reviewNotes[request.id] || ""} disabled={saving} onChange={event => setReviewNotes({ ...reviewNotes, [request.id]: event.target.value })} /></label>
            <div className="flex gap-3">{["APPROVED", "DECLINED"].map(status => <button key={status} className={button} disabled={saving || Boolean(draft)} onClick={() => {
              if (!window.confirm(`${status === "APPROVED" ? "Approve" : "Decline"} ${driverName(request.driverId)}'s request for ${request.startDate} to ${request.endDate}?`)) return;
              void mutate(`requests/${request.id}/decision`, { status, version: request.version, reviewNote: reviewNotes[request.id] || "" }).then(saved => { if (saved && mounted.current) setReviewNotes(notes => ({ ...notes, [request.id]: "" })); });
            }}>{status === "APPROVED" ? "Approve" : "Decline"}</button>)}</div>
          </div>}
        </article>)}
      </div>}
    </>}
  </section>;
}
