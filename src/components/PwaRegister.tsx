"use client";
import { useEffect } from "react";

/** Регистрира service worker-а (инсталиране като приложение и работа без интернет). */
export default function PwaRegister() {
  useEffect(() => {
    if (!("serviceWorker" in navigator) || process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker.register("/sw.js").catch(() => { /* без service worker програмата работи нормално */ });
    // при смяна на фирмата изчистваме кешираните страници, за да не се покаже офлайн чужда фирма
    try {
      const cur = document.cookie.match(/(?:^|; )company=([^;]*)/)?.[1] ?? "";
      if (localStorage.getItem("pwa-company") !== cur) {
        navigator.serviceWorker.ready.then((r) => r.active?.postMessage("clear")).catch(() => {});
        localStorage.setItem("pwa-company", cur);
      }
    } catch { /* без localStorage */ }
    // при изход изчистваме кешираните страници
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement | null)?.closest?.("a[href='/logout']");
      if (a) navigator.serviceWorker.controller?.postMessage("clear");
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, []);
  return null;
}
