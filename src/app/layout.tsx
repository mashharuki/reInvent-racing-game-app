import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "AmpRacer",
  description: "AWS Amplify Gen 3 で作ったレーシングゲーム",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ja" className="h-full antialiased">
      <body>{children}</body>
    </html>
  );
}
