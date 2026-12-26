import type { Metadata } from "next";
import "./globals.css";

// アプリのメタデータ
export const metadata: Metadata = {
  title: "AmpRacer",
  description: "AWS Amplify Gen 3 で作ったレーシングゲーム",
};

/**
 * ルートレイアウトコンポーネント
 * @param param0 
 * @returns 
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body>{children}</body>
    </html>
  );
}
