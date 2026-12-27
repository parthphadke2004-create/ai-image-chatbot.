
"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { supabase } from "../lib/supabase/client";

type AuthFormProps = {
  isSignup?: boolean;
};

export default function AuthForm({ isSignup = false }: AuthFormProps) {
  const router = useRouter();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    async function checkSession() {
      const { data, error } = await supabase.auth.getSession();

      if (error) {
        setMessage(error.message);
        return;
      }

      if (data.session) {
        router.replace("/");
      }
    }

    checkSession();
  }, [router]);

  async function handleSignup() {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setMessage("Please enter your email and password.");
      return;
    }

    if (password !== confirm) {
      setMessage("Passwords do not match.");
      return;
    }

    if (password.length < 6) {
      setMessage("Password must be at least 6 characters.");
      return;
    }

    console.log("Sending email signup request:", {
      email: cleanEmail,
      passwordPresent: Boolean(password),
    });

    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
    });

    if (error) {
      console.error("Signup error:", error);
      setMessage(error.message);
      return;
    }

    console.log("Signup response:", {
      userCreated: Boolean(data.user),
      sessionCreated: Boolean(data.session),
    });

    if (data.session) {
      router.replace("/");
      router.refresh();
      return;
    }

    setMessage(
      "Account created! Please check your email to confirm your account, then log in."
    );
  }

  async function handleLogin() {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail || !password) {
      setMessage("Please enter your email and password.");
      return;
    }

    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });

    if (error) {
      setMessage(error.message);
      return;
    }

    if (data.session) {
      router.replace("/");
      router.refresh();
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();

    console.log("Signup mode:", isSignup);
    console.log("Email entered:", email);
    console.log("Password entered:", password ? "YES" : "NO");
    console.log("Confirm password:", confirm ? "YES" : "NO");

    if (busy) return;

    setBusy(true);
    setMessage("");

    try {
      if (isSignup) {
        await handleSignup();
      } else {
        await handleLogin();
      }
    } catch (error) {
      console.error("Authentication error:", error);
      setMessage(
        error instanceof Error
          ? error.message
          : "Something went wrong. Please try again."
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="login" onSubmit={submit}>
      <h1>{isSignup ? "Create your account" : "Log in"}</h1>

      <input
        type="email"
        name="email"
        autoComplete="email"
        required
        placeholder="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />

      <input
        type="password"
        name="password"
        autoComplete={isSignup ? "new-password" : "current-password"}
        required
        minLength={6}
        placeholder="Password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />

      {isSignup && (
        <input
          type="password"
          name="confirmPassword"
          autoComplete="new-password"
          required
          minLength={6}
          placeholder="Confirm password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      )}

      <button type="submit" disabled={busy}>
        {busy
          ? "Please wait..."
          : isSignup
            ? "Create Account"
            : "Log In"}
      </button>

      {message && <p role="status">{message}</p>}

      <p>
        {isSignup ? "Already have an account? " : "New user? "}
        <Link href={isSignup ? "/login" : "/signup"}>
          {isSignup ? "Log in" : "Sign up"}
        </Link>
      </p>
    </form>
  );
}
