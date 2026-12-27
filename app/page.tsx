
"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase/client";

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  imageUrl?: string;
};

export default function Home() {
  const [session, setSession] = useState<Session | null | undefined>(
    undefined
  );

  useEffect(() => {
    supabase.auth.getSession().then(({ data, error }) => {
      if (error) {
        console.error(error.message);
        setSession(null);
        return;
      }

      setSession(data.session);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (session === undefined) {
    return <p className="center">Loading...</p>;
  }

  return session ? (
    <Chat key={session.user.id} user={session.user} />
  ) : (
    <Login />
  );
}

// LOGIN AND SIGNUP

function Login() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(false);

  async function handleLogin() {
    setLoading(true);
    setMessage("Please wait...");

    const { error } = await supabase.auth.signInWithPassword({
      email,
      password,
    });

    setLoading(false);

    if (error) setMessage(error.message);
  }

 async function handleSignup() {
  const cleanEmail = email.trim();

  if (!cleanEmail || !password) {
    setMessage("Please enter your email and password.");
    return;
  }

  if (password.length < 6) {
    setMessage("Password must be at least 6 characters.");
    return;
  }

  setLoading(true);
  setMessage("Creating account...");

  try {
    const { data, error } = await supabase.auth.signUp({
      email: cleanEmail,
      password,
    });

    if (error) {
      setMessage(error.message);
    } else if (!data.session) {
      setMessage("Account created! Please check your email to confirm.");
    } else {
      setMessage("Account created successfully!");
    }
  } catch (err) {
    setMessage(
      err instanceof Error ? err.message : "Signup failed."
    );
  } finally {
    setLoading(false);
  }
} 

  return (
    <form
      className="login"
      onSubmit={(e) => {
        e.preventDefault();
        handleLogin();
      }}
    >
      <h1>Image Reader</h1>
      <p>Upload an image and ask questions about it.</p>

      <input
        type="email"
        required
        placeholder="Email"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
      />

      <input
        type="password"
        required
        minLength={6}
        placeholder="Password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />

      <button type="submit" disabled={loading}>
        {loading ? "Please wait..." : "Log in"}
      </button>

      <button
  type="button"
  className="plain"
  disabled={loading}
  onClick={() => {
    window.location.href = "/signup";
  }}
>
  Create account
</button>

      <p role="status">{message}</p>
    </form>
  );
}

// CHAT INTERFACE

function Chat({ user }: { user: User }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState("");
  const [activeImagePath, setActiveImagePath] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const fileInputRef = useRef<HTMLInputElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, loading]);

  function chooseImage(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";

    if (!file) return;

    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
      setError("Please choose a JPG, PNG or WebP image.");
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setError("Please choose an image under 5 MB.");
      return;
    }

    if (previewUrl) URL.revokeObjectURL(previewUrl);

    setSelectedFile(file);
    setPreviewUrl(URL.createObjectURL(file));
    setError("");
  }

  async function sendMessage() {
    const question = input.trim();

    if (!question && !selectedFile) return;

    if (!selectedFile && !activeImagePath) {
      setError("Please attach an image first.");
      return;
    }

    setLoading(true);
    setError("");

    const userMessage: Message = {
      id: crypto.randomUUID(),
      role: "user",
      text: question || "Please describe this image.",
      imageUrl: previewUrl || undefined,
    };

    setMessages((current) => [...current, userMessage]);
    setInput("");

    try {
      let imagePath = activeImagePath;

      // UPLOAD IMAGE TO SUPABASE

      if (selectedFile) {
        const extension =
          selectedFile.name.split(".").pop()?.toLowerCase() || "jpg";

        imagePath = `${user.id}/${crypto.randomUUID()}.${extension}`;

        console.log("Supabase URL:", process.env.NEXT_PUBLIC_SUPABASE_URL);
        console.log("Uploading to bucket: uploaded-images");
        console.log("Image path:", imagePath);

        const {
          data: uploadData,
          error: uploadError,
        } = await supabase.storage
          .from("uploaded-images")
          .upload(imagePath, selectedFile);

        console.log("Upload data:", uploadData);
        console.log("Upload error:", uploadError);

        if (uploadError) {
          throw new Error(
            `Storage Error: ${uploadError.message} | Status: ${uploadError.statusCode}`
          );
        }

        setActiveImagePath(imagePath);
      }

      // GET LOGIN SESSION

      const { data: sessionData } = await supabase.auth.getSession();

      if (!sessionData.session) {
        throw new Error("Your session expired. Please log in again.");
      }

      // SEND IMAGE TO OPENAI BACKEND

      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${sessionData.session.access_token}`,
        },
        body: JSON.stringify({
          path: imagePath,
          prompt: question || "Describe this image clearly.",
        }),
      });

      const body = await response.json();

      console.log("AI response:", body);

      if (!response.ok) {
        throw new Error(body.error || "Could not get an AI response.");
      }

      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: body.result,
        },
      ]);

      if (previewUrl) URL.revokeObjectURL(previewUrl);

      setPreviewUrl("");
      setSelectedFile(null);
    } catch (err) {
      console.error("Chat error:", err);

      setError(
        err instanceof Error ? err.message : "Something went wrong."
      );
    } finally {
      setLoading(false);
    }
  }

  function startNewChat() {
    setMessages([]);
    setInput("");
    setActiveImagePath("");
    setSelectedFile(null);

    if (previewUrl) URL.revokeObjectURL(previewUrl);

    setPreviewUrl("");
    setError("");
  }

  return (
    <div className="chat-app">
      <aside className="sidebar">
        <div className="sidebar-heading">
          <strong>Image Reader</strong>

          <button className="new-chat" onClick={startNewChat}>
            + New chat
          </button>
        </div>

        <div className="sidebar-info">
          Ask questions about images using AI.
        </div>

        <button
          className="logout"
          onClick={() => supabase.auth.signOut()}
        >
          Log out
        </button>
      </aside>

      <main className="chat-main">
        <header className="chat-header">
          <strong>Image Reader AI</strong>
        </header>

        <section className="chat-messages">
          {messages.length === 0 && (
            <div className="welcome">
              <h1>What can I help you understand?</h1>
              <p>Upload an image and ask me anything about it.</p>
            </div>
          )}

          {messages.map((message) => (
            <article
              key={message.id}
              className={`message ${message.role}`}
            >
              {message.imageUrl && (
                <Image
                  src={message.imageUrl}
                  alt="Uploaded image"
                  width={400}
                  height={300}
                  unoptimized
                  className="message-image"
                />
              )}

              <div className="message-text">{message.text}</div>
            </article>
          ))}

          {loading && (
            <div className="message assistant">
              <div className="message-text">Thinking...</div>
            </div>
          )}

          <div ref={bottomRef} />
        </section>

        <footer className="composer-area">
          {error && <p className="error-message">{error}</p>}

          {previewUrl && (
            <div className="attachment-preview">
              <Image
                src={previewUrl}
                alt="Selected image"
                width={100}
                height={100}
                unoptimized
              />

              <button
                onClick={() => {
                  URL.revokeObjectURL(previewUrl);
                  setPreviewUrl("");
                  setSelectedFile(null);
                }}
                aria-label="Remove image"
              >
                ×
              </button>
            </div>
          )}

          <div className="composer">
            <button
              className="attach-button"
              onClick={() => fileInputRef.current?.click()}
              disabled={loading}
              title="Attach image"
            >
              +
            </button>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={chooseImage}
            />

            <textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  sendMessage();
                }
              }}
              placeholder="Ask anything about your image..."
              rows={1}
              disabled={loading}
            />

            <button
              className="send-button"
              onClick={sendMessage}
              disabled={loading || (!input.trim() && !selectedFile)}
              title="Send message"
            >
              ↑
            </button>
          </div>

          <p className="composer-note">
            AI can make mistakes. Check important information.
          </p>
        </footer>
      </main>
    </div>
  );
}