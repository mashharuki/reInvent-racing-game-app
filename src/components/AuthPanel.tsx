"use client";

import { type FormEvent, useState } from "react";
import { backend, getPlayer, type Player } from "@/lib/backend";

type Props = {
  /** undefined while the session is being checked. */
  player: Player | null | undefined;
  onChange: (player: Player | null) => void;
};

function signInMessage(code: string | undefined) {
  switch (code) {
    case "INVALID_EMAIL_OR_PASSWORD":
      return "メールアドレスかパスワードが違います";
    case "EMAIL_NOT_VERIFIED":
      return "メールアドレスが確認されていません";
    default:
      return "サインインできませんでした";
  }
}

export function AuthPanel({ player, onChange }: Props) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  if (player === undefined) {
    return <p className="muted">サインイン状態を確認中</p>;
  }

  if (player) {
    return (
      <section aria-labelledby="account-title" className="account">
        <h2 id="account-title" className="section-title">
          アカウント
        </h2>
        <p className="account-name">{player.name}</p>
        <button
          type="button"
          className="button"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            await backend().auth.signOut();
            setBusy(false);
            onChange(null);
          }}
        >
          サインアウト
        </button>
      </section>
    );
  }

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setInfo(null);
    const { error: err } = await backend().auth.signIn.email({ email, password });
    if (err) {
      setError(err.status === 0 ? "サーバーに接続できません" : signInMessage(err.code));
      setBusy(false);
      return;
    }
    setPassword("");
    onChange(await getPlayer());
    setBusy(false);
  };

  const sendReset = async () => {
    if (!email) {
      setError("メールアドレスを入力してください");
      return;
    }
    setBusy(true);
    setError(null);
    const { error: err } = await backend().auth.requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    if (err) {
      setError("メールを送信できませんでした");
      return;
    }
    setInfo("登録済みのアドレスであれば、パスワード設定のメールが届きます");
  };

  return (
    <section aria-labelledby="signin-title">
      <h2 id="signin-title" className="section-title">
        サインイン
      </h2>
      <form onSubmit={signIn} className="form">
        <label className="field">
          <span>メールアドレス</span>
          <input
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="field">
          <span>パスワード</span>
          <input
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <button type="submit" className="button button-primary" disabled={busy}>
          サインイン
        </button>
      </form>
      <button type="button" className="link" disabled={busy} onClick={sendReset}>
        パスワードを設定・再設定する
      </button>
      {error ? (
        <p className="error" role="alert">
          {error}
        </p>
      ) : null}
      {info ? (
        <p className="muted" role="status">
          {info}
        </p>
      ) : null}
      <p className="muted">
        アカウントは招待制です。
        <br />
        観戦はサインインなしでもできます。
      </p>
    </section>
  );
}
