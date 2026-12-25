import { useState, useEffect } from "react";
import { apiService } from "../api/apiService";
export default function OfficerRoster({ user, staff, refresh }) {
  const [posts, setPosts] = useState([]);
  const [city, setCity] = useState(user.city || "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [cities, setCities] = useState([]);
  useEffect(() => {
    apiService
      .cities()
      .then(setCities)
      .catch(() => setNotice("Could not load cities."));
  }, []);
  useEffect(() => {
    let active = true;
    apiService
      .posts(city)
      .then((rows) => {
        if (active) setPosts(rows);
      })
      .catch(() => {
        if (active) setNotice("Could not load posts.");
      });
    return () => {
      active = false;
    };
  }, [city]);
  async function submit(event) {
    event.preventDefault();
    const form = event.currentTarget,
      { post, ...fields } = Object.fromEntries(new FormData(form));
    setBusy(true);
    setNotice("");
    try {
      const result = await apiService.addOfficer({
        ...fields,
        ...posts[Number(post)],
        city,
      });
      form.reset();
      refresh();
      setNotice(result.message);
    } catch (err) {
      setNotice(err.response?.data?.message || "Unable to add this officer.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="glass">
      <h2>Municipal officers</h2>
      <p className="muted my-3">
        Invite employees using their official email. The link expires in 24
        hours. Leave the ward blank for citywide responsibility.
      </p>
      <form
        className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-6"
        onSubmit={submit}
      >
        {!user.city && (
          <>
            <input
              aria-label="Municipality"
              value={city}
              required
              list="roster-cities"
              onChange={(e) => setCity(e.target.value)}
              placeholder="Type municipality"
              maxLength={100}
            />
            <datalist id="roster-cities">
              {cities.map((c) => (
                <option key={c} value={c} />
              ))}
            </datalist>
          </>
        )}
        <input
          aria-label="Officer name"
          name="fullName"
          required
          placeholder="Officer name"
        />
        <input
          type="email"
          name="email"
          required
          aria-label="Official email"
          placeholder="Official email"
        />
        <select
          className="min-w-0"
          name="post"
          aria-label="Department and post"
          required
          defaultValue=""
        >
          <option value="">Department and post</option>
          {posts.map((post, i) => (
            <option key={i} value={i}>
              {post.department} · L{post.level + 1} · {post.profession}
            </option>
          ))}
        </select>
        {cities.some((c) => c.toLowerCase() === city.trim().toLowerCase()) && (
          <input
            name="ward"
            placeholder="Ward code (optional)"
            aria-label="Ward code"
          />
        )}
        <button className="primary justify-center" disabled={busy}>
          Send invitation
        </button>
      </form>
      {notice && <p role="status">{notice}</p>}
      {!staff.length && <p>No duty officers on this roster.</p>}
      {staff.map((s) => (
        <div className="py-3 border-t border-slate-700" key={s._id}>
          <strong>{s.fullName}</strong> · {s.profession}
          <p className="muted text-sm">
            {s.city} · {s.ward ? "Ward " + s.ward : "Citywide"} · {s.department}{" "}
            · Level {s.level + 1}
          </p>
        </div>
      ))}
    </section>
  );
}
