import { useEffect, useRef } from "react";
import { useApp } from "../context/AppContext";

export function CaptchaField({ captcha, captchaAnswer, onAnswerChange, onRefresh, onTurnstileToken }) {
  const { config } = useApp();
  const boxRef = useRef(null);
  const turnstileEnabled = Boolean(config.turnstile?.enabled && config.turnstile?.siteKey);

  useEffect(() => {
    if (!turnstileEnabled || !boxRef.current) return undefined;
    let widgetId = null;

    const renderWidget = () => {
      if (!window.turnstile || !boxRef.current) return;
      boxRef.current.innerHTML = "";
      widgetId = window.turnstile.render(boxRef.current, {
        sitekey: config.turnstile.siteKey,
        callback: (token) => onTurnstileToken(token),
        "expired-callback": () => onTurnstileToken(""),
      });
    };

    if (window.turnstile) {
      renderWidget();
    } else if (!document.querySelector("#cf-turnstile-script")) {
      const s = document.createElement("script");
      s.id = "cf-turnstile-script";
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = renderWidget;
      document.head.appendChild(s);
    }

    return () => {
      if (widgetId !== null && window.turnstile?.remove) {
        window.turnstile.remove(widgetId);
      }
    };
  }, [turnstileEnabled, config.turnstile?.siteKey, onTurnstileToken]);

  if (turnstileEnabled) {
    return (
      <div className="field">
        <label>Verifikasi Keamanan</label>
        <div ref={boxRef} />
      </div>
    );
  }

  return (
    <div className="field">
      <label htmlFor="captcha-input">
        Verifikasi Captcha: <strong>{captcha.question || "..."}</strong>
      </label>
      <div style={{ display: "flex", gap: 8 }}>
        <input
          id="captcha-input"
          type="text"
          inputMode="numeric"
          placeholder="Jawaban"
          value={captchaAnswer}
          onChange={(e) => onAnswerChange(e.target.value)}
          required
        />
        <button className="btn btn-outline" type="button" onClick={onRefresh} title="Ganti soal captcha">
          &#8635;
        </button>
      </div>
    </div>
  );
}
