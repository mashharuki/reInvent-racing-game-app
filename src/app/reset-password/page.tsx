import { Suspense } from "react";
import { ResetPasswordForm } from "./ResetPasswordForm";

export const metadata = { title: "パスワードの設定 | AmpRacer" };

/**
 * パスワードリセット用のページコンポーネント
 * @returns 
 */
export default function ResetPasswordPage() {
  return (
    <main className="solo">
      <Suspense fallback={null}>
        <ResetPasswordForm />
      </Suspense>
    </main>
  );
}
