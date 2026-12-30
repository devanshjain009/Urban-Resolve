import { useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { ArrowRight, Eye, EyeOff, MailCheck, ShieldCheck } from "lucide-react";
import { useUser, dashboard } from "../context/shared";
import { apiService } from "../api/apiService";
import PasswordStrengthIndicator from "../components/PasswordStrengthIndicator";
import GoogleButton from "../components/GoogleButton";
import ResidentDetails from "./RegisterPage";

const screens = {
  login: [
    "Welcome back",
    "Sign in to report issues and track updates.",
    "Sign in",
    "login",
  ],
  register: [
    "Create your account",
    "Report civic issues and join your city feed.",
    "Send verification code",
    "register",
  ],
  forgot: [
    "Forgot password?",
    "Enter the email for your verified password account.",
    "Send reset code",
    "forgot-password",
  ],
  reset: [
    "Reset password",
    "Enter the email code and choose a new password.",
    "Reset password",
    "reset-password",
  ],
  "signup-code": [
    "Verify your email",
    "Enter the code and choose a password to finish registration.",
    "Verify and create account",
    "register",
  ],
  "login-code": [
    "Verify your email",
    "Confirm your email before continuing.",
    "Verify email",
    "login",
  ],
  "google-city": [
    "Join your city",
    "Confirm your name and choose the city for your feed.",
    "Create account",
    "google",
  ],
  invite: [
    "Join the duty roster",
    "Choose your own password. Next, you’ll set up an authenticator app.",
    "Continue to setup",
    "accept-invite",
  ],
  mfa: [
    "Two-step verification",
    "Enter the current six-digit code from your authenticator app.",
    "Verify and sign in",
    "mfa",
  ],
};
function Password({ create }) {
  const [show, toggle] = useState(false);
  const [value, setValue] = useState("");
  return (
    <>
      <label>
        {create ? "New password" : "Password"}
        <span className="pass">
          <input
            type={show ? "text" : "password"}
            name="password"
            autoComplete={create ? "new-password" : "current-password"}
            required
            minLength={create ? 12 : 1}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <button
            type="button"
            aria-label={show ? "Hide password" : "Show password"}
            onClick={() => toggle(!show)}
          >
            {show ? <EyeOff size={18} /> : <Eye size={18} />}
          </button>
        </span>
      </label>
      {create && (
        <>
          <PasswordStrengthIndicator password={value} />
          <label>
            Confirm password
            <input
              type="password"
              required
              name="confirm"
              autoComplete="new-password"
            />
          </label>
        </>
      )}
    </>
  );
}
export default function AuthPage({ initial }) {
  const { authenticate, loading } = useUser(),
    go = useNavigate(),
    { state, hash } = useLocation();
  const [step, setStep] = useState(initial),
    [details, setDetails] = useState({});
  const [error, setError] = useState(""),
    [notice, setNotice] = useState(state?.notice || "");
  const [busy, setBusy] = useState(false),
    [wait, setWait] = useState(0);
  const [options, setOptions] = useState({});
  const [factor, setFactor] = useState({});
  const [inviteToken] = useState(() => hash.slice(1));
  const [title, caption, label, action] = screens[step];
  const emailStep = ["login-code", "signup-code", "reset"].includes(step);
  const createPassword = ["signup-code", "invite", "reset"].includes(step);
  const start = step === "login" || step === "register";
  useEffect(() => {
    if (initial === "invite" && hash) go("/accept-invite", { replace: true });
  }, [initial, hash, go]);
  useEffect(() => {
    if (loading) return;
    const controller = new AbortController();
    apiService
      .authOptions(controller.signal)
      .then((o) => {
        if (!controller.signal.aborted) setOptions(o);
      })
      .catch(() => {});
    return () => {
      controller.abort();
    };
  }, [loading]);
  useEffect(() => {
    if (wait <= 0) return;
    const timeout = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(timeout);
  }, [wait]);

  async function run(endpoint, payload) {
    if (busy || loading) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await authenticate(endpoint, payload);
      if (!result.success) return setError(result.message);
      if (result.user) {
        const next =
          state?.from === "/report" && result.user.role === "User"
            ? "/report"
            : dashboard(result.user.role);
        go(next, { replace: true });
        return;
      }
      if (result.step === "mfa") {
        setFactor(result);
        setDetails({});
      } else if (result.step === "google-city") {
        setDetails({
          credential: payload.credential,
          fullName: result.fullName,
          email: result.email,
        });
      } else if (result.step === "login") {
        go("/login", {
          replace: true,
          state: {
            from: state?.from,
            notice: result.message,
            email: payload.email,
          },
        });
        return;
      } else {
        setDetails(payload);
        setWait(60);
      }
      setNotice(result.message || "");
      setStep(result.step);
    } finally {
      setBusy(false);
    }
  }
  function submit(event) {
    event.preventDefault();
    const fields = Object.fromEntries(new FormData(event.currentTarget));
    if (createPassword && fields.password !== fields.confirm)
      return setError("Passwords do not match.");
    delete fields.confirm;
    if (step === "invite") fields.token = inviteToken;
    if (step === "mfa") fields.ticket = factor.ticket;
    run(action, { ...details, ...fields });
  }
  function back() {
    setError("");
    setNotice("");
    setFactor({});
    setDetails({
      email: details.email,
      fullName: details.fullName,
      city: details.city,
    });
    setStep(
      step === "google-city"
        ? "register"
        : step === "mfa" || step === "login-code"
          ? "login"
          : step === "signup-code"
            ? "register"
            : initial,
    );
  }
  return (
    <form key={step} className="glass-card sign auth-card" onSubmit={submit}>
      {emailStep ? (
        <MailCheck size={38} className="text-teal-200" />
      ) : step === "mfa" ? (
        <ShieldCheck size={38} className="text-teal-200" />
      ) : (
        <img src="/mark.svg" width="44" alt="" />
      )}
      <h1>{factor.setupKey ? "Set up your authenticator" : title}</h1>
      <p>
        {factor.setupKey
          ? "Scan this QR code with an authenticator app, then enter the first code."
          : caption}
      </p>
      {notice && (
        <div role="status" className="text-teal-200 text-sm">
          {notice}
        </div>
      )}
      {emailStep && (
        <div className="auth-note">
          <strong>{details.email}</strong>
          <p>Codes expire after 5 minutes. You have 5 attempts.</p>
          {options.localMail && (
            <p>
              Development mailbox · Open the newest file in server/.dev-mail for
              your code.
            </p>
          )}
          <button
            type="button"
            disabled={busy || wait > 0}
            onClick={() =>
              run(
                step === "login-code"
                  ? "login"
                  : step === "reset"
                    ? "forgot-password"
                    : "register",
                details,
              )
            }
          >
            {wait > 0 ? "Resend in " + wait + "s" : "Resend code"}
          </button>
        </div>
      )}
      {step === "google-city" && (
        <strong className="break-all text-teal-200">{details.email}</strong>
      )}
      {(step === "register" || step === "google-city") && (
        <ResidentDetails details={details} disabled={busy} />
      )}
      {(start || step === "forgot") && (
        <label>
          Email address
          <input
            type="email"
            required
            name="email"
            maxLength={160}
            defaultValue={details.email || state?.email}
            placeholder="you@example.com"
            autoComplete="email"
          />
        </label>
      )}
      {factor.setupKey && (
        <div className="auth-note text-center">
          <img
            className="mx-auto rounded-lg mb-2"
            width="202"
            alt="Authenticator setup QR code"
            src={factor.qr}
          />
          <details>
            <summary>Enter setup key manually</summary>
            <code className="break-all">{factor.setupKey}</code>
          </details>
        </div>
      )}
      {(emailStep || step === "mfa") && (
        <label>
          {emailStep ? "Email code" : "Authenticator code"}
          <input
            name="code"
            className="tracking-widest text-center"
            inputMode="numeric"
            pattern="[0-9]{6}"
            autoComplete="one-time-code"
            placeholder="000000"
            maxLength={6}
            required
          />
        </label>
      )}
      {(createPassword || step === "login") && (
        <Password create={createPassword} />
      )}
      {step === "login" && (
        <Link
          to="/forgot-password"
          state={state}
          className="text-right text-sm"
        >
          Forgot password?
        </Link>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy || loading}>
        {busy ? "Please wait…" : loading ? "Connecting…" : label} <ArrowRight size={17} />
      </button>
      {start ? (
        <>
          <GoogleButton
            settings={options.google}
            onCredential={(credential) => run("google", { credential })}
          />
          <p>
            {step === "login" ? (
              <>
                New here?{" "}
                <Link to="/register" state={state}>
                  Create an account
                </Link>
              </>
            ) : (
              <>
                Already registered?{" "}
                <Link to="/login" state={state}>
                  Sign in
                </Link>
              </>
            )}
          </p>
        </>
      ) : emailStep || step === "google-city" || step === "mfa" ? (
        <button
          type="button"
          className="text-sm text-teal-200"
          disabled={busy}
          onClick={back}
        >
          {step === "mfa" ? "Start sign-in again" : "Change details"}
        </button>
      ) : (
        <p>
          <Link to="/login" state={state}>
            Back to sign in
          </Link>
        </p>
      )}
    </form>
  );
}
