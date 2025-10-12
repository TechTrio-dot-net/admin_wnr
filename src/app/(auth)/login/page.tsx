"use client";

import React, { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import {
  signInWithPhoneNumber,
  RecaptchaVerifier,
  signInWithEmailAndPassword,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  setPersistence,
  browserLocalPersistence,
  ConfirmationResult,
} from "firebase/auth";
import { auth } from "@/lib/firebaseClient";
import { useRouter } from "next/navigation";

/* ---------------- window augmentation ---------------- */
declare global {
  interface Window {
    __recaptchaVerifier?: RecaptchaVerifier | null;
  }
}

/* ---------------- helpers ---------------- */
const toE164 = (raw: string) => {
  const digits = (raw || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 10) return `+91${digits}`;
  if (digits.length === 12 && digits.startsWith("91")) return `+${digits}`;
  return `+${digits}`;
};

type FirebaseAuthLikeError = { code?: string; message?: string };
function isFirebaseAuthLikeError(e: unknown): e is FirebaseAuthLikeError {
  return typeof e === "object" && e !== null && ("code" in e || "message" in e);
}

const errorMsg = (e: unknown) => {
  const code = isFirebaseAuthLikeError(e)
    ? String(e.code ?? "").replace("auth/", "")
    : "";

  switch (code) {
    case "missing-phone-number":
    case "invalid-phone-number":
      return "Enter a valid phone number.";
    case "too-many-requests":
      return "Too many attempts. Please wait a bit and try again.";
    case "quota-exceeded":
      return "SMS quota exceeded. Try again later.";
    case "invalid-verification-code":
      return "Invalid OTP. Please check and try again.";
    case "session-expired":
      return "Session expired. Please resend OTP.";
    case "invalid-email":
      return "Enter a valid email address.";
    case "wrong-password":
      return "Incorrect password.";
    case "user-not-found":
      return "No account found for this email.";
    default:
      return isFirebaseAuthLikeError(e) && e.message
        ? e.message
        : "Something went wrong. Please try again.";
  }
};

function createFreshRecaptcha(containerId = "recaptcha-container") {
  if (typeof window === "undefined") return null;

  let el = document.getElementById(containerId);
  if (!el) {
    el = document.createElement("div");
    el.id = containerId;
    el.style.visibility = "hidden";
    document.body.appendChild(el);
  }

  // Clear an existing verifier if present
  if (window.__recaptchaVerifier) {
    try {
      window.__recaptchaVerifier.clear();
    } catch {
      // no-op
    }
    window.__recaptchaVerifier = null;
  }

  // Create invisible verifier
  window.__recaptchaVerifier = new RecaptchaVerifier(auth, containerId, {
    size: "invisible",
  });

  return window.__recaptchaVerifier as RecaptchaVerifier;
}

/* ---------------- page ---------------- */
export default function LoginPage() {
  const router = useRouter();

  const [tab, setTab] = useState<"phone" | "email">("phone");

  const [phone, setPhone] = useState("");
  const [otp, setOtp] = useState(["", "", "", "", "", ""]);
  const [cooldown, setCooldown] = useState(0);
  const [busySend, setBusySend] = useState(false);
  const [busyVerify, setBusyVerify] = useState(false);
  const confirmRef = useRef<ConfirmationResult | null>(null);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [useEmailOtp, setUseEmailOtp] = useState(false);
  const [busyEmail, setBusyEmail] = useState(false);

  // Use device language, persist sessions
  useEffect(() => {
    auth.useDeviceLanguage();
    setPersistence(auth, browserLocalPersistence).catch(() => {});
  }, []);

  // cooldown timer
  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown((c) => (c > 0 ? c - 1 : 0)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  // Complete email magic link if returning via link
  useEffect(() => {
    if (typeof window === "undefined") return;
    const completeEmailLink = async () => {
      if (!isSignInWithEmailLink(auth, window.location.href)) return;
      let stored = window.localStorage.getItem("emailForSignIn") || "";
      if (!stored) stored = window.prompt("Confirm your email to complete sign-in") || "";
      if (!stored) return;
      toast.loading("Completing email OTP…");
      try {
        await signInWithEmailLink(auth, stored, window.location.href);
        window.localStorage.removeItem("emailForSignIn");
        toast.success("Email OTP verified — you’re in!");
        router.push("/");
      } catch (e: unknown) {
        toast.error(errorMsg(e));
      } finally {
        toast.dismiss();
      }
    };
    completeEmailLink();
  }, [router]);

  // PHONE: send OTP
  const sendPhoneOtp = async () => {
    if (busySend) return;
    const normalized = toE164(phone);
    if (!/^\+\d{10,15}$/.test(normalized)) return toast.error("Enter a valid phone number.");

    setBusySend(true);
    toast.loading("Preparing verification…");
    try {
      const verifier = createFreshRecaptcha();
      const conf = await signInWithPhoneNumber(auth, normalized, verifier!);
      confirmRef.current = conf;
      setCooldown(60);
      toast.success("OTP sent to your phone");
    } catch (e: unknown) {
      toast.error(errorMsg(e));
    } finally {
      toast.dismiss();
      setBusySend(false);
    }
  };

  // PHONE: verify OTP
  const verifyPhoneOtp = async () => {
    if (busyVerify) return;
    const code = otp.join("");
    if (code.length !== 6) return toast.error("Enter the 6-digit code");
    if (!confirmRef.current) return toast.error("Session expired. Please resend OTP.");

    setBusyVerify(true);
    toast.loading("Verifying code…");
    try {
      await confirmRef.current.confirm(code);
      toast.success("Phone verified — you’re in!");
      router.push("/");
    } catch (e: unknown) {
      toast.error(errorMsg(e));
    } finally {
      toast.dismiss();
      setBusyVerify(false);
    }
  };

  // EMAIL: password sign-in
  const emailPasswordSignIn = async () => {
    if (busyEmail) return;
    if (!email || !password) return toast.error("Enter email and password");
    setBusyEmail(true);
    toast.loading("Signing in…");
    try {
      await signInWithEmailAndPassword(auth, email.trim(), password);
      toast.success("Signed in successfully");
      router.push("/");
    } catch (e: unknown) {
      toast.error(errorMsg(e));
    } finally {
      toast.dismiss();
      setBusyEmail(false);
    }
  };

  // EMAIL: OTP (magic link)
  const emailOtpSignIn = async () => {
    if (busyEmail) return;
    if (!email) return toast.error("Enter your email");
    const url =
      process.env.NEXT_PUBLIC_EMAIL_LINK_URL ||
      (typeof window !== "undefined"
        ? new URL("/(auth)/login", window.location.origin).toString()
        : "");
    const actionCodeSettings = { url, handleCodeInApp: true };

    setBusyEmail(true);
    toast.loading("Sending secure sign-in link…");
    try {
      await sendSignInLinkToEmail(auth, email.trim(), actionCodeSettings);
      window.localStorage.setItem("emailForSignIn", email.trim());
      toast.success("Check your inbox for the sign-in link");
    } catch (e: unknown) {
      toast.error(errorMsg(e));
    } finally {
      toast.dismiss();
      setBusyEmail(false);
    }
  };

  // OTP input helpers
  const setOtpBox = (i: number, v: string) => {
    if (!/^\d?$/.test(v)) return;
    const copy = [...otp];
    copy[i] = v;
    setOtp(copy);

    // auto focus next
    if (v && i < 5) (document.getElementById(`otp-${i + 1}`) as HTMLInputElement | null)?.focus();

    // auto-verify once all 6 digits are present
    const full = copy.join("");
    if (full.length === 6 && full.split("").every((d) => d !== "")) {
      verifyPhoneOtp();
    }
  };

  const onOtpPaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const data = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (!data) return;
    const next = data.split("").concat(Array(6).fill("")).slice(0, 6);
    setOtp(next);
    // focus last box
    const last = next.findLastIndex((d) => d !== "");
    const idx = Math.max(last, 0);
    setTimeout(() => {
      (document.getElementById(`otp-${idx}`) as HTMLInputElement | null)?.focus();
    }, 0);
    if (next.join("").length === 6) verifyPhoneOtp();
  };

  return (
    <div className="min-h-screen grid place-items-center p-6">
      <div className="w-full max-w-md rounded-2xl border p-6 shadow-sm border-gray-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <h1 className="text-2xl font-semibold">Login</h1>
        <p className="text-sm text-gray-500 dark:text-gray-400 mb-5">
          Sign in with your phone or email.
        </p>

        {/* tabs */}
        <div className="mb-5 grid grid-cols-2 rounded-lg overflow-hidden border border-gray-200 dark:border-slate-800">
          <button
            onClick={() => setTab("phone")}
            className={`py-2 text-sm font-medium ${
              tab === "phone"
                ? "bg-gray-900 text-white dark:bg-white dark:text-black"
                : "bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-200"
            }`}
            aria-pressed={tab === "phone"}
          >
            Phone
          </button>
          <button
            onClick={() => setTab("email")}
            className={`py-2 text-sm font-medium ${
              tab === "email"
                ? "bg-gray-900 text-white dark:bg-white dark:text-black"
                : "bg-gray-100 dark:bg-slate-800 text-gray-700 dark:text-gray-200"
            }`}
            aria-pressed={tab === "email"}
          >
            Email
          </button>
        </div>

        {tab === "phone" && (
          <div className="space-y-4">
            <label className="block text-sm font-medium">
              Mobile Number
              <input
                className="mt-1 w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-transparent px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500"
                placeholder="e.g. 9876543210"
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>

            {/* Invisible reCAPTCHA target */}
            <div id="recaptcha-container" aria-hidden="true" />

            <button
              onClick={sendPhoneOtp}
              disabled={busySend}
              className="w-full rounded-xl py-2 font-medium bg-gray-900 text-white dark:bg-white dark:text-black disabled:opacity-60"
            >
              {busySend ? "Sending…" : "Send OTP"}
            </button>

            <div className="mt-2">
              <p className="text-xs text-gray-500 dark:text-gray-400 mb-2">
                Enter the 6-digit code sent to <b>{phone ? toE164(phone) : "your number"}</b>.
              </p>

              <div className="flex gap-2">
                {otp.map((d, i) => (
                  <input
                    key={i}
                    id={`otp-${i}`}
                    className="w-12 h-14 text-center text-lg rounded-xl border border-gray-300 dark:border-slate-700 bg-transparent"
                    inputMode="numeric"
                    maxLength={1}
                    value={d}
                    onChange={(e) => setOtpBox(i, e.target.value)}
                    onPaste={onOtpPaste}
                    onKeyDown={(e) => {
                      if (e.key === "Backspace" && !otp[i] && i > 0) {
                        (document.getElementById(`otp-${i - 1}`) as HTMLInputElement | null)?.focus();
                      }
                    }}
                  />
                ))}
              </div>

              <div className="mt-3 flex items-center gap-3">
                <button
                  onClick={verifyPhoneOtp}
                  disabled={busyVerify}
                  className="rounded-xl px-4 py-2 font-medium bg-gray-900 text-white dark:bg-white dark:text-black disabled:opacity-60"
                >
                  {busyVerify ? "Verifying…" : "Verify & Continue"}
                </button>
                <button
                  disabled={cooldown > 0 || busySend}
                  onClick={sendPhoneOtp}
                  className="text-sm underline disabled:no-underline disabled:text-gray-400"
                >
                  Resend {cooldown > 0 ? `(${cooldown})` : ""}
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === "email" && (
          <div className="space-y-4">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={useEmailOtp}
                onChange={(e) => setUseEmailOtp(e.target.checked)}
              />
              Use email OTP (magic link) instead of password
            </label>

            <label className="block text-sm font-medium">
              Email
              <input
                className="mt-1 w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-transparent px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500"
                type="email"
                placeholder="you@example.com"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            {!useEmailOtp && (
              <label className="block text-sm font-medium">
                Password
                <input
                  className="mt-1 w-full rounded-xl border border-gray-300 dark:border-slate-700 bg-transparent px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500"
                  type="password"
                  placeholder="••••••••"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </label>
            )}

            {useEmailOtp ? (
              <button
                onClick={emailOtpSignIn}
                disabled={busyEmail}
                className="w-full rounded-xl py-2 font-medium bg-gray-900 text-white dark:bg-white dark:text-black disabled:opacity-60"
              >
                {busyEmail ? "Sending…" : "Send sign-in link"}
              </button>
            ) : (
              <button
                onClick={emailPasswordSignIn}
                disabled={busyEmail}
                className="w-full rounded-xl py-2 font-medium bg-gray-900 text-white dark:bg-white dark:text-black disabled:opacity-60"
              >
                {busyEmail ? "Signing in…" : "Sign in"}
              </button>
            )}

            {useEmailOtp && (
              <p className="text-xs text-gray-500 dark:text-gray-400">
                We’ll email you a secure link. Open it on this device to complete login.
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
