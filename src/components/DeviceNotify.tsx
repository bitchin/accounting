"use client";
import { useEffect, useState } from "react";
import { BellRing } from "lucide-react";

type Item = { title: string; href: string };
const KEY = "notify-shown";

/** Показва известие на устройството (веднъж на ден) за просрочените и днешните задачи. */
export function useDeviceNotify(items: Item[]) {
  useEffect(() => {
    if (typeof Notification === "undefined" || Notification.permission !== "granted" || !items.length) return;
    const today = new Date().toISOString().slice(0, 10);
    try { if (localStorage.getItem(KEY) === today) return; localStorage.setItem(KEY, today); } catch { /* без localStorage: показваме */ }
    const n = new Notification(items.length === 1 ? items[0].title : `${items.length} задачи чакат днес`, {
      body: items.slice(0, 4).map((i) => "• " + i.title).join("\n"), icon: "/icon-192.png", tag: "accounting-daily",
    });
    n.onclick = () => { window.focus(); window.location.href = items.length === 1 ? items[0].href : "/tasks"; };
  }, [items]);
}

export default function DeviceNotify({ items }: { items: Item[] }) {
  const [perm, setPerm] = useState<NotificationPermission | "none">("default");
  useEffect(() => { setPerm(typeof Notification === "undefined" ? "none" : Notification.permission); }, []);
  if (perm === "none") return <p className="mt-3 text-xs text-slate-500">Този браузър не поддържа известия. На iPhone добавете програмата към началния екран.</p>;
  if (perm === "granted") return <p className="mt-3 text-sm font-medium text-emerald-700">Известията са включени на това устройство.</p>;
  if (perm === "denied") return <p className="mt-3 text-xs text-amber-700">Известията са забранени в браузъра. Разрешете ги от настройките на сайта.</p>;
  return (
    <button type="button" onClick={async () => {
      const p = await Notification.requestPermission(); setPerm(p);
      if (p === "granted" && items.length) new Notification("Известията са включени", { body: `Имате ${items.length} задачи за днес или просрочени.` });
    }} className="mt-3 inline-flex h-10 items-center gap-2 rounded-xl bg-amber-500 px-4 text-sm font-semibold text-white hover:bg-amber-600"><BellRing size={16} />Включи известията</button>
  );
}
