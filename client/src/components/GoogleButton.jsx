import { useEffect, useRef, useState } from "react";

let script;
function loadGoogle() {
  if (!script)
    script = new Promise((resolve, reject) => {
      const source = document.createElement("script");
      source.src = "https://accounts.google.com/gsi/client";
      source.async = true;
      source.onload = () => resolve(window.google.accounts.id);
      source.onerror = () => {
        script = null;
        reject(new Error("Google sign-in unavailable"));
      };
      document.head.append(source);
    });
  return script;
}
export default function GoogleButton({ settings, onCredential }) {
  const slot = useRef(null);
  const callback = useRef(onCredential);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    callback.current = onCredential;
  }, [onCredential]);
  useEffect(() => {
    if (!settings) return;
    let active = true;
    loadGoogle()
      .then((id) => {
        if (!active) return;
        id.initialize({
          client_id: settings.clientId,
          nonce: settings.nonce,
          callback: ({ credential }) => {
            if (active) callback.current(credential);
          },
        });
        id.renderButton(slot.current, {
          type: "standard",
          size: "large",
          shape: "pill",
          text: "continue_with",
          theme: "outline",
        });
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [settings]);
  if (!settings) return null;
  return failed ? (
    <p role="status">
      Google sign-in is unavailable. Use email or try again later.
    </p>
  ) : (
    <div ref={slot} className="flex justify-center" />
  );
}
