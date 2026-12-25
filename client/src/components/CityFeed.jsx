import { useEffect, useState } from "react";
import { ArrowBigUp, Check, MessageCircle, RefreshCw } from "lucide-react";
import { apiService } from "../api/apiService";
import Pagination from "./Pagination";
const when = (date) =>
  new Date(date).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
  });

function Post({ item }) {
  const [report, setReport] = useState(item);
  const [text, setText] = useState("");
  const [pending, setPending] = useState(null);
  const busy = pending !== null;
  const [error, setError] = useState("");
  async function save(action) {
    if (busy || (action === "vote" && report.voted)) return;
    setPending(action);
    setError("");
    try {
      if (action === "vote") {
        const { supporters } = await apiService.supportComplaint(report._id);
        setReport({ ...report, votes: supporters, voted: true });
      } else {
        const comment = await apiService.comment(report._id, text);
        setReport({ ...report, comments: [...report.comments, comment] });
        setText("");
      }
    } catch (err) {
      setError(
        err.response?.data?.message || "Could not save. Refresh and try again.",
      );
    } finally {
      setPending(null);
    }
  }
  return (
    <article className="cityPost">
      <div className="flex flex-wrap items-center gap-3">
        <span className={"badge " + report.status}>
          {report.status.replaceAll("_", " ").toLowerCase()}
        </span>
        <span className="muted text-sm">
          {report.type}
          {report.location?.ward && " · Ward " + report.location.ward} ·{" "}
          {when(report.createdAt)}
        </span>
      </div>
      <h2>{report.title}</h2>
      <p className="whitespace-pre-wrap">{report.description}</p>
      <p className="muted text-sm my-4">
        {report.department} ·{" "}
        {report.assignedTo
          ? [report.assignedTo.fullName, report.assignedTo.profession]
              .filter(Boolean)
              .join(" · ")
          : "Awaiting assignment"}
        {report.escalationLevel > 0 &&
          " · Level " + (report.escalationLevel + 1)}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <button
          className="soft"
          type="button"
          aria-busy={pending === "vote"}
          aria-pressed={report.voted}
          onClick={() => save("vote")}
          disabled={busy || report.voted}
        >
          {report.voted ? <Check size={18} /> : <ArrowBigUp size={18} />}
          <span aria-live="polite">
            {report.voted
              ? "Upvoted"
              : pending === "vote"
                ? "Upvoting…"
                : "Upvote"}{" "}
            · {report.votes}
          </span>
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      <details>
        <summary>
          <MessageCircle size={17} />
          Comments ({report.comments.length})
        </summary>
        {report.comments.map((comment, i) => (
          <div className="reply" key={i}>
            <small className="muted">
              Resident · {when(comment.createdAt)}
            </small>
            <p>{comment.text}</p>
          </div>
        ))}
        {report.comments.length < 200 ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save("comment");
            }}
            className="flex gap-2 mt-3"
          >
            <input
              className="min-w-0 flex-1"
              aria-label={"Comment on " + report.title}
              value={text}
              maxLength={500}
              placeholder="Add a local update…"
              onChange={(e) => setText(e.target.value)}
              disabled={busy}
              required
            />
            <button
              className="primary"
              aria-busy={pending === "comment"}
              disabled={busy || !text.trim()}
            >
              Post
            </button>
          </form>
        ) : (
          <p>Discussion closed.</p>
        )}
        <p className="muted text-xs">
          Visible to city members. Keep personal details out of comments.
        </p>
      </details>
    </article>
  );
}
export default function CityFeed({ city }) {
  const [page, setPage] = useState(1),
    [version, reload] = useState(0);
  const [data, setData] = useState(null),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    apiService
      .feed(page)
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [page, version]);
  function refresh(next) {
    setData(null);
    setFailed(false);
    setPage(next);
    reload((v) => v + 1);
  }
  return (
    <section className="glass">
      <div className="flex justify-between gap-4 items-center">
        <h2>{city} · Public reports</h2>
        <button className="refresh" onClick={() => refresh(page)}>
          <RefreshCw size={15} /> Refresh
        </button>
      </div>
      <p className="muted text-sm mt-2">
        Your feed uses the city you chose at registration. Placing a pin won’t
        change your city.
      </p>
      {failed ? (
        <p role="alert">Could not load reports. Try refreshing.</p>
      ) : !data ? (
        <p className="my-6">Loading reports…</p>
      ) : data.complaints.length === 0 ? (
        <p className="muted my-6">No public reports in {city} yet.</p>
      ) : (
        data.complaints.map((item) => <Post key={item._id} item={item} />)
      )}
      <Pagination
        page={page}
        totalPages={data?.totalPages || 1}
        onPageChange={refresh}
      />
    </section>
  );
}
