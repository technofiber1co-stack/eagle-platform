import type { Metadata } from "next";
import { TechnoFiberApp } from "./techno-fiber-app";

export const metadata: Metadata = {
  title: "الرئيسية | Techno Fiber",
  description: "نظام Techno Fiber لإدارة طلبات الصيانة",
};

export default function Home() {
  return <TechnoFiberApp initialView="dashboard" />;
}
