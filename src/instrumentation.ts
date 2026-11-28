import type { Instrumentation } from "next";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logError } = await import("./lib/errlog");
    process.on("unhandledRejection", (e) => logError("server:unhandledRejection", e));
    process.on("uncaughtException", (e) => logError("server:uncaughtException", e));
    // нощни архиви на всички фирми: проверка на всеки час, по един архив на ден за фирма
    if (process.env.BACKUP_DISABLED !== "1") {
      const backups = () => import("./lib/backup").then(async (b) => {
        const r = await b.backupAll();
        for (const f of r.failed) logError("backup", new Error(f.error), { company: f.id });
      }).catch((e) => logError("backup:tick", e));
      setTimeout(backups, 5 * 60_000);
      setInterval(backups, 60 * 60_000);
    }
    // дневни напомняния по имейл (само ако има SMTP настройки)
    if (process.env.SMTP_HOST && process.env.REMINDERS_DISABLED !== "1") {
      const tick = () => import("./lib/reminders").then((r) => r.runReminders()).catch((e) => logError("reminders:tick", e));
      setTimeout(tick, 60_000);
      setInterval(tick, 15 * 60_000);
    }
  }
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { logError } = await import("./lib/errlog");
    logError(`server:${context.routeType}`, err, { url: request.path, method: request.method, route: context.routePath });
  }
};
