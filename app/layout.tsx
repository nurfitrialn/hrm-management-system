import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HRM Management System",
  description: "Human Resources, Attendance & Payroll Management System"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="id"><body>{children}</body></html>;
}