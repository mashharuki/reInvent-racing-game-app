"use client";

import { backend } from "@/lib/backend";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { type FormEvent, useState } from "react";

/**
 * パスワードリセット用のフォームコンポーネント
 * @returns 
 */
export function ResetPasswordForm() {
  const token = useSearchParams().get("token");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  if (!token) {
    return (
      <section className="solo-card">
        <h1 className="section-title">パスワードの設定</h1>
        <p className="muted">リンクが正しくありません。メールのリンクをもう一度開いてください。</p>
        <Link href="/" className="link">
          ゲームに戻る
        </Link>
      </section>
    );
  }

  /**
   * サブミットメソッド
   * @param e 
   * @returns 
   */
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    // パスワードリセットAPIを呼び出す
    const { error: err } = await backend().auth.resetPassword({ token, newPassword: password });
    setBusy(false);
    if (err) {
      setError(
        err.code === "PASSWORD_TOO_SHORT"
          ? "パスワードが短すぎます"
          : "設定できませんでした。リンクの期限が切れている場合は、もう一度メールを送ってください",
      );
      return;
    }
    setDone(true);
  };

  return (
    <section className="solo-card">
      <h1 className="section-title">パスワードの設定</h1>
      {done ? (
        <>
          <p>パスワードを設定しました。</p>
          <Link href="/" className="button button-primary">
            ゲームに戻る
          </Link>
        </>
      ) : (
        <form onSubmit={submit} className="form">
          <label className="field">
            <span>新しいパスワード</span>
            <input
              type="password"
              autoComplete="new-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </label>
          <button type="submit" className="button button-primary" disabled={busy}>
            設定
          </button>
          {error ? (
            <p className="error" role="alert">
              {error}
            </p>
          ) : null}
        </form>
      )}
    </section>
  );
}
