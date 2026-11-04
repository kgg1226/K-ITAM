// 최소 루트 레이아웃. <html>·<body> 는 app/[locale]/layout.tsx 가 렌더하므로
// 여기서는 그리지 않고 자식만 넘긴다. 두면 중첩된다.
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return children
}
