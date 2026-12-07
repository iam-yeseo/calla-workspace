import type { Metadata } from "next";
import localFont from "next/font/local";
import type { CSSProperties, ReactNode } from "react";
import { basePath, studioCoverUrl } from "../lib/public-assets";
import "./globals.css";

const pretendard = localFont({
  src: "../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2",
  weight: "100 900",
  display: "swap",
  variable: "--font-pretendard"
});

export const metadata: Metadata = {
  title: "Work OS · 사내 워크스페이스",
  description: "가상 직원 계정으로 회사의 소통과 업무를 살펴보는 Work OS 데모입니다.",
  icons: { icon: `${basePath}/favicon.ico` }
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="ko" className={pretendard.variable}
      style={{ "--studio-cover-image": `url("${studioCoverUrl}")` } as CSSProperties}>
      <body className={pretendard.className}>{children}</body>
    </html>
  );
}
