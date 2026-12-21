import { useEffect, useState } from "react";
import { API_V1_BASE_URL } from "./apiConfig";

type Report = {
  year: number; through: string; total: number; pageSize: number;
  summary: { customers: number; received: number; notRecorded: number };
  customers: Array<{
    key: string; customerName: string; phone: string; address: string; orderCount: number;
    deliveredCount: number; cancelledCount: number; lastOrderedAt: string;
    card: { givenAt: string; driverName: string | null; attributionSource: string | null; orderNumber: number } | null;
  }>;
};
const date = (value: string) => new Date(value).toLocaleString("en-CA", { timeZone: "America/Toronto" });

export function ChristmasCards({ token }: { token: string }) {
  const [status, setStatus] = useState("ALL");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    let active = true;
    async function load() {
      try {
        const params = new URLSearchParams({ status, search: query, page: String(page) });
        const response = await fetch(`${API_V1_BASE_URL}/christmas-cards/report?${params}`, {
          headers: { Authorization: `Bearer ${token}` }, cache: "no-store",
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
        });
        if (!response.ok) throw new Error("Could not load Christmas cards. Check your connection or sign in again.");
        const body = await response.json() as Report;
        if (active) { setReport(body); setError(""); }
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : "Could not load Christmas cards.");
      }
    }
    void load();
    return () => { active = false; controller.abort(); };
  }, [token, status, query, page, refresh]);

  return <section className="rounded-xl border border-zinc-700 bg-zinc-900 p-4" aria-label="Christmas Cards">
    <h2 className="text-xl font-bold">Christmas Cards — December 2026</h2>
    <p className="mt-2 text-sm text-zinc-300">Customers who ordered from December 1, 2026, midnight Toronto time. Repeat orders with the same phone number are grouped together. Cancelled orders are included and counted separately.</p>
    <p className="mt-2 text-sm text-zinc-300">No card recorded means no Yes confirmation is saved. It does not prove a card was never handed out.</p>
    {report && <div className="my-4 flex flex-wrap gap-6" role="status">
      <span><strong>{report.summary.customers}</strong> customers</span>
      <span className="text-emerald-300"><strong>{report.summary.received}</strong> received a card</span>
      <span className="text-amber-200"><strong>{report.summary.notRecorded}</strong> no card recorded</span>
      <span className="text-sm text-zinc-400">Orders through {date(report.through)}</span>
    </div>}
    <form className="my-4 flex flex-wrap items-end gap-3" onSubmit={event => { event.preventDefault(); setQuery(search.trim()); setPage(1); setReport(null); setError(""); setRefresh(value => value + 1); }}>
      <label>Show<select className="ml-2 rounded-lg bg-zinc-800 p-2" value={status} onChange={event => { setStatus(event.target.value); setPage(1); setReport(null); setError(""); }}>
        <option value="ALL">All customers</option><option value="GIVEN">Received a card</option><option value="NOT_RECORDED">No card recorded</option>
      </select></label>
      <label>Search<input maxLength={100} className="ml-2 rounded-lg bg-zinc-800 p-2" placeholder="Name, phone, address or driver" value={search} onChange={event => setSearch(event.target.value)} /></label>
      <button className="rounded-lg bg-red-600 px-4 py-2">Search</button>
      <button type="button" className="rounded-lg bg-zinc-700 px-4 py-2" onClick={() => { setReport(null); setError(""); setRefresh(value => value + 1); }}>Refresh cards</button>
    </form>
    {error && <p role="alert" className="my-3 text-amber-200">{error} Any displayed information may be out of date.</p>}
    {!report ? (!error && <p role="status">Loading Christmas cards…</p>) : <>
      <div className="overflow-x-auto"><table className="w-full text-left text-sm">
        <caption className="sr-only">Christmas card status for customers ordering in December 2026</caption>
        <thead><tr>{["Customer / latest address", "Orders", "Card status", "Given by", "Card recorded"].map(label => <th scope="col" key={label} className="border-b border-zinc-700 p-3">{label}</th>)}</tr></thead>
        <tbody>{report.customers.map(customer => <tr key={customer.key}>
          <td className="border-b border-zinc-800 p-3"><strong>{customer.customerName}</strong><div>{customer.phone}</div><div className="text-zinc-400">{customer.address}</div></td>
          <td className="border-b border-zinc-800 p-3"><div>{customer.orderCount} total · {customer.deliveredCount} delivered · {customer.cancelledCount} cancelled</div><div className="text-zinc-400">Last: {date(customer.lastOrderedAt)}</div></td>
          <td className={`border-b border-zinc-800 p-3 ${customer.card ? "text-emerald-300" : "text-amber-200"}`}>{customer.card ? "Received a card" : "No card recorded"}</td>
          <td className="border-b border-zinc-800 p-3">{customer.card ? <>{customer.card.driverName || "Driver name unavailable"}{customer.card.attributionSource === "ORDER_ASSIGNMENT" && <div className="text-xs text-zinc-400">Historical delivery record</div>}</> : "—"}</td>
          <td className="border-b border-zinc-800 p-3">{customer.card ? <>{date(customer.card.givenAt)}<div>Order #{customer.card.orderNumber}</div></> : "—"}</td>
        </tr>)}</tbody>
      </table></div>
      {!report.customers.length && <p className="my-4">No customers match this view.</p>}
      <div className="mt-4 flex items-center gap-4">
        <button disabled={page === 1} className="rounded-lg bg-zinc-700 px-3 py-2 disabled:opacity-40" onClick={() => { setPage(value => value - 1); setReport(null); }}>Previous</button>
        <span>Page {page} of {Math.max(1, Math.ceil(report.total / report.pageSize))} · {report.total} matches</span>
        <button disabled={page * report.pageSize >= report.total} className="rounded-lg bg-zinc-700 px-3 py-2 disabled:opacity-40" onClick={() => { setPage(value => value + 1); setReport(null); }}>Next</button>
      </div>
    </>}
  </section>;
}
